/**
 * 自我對打學出來的機器人（實驗用，scripts/train.ts 訓練）。
 *
 * 打牌時把每一張可以打的牌算出幾個「特徵」（打完的向聽數、進張、放槍危險度、牌型價值…），
 * 用一組權重加總成分數，打分數最高的牌。權重不是人寫的，是讓機器人和規則機器人大量對打、
 * 用交叉熵方法（Cross-Entropy Method）一代一代調出來的：每一代抽一批權重去打，
 * 留下贏最多的那幾組，往它們的平均值移動。
 *
 * 吃碰槓的判斷沿用困難機器人，只學「打哪張」；這樣比較的就是出牌策略本身。
 * 和規則引擎比誰強：npm run simulate -- --bots learned,hard,hard,hard
 */
import { analyzeDiscards, isHonor, isTerminal, tileName, type Rng, type Tile } from '../engine'
import type { PlayerView } from '../game'
import { decideClaim, decideKong, flushPlan, isValueHonor, makeCtx, type Brain, type Decision } from './brains'
import { tileDanger } from './danger'
import trained from './learned.json'

export interface LearnedWeights {
  /** 沒有人像聽牌時，危險度的權重。 */
  riskCalm: number
  /** 有人像聽牌、自己也快聽牌（≤1 向聽）時的危險度權重。 */
  riskPushing: number
  /** 有人像聽牌、自己還遠（≥2 向聽）時的危險度權重。 */
  riskFolding: number
  /** 對手聽牌機率超過這個值，就算「有壓力」。 */
  pressure: number
  /** 保留有台的字牌對子（三元、門風、圈風）。 */
  valueHonorPair: number
  /** 做一色時打掉其他花色。 */
  flushOff: number
  /** 打掉孤張字牌。 */
  isolatedHonor: number
  /** 打掉么九牌。 */
  terminal: number
  /** 打掉自己莊家時的危險牌（莊家放槍賠更多）。 */
  dealerRisk: number
}

/** 起點：照困難機器人的做法換算的權重。 */
export const HARD_LIKE: LearnedWeights = {
  riskCalm: 30,
  riskPushing: 60,
  riskFolding: 400,
  pressure: 0.45,
  valueHonorPair: 6,
  flushOff: 4,
  isolatedHonor: 0,
  terminal: 0,
  dealerRisk: 0,
}

export const WEIGHT_KEYS = Object.keys(HARD_LIKE) as (keyof LearnedWeights)[]

/** 訓練好的權重（learned.json 由 npm run train 產生）。 */
export const LEARNED_WEIGHTS: LearnedWeights = { ...HARD_LIKE, ...(trained as { weights?: Partial<LearnedWeights> }).weights }

export function learnedDiscard(view: PlayerView, rng: Rng, w: LearnedWeights): Decision {
  const ctx = makeCtx(view)
  const options = analyzeDiscards(ctx.counts, ctx.meldCount, ctx.visible)
  const kong = decideKong(ctx, 'hard', rng, options[0].shanten)
  if (kong) return kong

  const best = options[0]
  const underPressure = ctx.threat.tenpai >= w.pressure
  const riskW = !underPressure ? w.riskCalm : best.shanten <= 1 ? w.riskPushing : w.riskFolding
  const isDealer = view.dealer === view.seat
  const plan = flushPlan(ctx)

  let pick = best
  let bestScore = -Infinity
  for (const o of options) {
    const t: Tile = o.tile
    const risk = tileDanger(view, t, ctx.reads).risk
    let score = -o.shanten * 1000 + o.effectiveCount - risk * (riskW + (isDealer ? w.dealerRisk : 0))
    if (isHonor(t) && isValueHonor(view, t) && ctx.counts[t] >= 2) score -= w.valueHonorPair
    if (plan !== null && !isHonor(t)) score += Math.floor(t / 9) === plan ? -w.flushOff : w.flushOff
    if (isHonor(t) && ctx.counts[t] === 1) score += w.isolatedHonor
    if (isTerminal(t)) score += w.terminal
    if (score > bestScore) {
      bestScore = score
      pick = o
    }
  }
  const after = pick.shanten <= 0 ? '打完聽牌' : `打完 ${pick.shanten} 向聽`
  return { action: { type: 'discard', seat: view.seat, tile: pick.tile }, reason: `打${tileName(pick.tile)}：${after}（學習出來的權重）` }
}

export const learnedBrain =
  (w: LearnedWeights = LEARNED_WEIGHTS): Brain =>
  (view, rng) => {
    const win = view.legal.find((a) => a.type === 'tsumo' || a.type === 'ron')
    if (win) return { action: win, reason: win.type === 'tsumo' ? '自摸！' : '胡了！' }
    if (view.phase === 'discard') return learnedDiscard(view, rng, w)
    return decideClaim(makeCtx(view), 'hard', rng)
  }
