/**
 * 聽牌提示：摸牌後只要打出一張就能聽牌時，列出每一種「打了就聽」的打法，
 * 並估計哪一種比較有機會胡：
 *   1. 聽哪些牌、還剩幾張（扣掉你看得到的牌）
 *   2. 這些牌別人會不會打出來（字牌、么九比較常被打；牌河已經有人打過的，別人覺得安全也比較敢打）
 *   3. 胡別人的牌／自摸各是幾台
 *   4. 這一局胡到的機會（粗估，已扣掉被別人先胡走的可能）
 *
 * 只用你的視角（PlayerView）看得到的資訊。
 */
import {
  isHonor,
  isTerminal,
  rankOf,
  scoreHand,
  toCounts,
  waits,
  windTile,
  type RuleConfig,
  type Tile,
} from '../engine'
import { visibleCounts, type PlayerView } from '../game'

export interface WaitInfo {
  tile: Tile
  /** 還剩幾張（扣掉你看得到的）。 */
  left: number
  /** 胡別人打的這張是幾台（牌型台數，不含莊家）。 */
  ronTai: number
  /** 自摸這張是幾台。 */
  tsumoTai: number
  /** 別人打出這張的難易度（0–1，越高越容易被打出來）。 */
  outflow: number
}

export interface TenpaiOption {
  /** 打這張就聽牌。 */
  discard: Tile
  waits: WaitInfo[]
  /** 聽的牌一共還剩幾張。 */
  left: number
  /** 牌摸完前胡到的機會（0–1，粗估）。 */
  chance: number
  /** 聽的牌裡最高的台數（胡別人的牌）。 */
  maxTai: number
  /** 一句話說明為什麼好或不好。 */
  notes: string[]
}

export interface TenpaiAnalysis {
  /** 依胡牌機會由高到低。 */
  options: TenpaiOption[]
  /** 胡牌機會最高的打法。 */
  best: TenpaiOption
  /** 台數明顯比較高、但機會稍低的打法（給想拚台數的人參考）。 */
  bigger: TenpaiOption | null
}

/** 別人打出某張牌的難易度：字牌、么九比較常被打出來；中張別人常常自己要用。 */
function baseOutflow(t: Tile, view: PlayerView): number {
  if (isHonor(t)) {
    const valuable = t >= 31 || t === windTile(view.roundWind)
    return valuable ? 0.6 : 0.8
  }
  if (isTerminal(t)) return 0.65
  const r = rankOf(t)
  if (r === 2 || r === 8) return 0.5
  return 0.38
}

function outflowOf(t: Tile, view: PlayerView, seen: readonly number[]): number {
  let f = baseOutflow(t, view)
  // 牌河裡已經有人打過：別人會覺得這張比較安全，比較敢打
  const inRiver = view.seats.some((sv) => sv.seat !== view.seat && sv.river.some((r) => r.tile === t))
  if (inRiver) f *= 1.25
  // 字牌已經出現兩張以上：別人留著也湊不成刻子，很快就會打掉
  if (isHonor(t) && seen[t] >= 2) f *= 1.2
  return Math.min(1, f)
}

/** 每一輪被別人先胡走的機會（粗估）。 */
const OTHERS_WIN_PER_ROUND = 0.04

function removeOne(tiles: readonly Tile[], t: Tile): Tile[] {
  const out = [...tiles]
  out.splice(out.indexOf(t), 1)
  return out
}

/**
 * 打出某張牌之後（16 張）聽哪些牌、各幾台、機會多大。
 * 不是聽牌就回傳 null。
 */
export function tenpaiAfter(view: PlayerView, discard: Tile, rules: RuleConfig): TenpaiOption | null {
  const me = view.seats[view.seat]
  const hand = removeOne(view.hand, discard)
  const counts = toCounts(hand)
  const ws = waits(counts, me.melds.length, { allowLiguLigu: rules.allowLiguLigu })
  if (ws.length === 0) return null

  // 打出去的那張原本就在你手上，已經算在看得到的牌裡（之後會留在牌河）
  const seen = visibleCounts(view)
  const unseen = Math.max(1, 34 * 4 - seen.reduce((a, b) => a + b, 0))
  const seatWind = me.seatWind

  const infos: WaitInfo[] = ws.map((w) => {
    const ctx = {
      concealed: [...hand, w],
      melds: me.melds,
      winningTile: w,
      flowers: me.flowers,
      seatWind,
      roundWind: view.roundWind,
    }
    const ron = scoreHand({ ...ctx, selfDrawn: false }, rules)
    const tsumo = scoreHand({ ...ctx, selfDrawn: true }, rules)
    return {
      tile: w,
      left: Math.max(0, 4 - seen[w]),
      ronTai: ron.valid ? ron.tai : 0,
      tsumoTai: tsumo.valid ? tsumo.tai : 0,
      outflow: outflowOf(w, view, seen),
    }
  })

  const left = infos.reduce((a, w) => a + w.left, 0)
  // 粗估：之後你大約還能摸 wall/4 次，每一輪你摸一張、其他三家各打一張；
  // 每一輪也有一點機會被別人先胡走（這局就結束了）
  const draws = Math.max(0, Math.ceil(view.wallDrawable / 4))
  const pDraw = left / unseen
  const pDiscard = infos.reduce((a, w) => a + w.left * w.outflow, 0) / unseen
  const pRound = 1 - (1 - pDraw) * Math.pow(1 - pDiscard, 3)
  let alive = 1
  let chance = 0
  for (let k = 0; k < draws && left > 0; k++) {
    chance += alive * pRound
    alive *= (1 - pRound) * (1 - OTHERS_WIN_PER_ROUND)
  }

  const notes: string[] = []
  if (left === 0) notes.push('聽的牌都已經看得到了，不可能胡')
  else if (left <= 2) notes.push(`只剩 ${left} 張，很難等到`)
  if (ws.length >= 3) notes.push(`聽 ${ws.length} 種牌，選擇多`)
  else if (ws.length === 1 && left > 0) notes.push('只聽一種牌（獨聽 +1 台）')
  const easy = infos.filter((w) => w.left > 0 && w.outflow >= 0.6)
  if (easy.length > 0 && left > 0) notes.push('有字牌或么九牌，別人比較常打出來')
  const safeLooking = infos.filter((w) => w.left > 0 && view.seats.some((sv) => sv.seat !== view.seat && sv.river.some((r) => r.tile === w.tile)))
  if (safeLooking.length > 0) notes.push('有人打過同樣的牌，別人會以為安全')

  return {
    discard,
    waits: infos,
    left,
    chance,
    maxTai: Math.max(...infos.map((w) => w.ronTai)),
    notes,
  }
}

/** 摸牌後（輪到你打牌）有哪些打法可以聽牌；一種都沒有就回傳 null。 */
export function analyzeTenpai(view: PlayerView, rules: RuleConfig): TenpaiAnalysis | null {
  const kinds = [...new Set(view.hand)]
  const options = kinds.map((t) => tenpaiAfter(view, t, rules)).filter((o): o is TenpaiOption => o !== null)
  if (options.length === 0) return null
  options.sort((a, b) => b.chance - a.chance || b.maxTai - a.maxTai || b.left - a.left || a.discard - b.discard)
  const best = options[0]
  // 台數至少多 2 台、機會也不會差太多（至少有最好的一半），才另外提出來
  const bigger =
    options.find((o) => o !== best && o.maxTai >= best.maxTai + 2 && o.chance >= best.chance * 0.5 && o.left > 0) ?? null
  return { options, best, bigger }
}
