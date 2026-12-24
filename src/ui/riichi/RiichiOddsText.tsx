/**
 * 顯示日麻和了率模擬的結果：打牌提示的一行說明、表格裡的一格。
 */
import { tileName, type RiichiOdds, type RiichiSimOdds, type Tile } from '../../riichi'

const pct = (x: number) => `${Math.round(x * 100)}%`

/** 打這張之後的和了率、平均點數；比最好的打法低很多時順便提一下。 */
export function RiichiOddsText({ odds, kind }: { odds: Map<Tile, RiichiOdds> | null; kind: Tile }) {
  if (!odds) return <p className="riichi-odds">和了率：<span className="riichi-odds-muted">模擬中…</span></p>
  const o = odds.get(kind)
  if (!o) return null
  const best = [...odds.values()].reduce((a, b) => (b.winRate > a.winRate ? b : a))
  return (
    <p className="riichi-odds">
      和了率約 <strong>{pct(o.winRate)}</strong>（自摸 {pct(o.tsumoRate)}）
      {o.avgPoints !== null && `，和了平均 ${Math.round(o.avgPoints / 100) * 100} 點`}
      {best.kind !== kind && best.winRate - o.winRate >= 0.03 && <span className="riichi-odds-muted">；打 {tileName(best.kind)} 約 {pct(best.winRate)}</span>}
      <span className="riichi-odds-note">把看不到的牌隨機模擬 {o.trials} 次（含別人先和），適合拿來比較打法</span>
    </p>
  )
}

/** 表格裡的和了率一格：還在算顯示「…」，沒有結果顯示「—」，最高的標粗。 */
export function oddsCell(o: RiichiSimOdds | null, ready: boolean, topRate: number | null) {
  if (!ready) return <td className="riichi-odds-muted">…</td>
  if (!o) return <td>—</td>
  const top = topRate !== null && o.winRate === topRate && o.winRate > 0
  return (
    <td className={top ? 'riichi-odds-top' : undefined}>
      {pct(o.winRate)}
      {o.avgPoints !== null && <span className="riichi-odds-muted">（{(o.avgPoints / 1000).toFixed(1)}k）</span>}
    </td>
  )
}
