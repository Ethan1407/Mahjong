/**
 * 單獨一手牌的分析（截圖辨識或手動輸入的牌）：沒有牌局資訊，所以只算進攻效率，
 * 剩餘張數只扣自己看得到的牌（手牌與副露）。
 */
import { analyzeDiscards, effectiveTiles, isWinningHand, shanten, toCounts, waits, type DiscardOption, type Tile } from '../engine'

export type HandAnalysis =
  | { kind: 'win' }
  | { kind: 'discard'; options: (DiscardOption & { waits: Tile[] })[] }
  | { kind: 'wait'; shanten: number; waits: Tile[]; effective: Tile[]; effectiveCount: number }
  | { kind: 'invalid'; reason: string }

export function analyzeHand(hand: Tile[], melds: Tile[][]): HandAnalysis {
  const meldCount = melds.length
  const counts = toCounts(hand)
  const visible = toCounts([...hand, ...melds.flat()])
  if (visible.some((n) => n > 4)) return { kind: 'invalid', reason: '有一種牌超過 4 張' }
  const size = hand.length + meldCount * 3
  if (meldCount > 5) return { kind: 'invalid', reason: '副露最多 5 組' }
  if (size === 17) {
    if (isWinningHand(counts, meldCount)) return { kind: 'win' }
    const options = analyzeDiscards(counts, meldCount, visible).map((o) => {
      if (o.shanten !== 0) return { ...o, waits: [] }
      const c = [...counts]
      c[o.tile]--
      return { ...o, waits: waits(c, meldCount) }
    })
    return { kind: 'discard', options }
  }
  if (size === 16) {
    const ws = waits(counts, meldCount)
    const s = ws.length > 0 ? 0 : shanten(counts, meldCount)
    const effective = s === 0 ? ws : effectiveTiles(counts, meldCount)
    const effectiveCount = effective.reduce((a, t) => a + Math.max(0, 4 - visible[t]), 0)
    return { kind: 'wait', shanten: s, waits: ws, effective, effectiveCount }
  }
  return { kind: 'invalid', reason: `手牌加副露共 ${size} 張，要 16 張（等摸牌）或 17 張（輪到你打）才能分析` }
}
