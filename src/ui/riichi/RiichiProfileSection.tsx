/**
 * 個人中心的日麻區塊：失誤統計（最常犯的類型、當莊與否）、打牌風格與最近的日麻牌譜（可以打開復盤）。
 * 四麻和三麻各一個區塊（mode）。
 */
import { useState } from 'react'
import { R_ISSUE_HINTS, R_ISSUE_NAMES } from '../../riichi'
import { RIICHI_REPLAY_LIMIT, loadRiichiReplays, loadRiichiStats, topRiichiIssues, type RiichiMode, type SavedRiichiReplay } from '../../riichiStorage'
import { RiichiReplayScreen } from './RiichiReplayScreen'
import { RiichiStyleCard } from './RiichiStyleCard'

const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—')
const dateText = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

/** 資料清除後，父層換一個 key 讓這個區塊重新讀取。 */
export function RiichiProfileSection({ mode = 'riichi' }: { mode?: RiichiMode }) {
  const [stats] = useState(() => loadRiichiStats(mode))
  const [replays] = useState(() => loadRiichiReplays(mode))
  const name = mode === 'sanma' ? '三麻' : '日麻'
  const [open, setOpen] = useState<SavedRiichiReplay | null>(null)
  const mistakes = stats.bySeverity.minor + stats.bySeverity.medium + stats.bySeverity.major
  const top = topRiichiIssues(stats, 20).slice(0, 3)
  const role = (dealer: boolean) => {
    const es = stats.recent.filter((e) => e.dealer === dealer)
    const d = es.reduce((a, e) => a + e.decisions, 0)
    const m = es.reduce((a, e) => a + e.bySeverity.minor + e.bySeverity.medium + e.bySeverity.major, 0)
    return { hands: es.length, rate: pct(m, d) }
  }
  const dealer = role(true)
  const other = role(false)

  return (
    <section aria-labelledby={`${mode}-profile-title`}>
      <h2 id={`${mode}-profile-title`}>{mode === 'sanma' ? '三人麻將' : '日本麻將'}</h2>
      {stats.hands === 0 ? (
        <p className="section-note">還沒有打過{name}。打完一局就會自動復盤，失誤統計和牌譜會出現在這裡。</p>
      ) : (
        <>
          <p className="section-note">
            復盤了 {stats.hands} 局、{stats.decisions} 個決定，失誤 {mistakes} 次（{pct(mistakes, stats.decisions)}）：大失誤 {stats.bySeverity.major}・中失誤{' '}
            {stats.bySeverity.medium}・小失誤 {stats.bySeverity.minor}。最近的局裡，當莊時失誤率 {dealer.rate}（{dealer.hands} 局），不當莊 {other.rate}（{other.hands} 局）。
          </p>
          {top.length > 0 ? (
            <>
              <h3>最近 20 局最常犯的錯誤</h3>
              <ol className="mistake-top">
                {top.map(([code, n]) => (
                  <li key={code}>
                    <strong>
                      {R_ISSUE_NAMES[code]}（{n} 次）
                    </strong>
                    ：{R_ISSUE_HINTS[code]}
                  </li>
                ))}
              </ol>
            </>
          ) : (
            <p className="section-note">最近 20 局沒有失誤，打得很好！</p>
          )}
        </>
      )}

      {stats.hands > 0 && (
        <>
          <h3>打牌風格</h3>
          <RiichiStyleCard replays={replays} sanma={mode === 'sanma'} />
        </>
      )}

      {replays.length > 0 && (
        <>
          <h3>最近的{name}對局</h3>
          <p className="section-note">保留最近 {RIICHI_REPLAY_LIMIT} 局的牌譜。</p>
          <ul className="replay-list">
            {replays.map((r) => (
              <li key={r.id}>
                <span className="stat-note">{dateText(r.at)}</span>
                <span className="replay-list-text">
                  <strong>
                    {r.roundLabel}
                    {r.dealer ? '（你當莊）' : ''}
                  </strong>
                  <br />
                  {r.resultText}，你 {r.delta > 0 ? `+${r.delta}` : r.delta} 點
                  <br />
                  <span className="stat-note">
                    大失誤 {r.counts.major}・中失誤 {r.counts.medium}・小失誤 {r.counts.minor}
                  </span>
                </span>
                <button type="button" onClick={() => setOpen(r)}>
                  復盤
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {open && <RiichiReplayScreen record={open.record} title={open.roundLabel} onClose={() => setOpen(null)} />}
    </section>
  )
}
