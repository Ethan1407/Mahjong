/**
 * 日麻（四麻、三麻）自我對打學出來的機器人（實驗用，scripts/trainRiichi.ts 訓練）。
 *
 * 做法和台麻的 src/ai/learned.ts 一樣：打牌時把每一種可以打的牌算出幾個特徵
 * （打完的向聽數、有效進張、放銃危險度、寶牌、字牌、么九…），用一組權重加總成分數，
 * 打分數最高的牌；權重是和困難機器人大量對打、用交叉熵方法一代一代調出來的。
 * 另外學「有人立直時，牌山剩幾張以上才追立」。
 *
 * 吃碰、槓、拔北、九種九牌都沿用困難機器人，只換「打哪張、要不要立直」，比較的就是出牌策略本身。
 * 四麻、三麻各有一組權重。
 */
import type { Rng, Tile } from '../engine'
import { doraValue, handValueGuess, isValueKind, legalDiscardTiles, paoRiskSeat, physicalFor, riichiBot, threatSeats, totalDanger } from './bots'
import { riichiDiscards } from './hand'
import type { RBot } from './match'
import type { RAction } from './round'
import { isYaochu, kindCounts, kindOf } from './tiles'
import { riichiVisibleCounts, type RView } from './view'
import trained from './learned.json'

export interface RiichiLearnedWeights {
  /** 沒有人有威脅（立直或副露三組）時，危險度的權重。 */
  riskCalm: number
  /** 有威脅、自己決定押的時候，危險度的權重。 */
  riskPushing: number
  /** 有威脅、自己決定棄的時候，危險度的權重（夠大就是只打安全牌）。 */
  riskFolding: number
  /** 一向聽時手牌估計有幾翻以上才押（不到就棄）。 */
  pushHan: number
  /** 兩向聽以上時手牌估計有幾翻以上還是押（很大 = 一律棄）。 */
  farPushHan: number
  /** 留寶牌（每一張寶牌的價值）。 */
  doraKeep: number
  /** 留役牌（三元、自風、場風）。 */
  valueHonorKeep: number
  /** 打掉客風（不是役牌的風牌）。 */
  guestHonor: number
  /** 打掉么九牌（數牌的一、九）。 */
  terminal: number
  /** 自己是莊家時額外的危險度權重（莊家放銃不會多賠，但連莊價值高）。 */
  dealerRisk: number
  /** 有人威脅時，牌山剩幾張以上才立直（不到就默聽）。 */
  riichiWall: number
}

/** 起點：照困難機器人的做法換算的權重。 */
export const RIICHI_HARD_LIKE: RiichiLearnedWeights = {
  riskCalm: 0,
  riskPushing: 40,
  riskFolding: 3000,
  pushHan: 2,
  farPushHan: 99,
  doraKeep: 3,
  valueHonorKeep: 1,
  guestHonor: 1,
  terminal: 0,
  dealerRisk: 0,
  riichiWall: 8,
}

export const RIICHI_WEIGHT_KEYS = Object.keys(RIICHI_HARD_LIKE) as (keyof RiichiLearnedWeights)[]

type Trained = { four?: { weights?: Partial<RiichiLearnedWeights> }; three?: { weights?: Partial<RiichiLearnedWeights> } }

/** 訓練好的權重（learned.json 由 npm run train:riichi 產生）。 */
export function riichiLearnedWeights(players: 3 | 4): RiichiLearnedWeights {
  const t = trained as Trained
  return { ...RIICHI_HARD_LIKE, ...(players === 3 ? t.three : t.four)?.weights }
}

function learnedDiscard(v: RView, _rng: Rng, w: RiichiLearnedWeights): RAction {
  const me = v.seats[v.seat]
  const discards = legalDiscardTiles(v)
  if (me.riichi > 0) return discards[0]
  const legalKinds = new Set(discards.map((a) => kindOf(a.tile)))
  const visible = riichiVisibleCounts(v)
  const options = riichiDiscards(kindCounts(v.hand), me.melds.length, visible, v.avail).filter((o) => legalKinds.has(o.kind))
  const best = options[0]
  const threats = threatSeats(v).length > 0
  const han = handValueGuess(v)
  const fold = threats && (best.shanten >= 2 ? han < w.farPushHan : best.shanten === 1 && han < w.pushHan)
  const riskW = (!threats ? w.riskCalm : fold ? w.riskFolding : w.riskPushing) + (v.dealer === v.seat ? w.dealerRisk : 0)
  const counts = kindCounts(v.hand)

  let pick = best
  let bestScore = -Infinity
  for (const o of options) {
    const k: Tile = o.kind
    let score = -o.shanten * 1000 + o.effectiveCount
    if (riskW !== 0) score -= totalDanger(v, k, visible) * riskW
    score -= doraValue(v, k) * w.doraKeep
    if (k >= 27) score += isValueKind(v, k) ? -w.valueHonorKeep * Math.min(counts[k], 2) : w.guestHonor
    else if (isYaochu(k)) score += w.terminal
    // 不打會被包牌的牌（同向聽數有別的牌可以打時，和困難機器人一樣）
    if (paoRiskSeat(v, k, visible) !== null) score -= 900
    if (score > bestScore) {
      bestScore = score
      pick = o
    }
  }
  const tile = physicalFor(v, pick.kind)
  const riichi = discards.find((a) => a.tile === tile && a.riichi)
  if (riichi && (!threats || v.wallLeft >= w.riichiWall)) return riichi
  return { type: 'discard', seat: v.seat, tile }
}

/** 學出來的機器人：打牌和立直用學到的權重，其他沿用困難機器人。 */
export const riichiLearnedBot = (w: RiichiLearnedWeights): RBot => riichiBot('hard', (v, rng) => learnedDiscard(v, rng, w))
