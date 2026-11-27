import { useMemo } from 'react'
import type { SavedReplay } from '../replays'
import { MIN_STYLE_HANDS, analyzeStyle, rate } from '../style'

const pct = (x: number) => `${Math.round(x * 100)}%`

/** 打牌風格：和同桌機器人（同一副牌）比較你的攻守、吃碰、速度。 */
export function StyleCard({ replays }: { replays: SavedReplay[] }) {
  const report = useMemo(() => analyzeStyle(replays.map((r) => r.record)), [replays])
  if (!report) {
    return <p className="section-note">至少要有 {MIN_STYLE_HANDS} 局牌譜才能分析（目前 {replays.length} 局）。打完一局會自動存下牌譜。</p>
  }
  const { me, bots } = report
  const rows: [string, string, string][] = [
    ['胡牌率', pct(rate(me.wins, me.hands)), pct(rate(bots.wins, bots.hands))],
    ['放槍率', pct(rate(me.dealIns, me.hands)), pct(rate(bots.dealIns, bots.hands))],
    ['有人可能聽牌時打危險牌', pct(rate(me.pushes, me.pressured)), pct(rate(bots.pushes, bots.pressured))],
    ['每局吃碰', rate(me.calls, me.hands).toFixed(1), rate(bots.calls, bots.hands).toFixed(1)],
    ['維持門清的局', pct(rate(me.closedHands, me.hands)), pct(rate(bots.closedHands, bots.hands))],
    ['胡牌平均台數', me.wins ? rate(me.tai, me.wins).toFixed(1) : '—', bots.wins ? rate(bots.tai, bots.wins).toFixed(1) : '—'],
    ['胡牌時打了幾張', me.wins ? rate(me.winTurns, me.wins).toFixed(1) : '—', bots.wins ? rate(bots.winTurns, bots.wins).toFixed(1) : '—'],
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
        根據最近 {report.hands} 局的牌譜，和同一局的三個機器人比較（同一副牌，比較公平）。「危險牌」是打牌分析估計中、高風險的牌。
        {report.lowSample && ' 局數還少，結論可能不穩，多打幾局會更準。'}
      </p>
    </div>
  )
}
