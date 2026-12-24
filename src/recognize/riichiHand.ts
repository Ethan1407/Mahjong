/**
 * 單獨一手日麻的分析（截圖辨識或手動輸入的牌）：沒有牌河，所以沒有放銃危險度；
 * 剩餘張數只扣自己看得到的牌（手牌、副露、寶牌指示牌、拔北）。
 *
 * 做法：組一個「只有你自己」的局面（RView），直接用牌桌上的出牌建議（riichiAdvice），
 * 向聽、有效進張、聽牌時每一種聽牌有沒有役和點數、會不會打掉寶牌都和對局中一樣。
 */
import {
  DEFAULT_RIICHI_RULES,
  SANMA_RULES,
  availableKinds,
  isAgariShape,
  isOpenMeld,
  kindCounts,
  kindOf,
  pointsText,
  riichiAdvice,
  riichiEffective,
  riichiShanten,
  riichiWaitInfo,
  riichiWaits,
  riichiVisibleCounts,
  scoreAgari,
  type AgariResult,
  type RAction,
  type RiichiAdvice,
  type RMeld,
  type RView,
  type Tile,
  type WaitInfo,
} from '../riichi'

export interface RiichiHandInput {
  hand: Tile[]
  melds: RMeld[]
  doraIndicators: Tile[]
  kita: Tile[]
  /** 0 東 … 3 北。 */
  seatWind: number
  roundWind: number
  players: 3 | 4
}

export type RiichiHandAnalysis =
  /** 已經是和牌的形：自摸時最好的結果（沒有役時 result 為 null）。 */
  | { kind: 'win'; result: AgariResult | null; points: string | null }
  | { kind: 'discard'; advice: RiichiAdvice }
  | { kind: 'wait'; shanten: number; waits: WaitInfo[]; effective: Tile[]; effectiveCount: number }
  | { kind: 'invalid'; reason: string }

/** 組一個只有你自己的局面（座位 0；其他家沒有牌河、沒有副露）。 */
export function standaloneRiichiView(input: RiichiHandInput): RView {
  const n = input.players
  const rules = n === 3 ? SANMA_RULES : DEFAULT_RIICHI_RULES
  // 座位 0 的自風是 seatWind，所以莊家在 seatWind 個座位之前
  const dealer = (n - (input.seatWind % n)) % n
  const menzen = !input.melds.some(isOpenMeld)
  const counts = kindCounts(input.hand)
  const legal: RAction[] = []
  if (input.hand.length % 3 === 2) {
    for (const tile of [...new Set(input.hand)]) {
      legal.push({ type: 'discard', seat: 0, tile })
      const c = [...counts]
      c[kindOf(tile)]--
      if (menzen && riichiShanten(c, input.melds.length) === 0) legal.push({ type: 'discard', seat: 0, tile, riichi: true })
    }
    if (n === 3 && rules.kita && input.hand.some((t) => kindOf(t) === 30)) legal.push({ type: 'kita', seat: 0 })
  }
  return {
    seat: 0,
    hand: [...input.hand],
    waits: [],
    furiten: false,
    seats: [...Array(n).keys()].map((i) => ({
      melds: i === 0 ? input.melds : [],
      river: [],
      handCount: i === 0 ? input.hand.length : 13,
      riichi: 0,
      riichiIndex: -1,
      score: rules.startPoints,
      wind: (i - dealer + n) % n,
      kita: i === 0 ? input.kita : [],
    })),
    dealer,
    roundWind: input.roundWind,
    honba: 0,
    kyoutaku: 0,
    doraIndicators: input.doraIndicators,
    wallLeft: 60,
    turn: 0,
    phase: 'discard',
    drewThisTurn: input.hand.length % 3 === 2,
    lastDrawn: null,
    pendingTile: null,
    pendingFrom: null,
    pendingKind: null,
    legal,
    rules,
    avail: availableKinds(n),
  }
}

export function analyzeRiichiHand(input: RiichiHandInput): RiichiHandAnalysis {
  const { hand, melds } = input
  if (melds.length > 4) return { kind: 'invalid', reason: '副露最多 4 組' }
  const size = hand.length + melds.length * 3
  if (size !== 13 && size !== 14) return { kind: 'invalid', reason: `手牌加副露共 ${size} 張，要 13 張（等摸牌）或 14 張（輪到你打）才能分析` }
  const v = standaloneRiichiView(input)
  if (kindCounts([...hand, ...melds.flatMap((m) => m.tiles), ...input.doraIndicators, ...input.kita]).some((x) => x > 4)) {
    return { kind: 'invalid', reason: '有一種牌超過 4 張（含寶牌指示牌）' }
  }
  const counts = kindCounts(hand)
  const dealer = input.seatWind === 0

  if (size === 14) {
    if (isAgariShape(counts, melds.length)) {
      // 不知道最後摸到的是哪張：每一種都試，取自摸點數最高的
      let best: AgariResult | null = null
      for (const winTile of new Set(hand)) {
        const r = scoreAgari(
          {
            hand,
            melds,
            winTile,
            tsumo: true,
            seatWind: input.seatWind,
            roundWind: input.roundWind,
            riichi: 0,
            doraIndicators: input.doraIndicators,
            players: input.players,
            kita: input.kita,
          },
          v.rules,
        )
        if (r && (!best || r.base > best.base)) best = r
      }
      return { kind: 'win', result: best, points: best ? pointsText(best.base, dealer, true, input.players, v.rules.tsumoLoss) : null }
    }
    const advice = riichiAdvice(v)
    return advice ? { kind: 'discard', advice } : { kind: 'invalid', reason: '沒有可以打的牌' }
  }

  const visible = riichiVisibleCounts(v)
  const shanten = riichiShanten(counts, melds.length)
  if (shanten === 0) {
    const waits = riichiWaits(counts, melds.length, v.avail).map((k) => riichiWaitInfo(v, hand, k, visible, new Set()))
    return { kind: 'wait', shanten, waits, effective: waits.map((w) => w.kind), effectiveCount: waits.reduce((a, w) => a + w.left, 0) }
  }
  const effective = riichiEffective(counts, melds.length, v.avail)
  return { kind: 'wait', shanten, waits: [], effective, effectiveCount: effective.reduce((a, k) => a + Math.max(0, 4 - visible[k]), 0) }
}
