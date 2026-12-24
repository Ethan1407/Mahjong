/**
 * 日麻的吃碰建議：比較每一種喊法和不喊（向聽、進張、要再打哪張、還能做的役、會不會失去門前）。
 * 牌桌的鳴牌選項和復盤畫面都用。odds 有給（陣列，和 options 同順序；null 代表還在算）就多一欄和了率。
 */
import { tileName, type RiichiClaimAdvice, type RiichiSimOdds } from '../../riichi'
import { oddsCell } from './RiichiOddsText'

const shantenText = (n: number) => (n < 0 ? '和牌' : n === 0 ? '聽牌' : `${n} 向聽`)

export function RiichiClaimHint({ advice, chosen, odds }: { advice: RiichiClaimAdvice; chosen?: number; odds?: (RiichiSimOdds | null)[] | null }) {
  const showOdds = odds !== undefined
  const topRate = odds ? Math.max(...odds.map((o) => o?.winRate ?? 0)) : null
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
            {showOdds && <th>和了率</th>}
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
              {showOdds && (o.action.type === 'ron' ? <td>—</td> : oddsCell(odds?.[i] ?? null, !!odds, topRate))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="riichi-hint-reason">{advice.reason}</p>
      {showOdds && <p className="riichi-odds-note">和了率是把看不到的牌隨機模擬 {odds?.find((o) => o)?.trials ?? '…'} 次的估計（含別人先和）；括號是和了時平均拿幾點。</p>}
    </div>
  )
}
