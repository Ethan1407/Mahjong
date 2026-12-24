/**
 * 吃碰建議（浮在手牌上方的選擇框裡）：別人打出可以吃、碰、槓的牌時，
 * 比較每一種選擇喊了之後幾向聽、進張幾張、有沒有台、會不會失去門清、胡牌機率，並標出建議。
 */
import { claimLabel, type ClaimAnalysis, type ClaimOdds, type ClaimOption } from '../analysis/claimAnalysis'
import { tileName } from '../engine'
import { Tile } from './Tile'
import { seatName } from './useGame'

const SHANTEN_TEXT = (n: number) => (n <= 0 ? (n < 0 ? '胡牌' : '聽牌') : `${n} 向聽`)

/** 一種選擇的備註：有台、失去門清、吃完要打的牌和它的放槍風險。 */
function notesOf(o: ClaimOption, a: ClaimAnalysis): string[] {
  const out: string[] = []
  for (const t of o.gainedTai) out.push(`${t.name} +${t.tai}`)
  if (o.kind !== 'pass' && o.losesMenqing && a.menqingTai > 0) out.push(`失去門清 −${a.menqingTai}`)
  if (o.kind === 'minkan') out.push('補一張牌')
  if (o.discard !== null) {
    const risky = o.discardDanger && (o.discardDanger.level === 'high' || o.discardDanger.level === 'mid')
    out.push(`再打${tileName(o.discard)}${risky ? `（放槍風險${o.discardDanger!.level === 'high' ? '高' : '中'}）` : ''}`)
  }
  return out
}

export function ClaimHint({
  analysis,
  odds,
  chosen,
  noOdds = false,
}: {
  analysis: ClaimAnalysis
  /** 每種選擇的模擬（和 analysis.options 同順序）；還在算時為 null。 */
  odds: ClaimOdds[] | null
  /** 復盤用：你選了哪一個（options 的索引）。 */
  chosen?: number
  /** 復盤用：這一手沒有模擬（不是還在算）。 */
  noOdds?: boolean
}) {
  const rec = analysis.options[analysis.recommended]
  const topValue = odds ? Math.max(...odds.map((o) => o.value)) : null
  return (
    <div className="claim-hint" aria-live="polite">
      <p className="claim-hint-rec">
        建議
        <strong>{rec.kind === 'pass' ? '不喊' : claimLabel(rec, analysis.tile)}</strong>：{analysis.reason}
      </p>
      {analysis.threat && (
        <p className="claim-hint-warn">
          {seatName(analysis.threat.seat)}可能聽牌了（約 {Math.round(analysis.threat.tenpai * 100)}%），你還有 {analysis.pass.shanten} 向聽：
          喊了要多打一張牌，比較容易放槍。
        </p>
      )}
      <table className="compare-table claim-table">
        <thead>
          <tr>
            <th>選擇</th>
            <th>之後</th>
            <th>進張</th>
            <th>胡牌率</th>
            <th>備註</th>
          </tr>
        </thead>
        <tbody>
          {analysis.options.map((o, i) => {
            const od = odds?.[i]
            return (
              <tr key={i} className={[i === analysis.recommended ? 'rec' : '', i === chosen ? 'sel' : ''].join(' ').trim() || undefined}>
                <td>
                  <span className="claim-choice-cell">
                    {o.kind === 'chow' ? (
                      <>
                        吃
                        {o.chowTiles.map((t, k) => (
                          <Tile key={k} tile={t} size="xs" highlight={t === analysis.tile} />
                        ))}
                      </>
                    ) : (
                      claimLabel(o, analysis.tile)
                    )}
                    {i === chosen && <span className="rec-mark">你選</span>}
                    {i === analysis.recommended && <span className="rec-mark">建議</span>}
                  </span>
                </td>
                <td>{SHANTEN_TEXT(o.shanten)}</td>
                <td>{o.effectiveCount} 張</td>
                <td
                  className={od && od.value === topValue ? 'odds-top' : undefined}
                  title={od?.avgTai != null ? `胡的時候平均 ${od.avgTai.toFixed(1)} 台` : undefined}
                >
                  {od ? `${Math.round(od.winRate * 100)}%${od.avgTai !== null ? `・${od.avgTai.toFixed(1)} 台` : ''}` : noOdds ? '—' : '…'}
                </td>
                <td className="claim-notes">{notesOf(o, analysis).join('、') || '—'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {!noOdds && (
        <p className="hint-muted claim-hint-foot">胡牌率是把看不到的牌隨機模擬 {odds?.[0]?.trials ?? '…'} 次的估計；台數高的選擇，胡一次也賺得多。</p>
      )}
    </div>
  )
}
