/**
 * 日麻的吃碰建議：比較每一種喊法和不喊（向聽、進張、要再打哪張、還能做的役、會不會失去門前）。
 * 牌桌的鳴牌選項和復盤畫面都用。
 */
import { tileName, type RiichiClaimAdvice } from '../../riichi'

const shantenText = (n: number) => (n < 0 ? '和牌' : n === 0 ? '聽牌' : `${n} 向聽`)

export function RiichiClaimHint({ advice, chosen }: { advice: RiichiClaimAdvice; chosen?: number }) {
  return (
    <div className="riichi-claim-hint">
      <table className="riichi-options">
        <thead>
          <tr>
            <th>選擇</th>
            <th>之後</th>
            <th>進張</th>
            <th>再打</th>
            <th>還能做的役</th>
          </tr>
        </thead>
        <tbody>
          {advice.options.map((o, i) => (
            <tr key={i} className={[i === advice.recommended ? 'rec' : '', i === chosen ? 'chosen' : ''].join(' ').trim() || undefined}>
              <td>
                {o.label}
                {i === advice.recommended && <span className="riichi-tag">建議</span>}
                {i === chosen && <span className="riichi-tag">你選</span>}
              </td>
              <td>{shantenText(o.shanten)}</td>
              <td>{o.action.type === 'ron' ? '—' : o.effectiveCount}</td>
              <td>{o.thenDiscard !== null ? tileName(o.thenDiscard) : '—'}</td>
              <td>
                {o.action.type === 'ron' ? '—' : o.yaku.length > 0 ? o.yaku.join('、') : <span className="riichi-warn">沒有役</span>}
                {o.losesMenzen && <span className="riichi-note">（失去門前）</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="riichi-hint-reason">{advice.reason}</p>
    </div>
  )
}
