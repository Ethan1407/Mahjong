import { useState } from 'react'
import { DIFFICULTIES } from '../difficulty'
import { loadStats, percent, resetStats, type StatLevel } from '../profile'
import { CATEGORY_HINTS, CATEGORY_NAMES, MISTAKE_CATEGORIES } from '../analysis/review'
import { loadMistakeStats, mistakesOf, resetMistakeStats, topCategories, type MistakeStats, type RoleStats } from '../mistakeStats'
import { STAKES, STARTING_BALANCE, formatChips, formatMoney, loadWallet, netChips as netOf } from '../wallet'
import { ChipChart } from './ChipChart'
import { formatDuration } from './format'
import { DecorMenu } from './DecorMenu'
import { ReplayScreen } from './ReplayScreen'
import { CategoryBars, RateTrend } from './MistakeCharts'
import { REPLAY_LIMIT, clearReplays, loadReplays, type SavedReplay } from '../replays'

const LEVELS: StatLevel[] = ['easy', 'normal', 'hard']
const moneyClass = (n: number) => (n > 0 ? 'pos' : n < 0 ? 'neg' : undefined)
const dateText = (t: number | null) =>
  t === null ? '—' : new Date(t).toLocaleString('zh-TW', { year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function ProfileScreen({ onBack }: { onBack: () => void }) {
  const [stats, setStats] = useState(loadStats)
  const [mistakes, setMistakes] = useState(loadMistakeStats)
  const [replays, setReplays] = useState(loadReplays)
  const [open, setOpen] = useState<SavedReplay | null>(null)
  // 只在進入畫面時讀一次（原本每次重繪都重讀 localStorage）
  const [wallet] = useState(loadWallet)
  const refills = wallet.refills ?? 0
  const netChips = netOf(wallet)
  const s = stats
  const losses = s.hands - s.wins - s.draws

  const cards: { label: string; value: string; note?: string }[] = [
    { label: '總遊玩時間', value: formatDuration(s.playSeconds), note: '只算對局中、有在操作的時間' },
    { label: '遊玩局數', value: `${s.hands} 局`, note: `開始 ${s.matchesStarted} 將、打完 ${s.matchesFinished} 將` },
    { label: '勝利局數', value: `${s.wins} 局` },
    { label: '勝率', value: percent(s.wins, s.hands), note: '胡牌局數 ÷ 遊玩局數' },
    { label: '自摸局數', value: `${s.tsumo} 局`, note: `佔胡牌的 ${percent(s.tsumo, s.wins)}` },
    { label: '放槍次數', value: `${s.dealIns} 次`, note: `放槍率 ${percent(s.dealIns, s.hands)}` },
    { label: '被自摸', value: `${s.tsumoAgainst} 次` },
    { label: '流局', value: `${s.draws} 局` },
    { label: '平均胡牌台數', value: s.wins > 0 ? `${(s.totalTai / s.wins).toFixed(1)} 台` : '—' },
    { label: '最快胡牌', value: s.fastestTurn !== null ? `第 ${s.fastestTurn} 輪` : '—' },
    { label: '目前籌碼', value: formatChips(wallet.balance), note: `起始 ${formatChips(STARTING_BALANCE)}，實際累計 ${formatMoney(netChips)}` },
    { label: '商店花費', value: formatChips(wallet.spent ?? 0), note: '買特效等裝飾花的籌碼（不算輸贏）' },
    { label: '自動補充次數', value: `${refills} 次`, note: `籌碼輸光時自動補充 ${formatChips(STARTING_BALANCE)}` },
    { label: '沒胡的局', value: `${Math.max(0, losses)} 局`, note: '別人胡牌（不含流局）' },
  ]

  return (
    <main className="setup profile">
      <header className="setup-header profile-header">
        <div className="header-tools">
          <DecorMenu />
        </div>
        <button type="button" className="profile-back" onClick={onBack}>
          ← 返回
        </button>
        <h1>個人中心</h1>
        <p>遊玩數據存在這台裝置的瀏覽器裡，關掉網頁再打開也還在；換裝置、換瀏覽器或清除網站資料就會重新開始。</p>
      </header>

      <section aria-labelledby="stats-title">
        <h2 id="stats-title">遊玩數據</h2>
        <div className="stat-grid">
          {cards.map((c) => (
            <div className="stat-card" key={c.label}>
              <span className="stat-label">{c.label}</span>
              <strong className="stat-value">{c.value}</strong>
              {c.note && <span className="stat-note">{c.note}</span>}
            </div>
          ))}
        </div>
      </section>

      <MistakeSection m={mistakes} />

      <section aria-labelledby="replays-title">
        <h2 id="replays-title">最近的對局</h2>
        <p className="section-note">保留最近 {REPLAY_LIMIT} 局的牌譜，可以逐手復盤、看每一手的分析。</p>
        {replays.length === 0 ? (
          <p className="section-note">還沒有存下的對局，打完一局就會出現在這裡。</p>
        ) : (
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
                  {r.resultText.split('。')[0]}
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
        )}
      </section>
      {open && <ReplayScreen record={open.record} title={open.roundLabel} onClose={() => setOpen(null)} />}

      <section aria-labelledby="chips-title">
        <h2 id="chips-title">籌碼變化</h2>
        <p className="section-note">
          每打完一局有賭注的對局記一筆。目前 {formatChips(wallet.balance)}，自動補充過 {refills} 次，在商店花了 {formatChips(wallet.spent ?? 0)}；扣掉補充、不算商店花費的實際累計{' '}
          {formatMoney(netChips)}。
        </p>
        <ChipChart history={wallet.history ?? []} />
      </section>

      <section aria-labelledby="best-title">
        <h2 id="best-title">最大的一手</h2>
        {s.best ? (
          <p className="stat-best">
            <strong>{s.best.tai} 台</strong>
            {s.best.items.length > 0 ? `：${s.best.items.join('、')}` : '（屁胡）'}
            <span className="stat-note">　{dateText(s.best.at)}</span>
          </p>
        ) : (
          <p className="section-note">還沒有胡過牌。</p>
        )}
      </section>

      <section aria-labelledby="stake-stats-title">
        <h2 id="stake-stats-title">各入場金額的戰績</h2>
        <StakeTable byStake={s.byStake} />
      </section>

      <section aria-labelledby="level-title">
        <h2 id="level-title">各難度戰績</h2>
        <p className="section-note">籌碼輸贏只算有賭注的對局（含中途離開扣的入場費）；免費入場的輸贏另外記成分數。</p>
        <table className="stat-table">
          <thead>
            <tr>
              <th>難度</th>
              <th>局數</th>
              <th>胡牌</th>
              <th>勝率</th>
              <th>放槍</th>
              <th>放槍率</th>
              <th>籌碼輸贏</th>
              <th>免費場分數</th>
            </tr>
          </thead>
          <tbody>
            {LEVELS.map((lv) => {
              const d = s.byLevel[lv]
              return (
                <tr key={lv}>
                  <td>{DIFFICULTIES.find((x) => x.id === lv)?.name ?? lv}</td>
                  <td>{d.hands}</td>
                  <td>{d.wins}</td>
                  <td>{percent(d.wins, d.hands)}</td>
                  <td>{d.dealIns}</td>
                  <td>{percent(d.dealIns, d.hands)}</td>
                  <td className={moneyClass(d.net ?? 0)}>{formatMoney(d.net ?? 0)}</td>
                  <td className={moneyClass(d.freeNet ?? 0)}>{formatMoney(d.freeNet ?? 0)} 分</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>

      <section aria-labelledby="time-title">
        <h2 id="time-title">紀錄期間</h2>
        <p className="section-note">
          第一次遊玩：{dateText(s.firstPlayedAt)}　·　最近一次：{dateText(s.lastPlayedAt)}
        </p>
        <p className="section-note">
          遊玩時間的計算：只在對局畫面計時；停在主畫面、一分鐘沒有任何動作、或切到別的分頁／視窗時都會暫停。
        </p>
      </section>

      <div className="setup-actions">
        <button
          type="button"
          className="wallet-reset"
          onClick={() => {
            if (window.confirm('確定要清除所有遊玩數據、錯誤統計和對局紀錄嗎？（錢包不受影響）')) {
              setStats(resetStats())
              setMistakes(resetMistakeStats())
              clearReplays()
              setReplays([])
            }
          }}
        >
          清除遊玩數據
        </button>
        <button type="button" className="primary" onClick={onBack}>
          返回主畫面
        </button>
      </div>
    </main>
  )
}

/** 各種入場金額玩了幾場：固定的選項照順序全部列出（沒玩過顯示 0），自行設定的每種金額各一列。 */
function StakeTable({ byStake }: { byStake: ReturnType<typeof loadStats>['byStake'] }) {
  const presetKeys = STAKES.filter((st) => st.id !== 'custom').map((st) => st.id as string)
  const rows = [
    ...presetKeys.map((k) => ({ key: k, label: STAKES.find((st) => st.id === k)!.name, d: byStake[k] })),
    ...Object.entries(byStake)
      .filter(([k]) => k.startsWith('custom:'))
      .sort(([, a], [, b]) => b.matches - a.matches)
      .map(([k, d]) => ({ key: k, label: d.label, d })),
  ]
  return (
    <table className="stat-table">
      <thead>
        <tr>
          <th>入場</th>
          <th>場數</th>
          <th>局數</th>
          <th>胡牌</th>
          <th>勝率</th>
          <th>輸贏</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ key, label, d }) => (
          <tr key={key}>
            <td>{label}</td>
            <td>{d?.matches ?? 0} 場</td>
            <td>{d?.hands ?? 0}</td>
            <td>{d?.wins ?? 0}</td>
            <td>{percent(d?.wins ?? 0, d?.hands ?? 0)}</td>
            <td className={d ? moneyClass(d.net) : undefined}>
              {d ? (key === 'free' ? `${formatMoney(d.net)} 分` : formatMoney(d.net)) : '—'}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** 最近幾局：回答「我最近 20 局最常犯的錯誤是什麼？」 */
const RECENT_HANDS = 20

const roleRate = (r: RoleStats) => percent(r.mistakes, r.decisions)

/** 錯誤統計：每打完一局自動復盤，累計你的失誤。 */
function MistakeSection({ m }: { m: MistakeStats }) {
  const recentTop = topCategories(m, RECENT_HANDS)
  const recentCount = Math.min(RECENT_HANDS, m.recent.length)
  const total = mistakesOf(m.bySeverity)
  const { dealer, other } = m.byRole
  const dealerRate = dealer.decisions > 0 ? dealer.mistakes / dealer.decisions : null
  const otherRate = other.decisions > 0 ? other.mistakes / other.decisions : null
  return (
    <section aria-labelledby="mistake-title">
      <h2 id="mistake-title">錯誤統計</h2>
      <p className="section-note">
        每打完一局，系統會用牌譜重播並逐手檢查你的打牌（只用你當時看得到的資訊）。小失誤：有效進張少 1～3 張；中失誤：少 4 張以上；大失誤：向聽數倒退、該胡沒胡，或有安全牌卻打危險牌。對手有威脅時改打安全牌算防守，不算失誤。
      </p>
      {m.hands === 0 ? (
        <p className="section-note">還沒有復盤過的對局，打完一局就會開始統計。</p>
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat-card">
              <span className="stat-label">失誤率</span>
              <strong className="stat-value">{percent(total, m.decisions)}</strong>
              <span className="stat-note">
                {m.hands} 局、{m.decisions} 手中有 {total} 手失誤
              </span>
            </div>
            <div className="stat-card">
              <span className="stat-label">大失誤</span>
              <strong className="stat-value">{m.bySeverity.major} 次</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">中失誤</span>
              <strong className="stat-value">{m.bySeverity.medium} 次</strong>
            </div>
            <div className="stat-card">
              <span className="stat-label">小失誤</span>
              <strong className="stat-value">{m.bySeverity.minor} 次</strong>
            </div>
          </div>

          <h3>失誤率走勢</h3>
          <RateTrend m={m} />

          <h3>最近 {recentCount} 局最常犯的錯誤</h3>
          {recentTop.length === 0 ? (
            <p className="section-note">最近 {recentCount} 局沒有失誤，繼續保持！</p>
          ) : (
            <ol className="mistake-top">
              {recentTop.slice(0, 3).map(({ category, count }) => (
                <li key={category}>
                  <strong>{CATEGORY_NAMES[category]}</strong>（{count} 次）
                  <span className="stat-note">　{CATEGORY_HINTS[category]}</span>
                </li>
              ))}
            </ol>
          )}

          <h3>各類型累計</h3>
          <CategoryBars m={m} />
          <details className="chart-table">
            <summary>看數據表</summary>
          <table className="stat-table">
            <thead>
              <tr>
                <th>錯誤類型</th>
                <th>累計</th>
                <th>最近一次</th>
              </tr>
            </thead>
            <tbody>
              {MISTAKE_CATEGORIES.map((c) => (
                <tr key={c}>
                  <td>{CATEGORY_NAMES[c]}</td>
                  <td>{m.byCategory[c].count} 次</td>
                  <td>{dateText(m.byCategory[c].lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </details>

          <h3>當莊和不當莊</h3>
          <table className="stat-table">
            <thead>
              <tr>
                <th></th>
                <th>局數</th>
                <th>檢查手數</th>
                <th>失誤</th>
                <th>失誤率</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>當莊</td>
                <td>{dealer.hands}</td>
                <td>{dealer.decisions}</td>
                <td>{dealer.mistakes}</td>
                <td>{roleRate(dealer)}</td>
              </tr>
              <tr>
                <td>不當莊</td>
                <td>{other.hands}</td>
                <td>{other.decisions}</td>
                <td>{other.mistakes}</td>
                <td>{roleRate(other)}</td>
              </tr>
            </tbody>
          </table>
          {dealerRate !== null && otherRate !== null && (
            <p className="section-note">
              {Math.abs(dealerRate - otherRate) < 0.02
                ? '當莊和不當莊的失誤率差不多。'
                : dealerRate > otherRate
                  ? '當莊時失誤率比較高，當莊可能比較緊張，打牌前多想一下。'
                  : '不當莊時失誤率比較高。'}
            </p>
          )}
        </>
      )}
    </section>
  )
}
