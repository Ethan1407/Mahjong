/**
 * 日麻的打牌風格：和同桌機器人（同一副牌）比較你的攻守、立直與副露、速度與打點。
 */
import { useMemo } from 'react'
import { MIN_RIICHI_STYLE_HANDS, analyzeRiichiStyle, rrate, type RSeatStyle } from '../../riichi'
import type { SavedRiichiReplay } from '../../riichiStorage'

const pct = (x: number) => `${Math.round(x * 100)}%`
const avg = (s: RSeatStyle, a: keyof RSeatStyle, b: keyof RSeatStyle, digits = 1) => (s[b] > 0 ? rrate(s[a], s[b]).toFixed(digits) : '—')
const points = (s: RSeatStyle, a: keyof RSeatStyle, b: keyof RSeatStyle) => (s[b] > 0 ? `${Math.round(rrate(s[a], s[b]) / 100) * 100}` : '—')
const ratio = (s: RSeatStyle, a: keyof RSeatStyle, b: keyof RSeatStyle) => (s[b] > 0 ? pct(rrate(s[a], s[b])) : '—')

export function RiichiStyleCard({ replays, sanma = false }: { replays: SavedRiichiReplay[]; sanma?: boolean }) {
  const report = useMemo(() => analyzeRiichiStyle(replays.map((r) => r.record)), [replays])
  if (!report) {
    return (
      <p className="section-note">
        至少要有 {MIN_RIICHI_STYLE_HANDS} 局牌譜才能分析（目前 {replays.length} 局）。打完一局會自動存下牌譜。
      </p>
    )
  }
  const { me, bots } = report
  const rows: [string, string, string][] = [
    ['和了率', ratio(me, 'wins', 'hands'), ratio(bots, 'wins', 'hands')],
    ['放銃率', ratio(me, 'dealIns', 'hands'), ratio(bots, 'dealIns', 'hands')],
    ['立直率', ratio(me, 'riichi', 'hands'), ratio(bots, 'riichi', 'hands')],
    ['副露率（有吃碰的局）', ratio(me, 'openHands', 'hands'), ratio(bots, 'openHands', 'hands')],
    ['有人立直時打危險牌', ratio(me, 'pushes', 'pressured'), ratio(bots, 'pushes', 'pressured')],
    ['和了平均點數', points(me, 'winPoints', 'wins'), points(bots, 'winPoints', 'wins')],
    ['放銃平均點數', points(me, 'dealInPoints', 'dealIns'), points(bots, 'dealInPoints', 'dealIns')],
    ['和了時打了幾張', avg(me, 'winTurns', 'wins'), avg(bots, 'winTurns', 'wins')],
    ['平均第幾巡立直', avg(me, 'riichiTurns', 'riichi'), avg(bots, 'riichiTurns', 'riichi')],
    ['流局時聽牌', ratio(me, 'drawTenpai', 'draws'), ratio(bots, 'drawTenpai', 'draws')],
  ]
  return (
    <div className="style-card">
      <ul className="style-traits">
        {report.traits.map((t) => (
          <li key={t.label}>
            <strong>{t.label}</strong>
            <span>{t.detail}</span>
          </li>
        ))}
      </ul>
      <table className="stat-table">
        <thead>
          <tr>
            <th>項目</th>
            <th>你</th>
            <th>同桌機器人平均</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, a, b]) => (
            <tr key={label}>
              <td>{label}</td>
              <td>{a}</td>
              <td>{b}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="section-note">
        根據最近 {report.hands} 局的牌譜，和同一局的{sanma ? '兩' : '三'}個機器人比較（同一副牌，比較公平）。「危險牌」是沒有筋、不是現物的數牌這類估計危險度高的牌；點數都以榮和的點數算，不含本場和立直棒。
        {report.lowSample && ' 局數還少，結論可能不穩，多打幾局會更準。'}
      </p>
    </div>
  )
}
