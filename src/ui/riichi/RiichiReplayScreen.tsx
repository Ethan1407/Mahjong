/**
 * 日麻的復盤畫面：用牌譜逐步播放一局，標出你的失誤，顯示每一手的分析與解說。
 * 操作和台麻的復盤一樣：← → 上一步／下一步，「上一個／下一個失誤」，時間軸點一下就跳過去。
 */
import { useEffect, useMemo, useState } from 'react'
import {
  R_ISSUE_HINTS,
  R_ISSUE_NAMES,
  R_SEVERITY_NAMES,
  buildRiichiFacts,
  handTitle,
  kindOf,
  replayRiichiRound,
  riichiClaimLabel,
  playersOf,
  riichiTemplate,
  sortHand,
  tileName,
  type RAction,
  type RReviewedDecision,
  type RRoundRecord,
  type RRoundState,
} from '../../riichi'
import { RiichiClaimHint } from './RiichiClaimHint'
import { KitaView, MeldView, RTile, seatName } from './parts'
import { HUMAN } from './useRiichiGame'
import { useRiichiReview } from './useRiichiReview'
import { oddsCell } from './RiichiOddsText'
import '../table.css'
import '../replay.css'
import './riichi.css'

const WIND = ['東', '南', '西', '北']
const shantenText = (n: number) => (n < 0 ? '和牌' : n === 0 ? '聽牌' : `${n} 向聽`)

function describe(a: RAction, before: RRoundState): string {
  const n = before.players.length
  const who = seatName(a.seat, n)
  switch (a.type) {
    case 'discard':
      return `${who}${a.riichi ? '立直，' : ''}打出 ${tileName(a.tile)}`
    case 'tsumo':
      return `${who}自摸`
    case 'ron':
      return `${who}榮和`
    case 'pass':
      return `${who}不喊`
    case 'ankan':
      return `${who}暗槓 ${tileName(a.kind)}`
    case 'kakan':
      return `${who}加槓 ${tileName(a.kind)}`
    case 'kyuushu':
      return `${who}宣告九種九牌`
    case 'kita':
      return `${who}拔北`
    default:
      return `${who}${riichiClaimLabel(a, before.pending?.tile ?? 0)}`
  }
}

export function RiichiReplayScreen({ record, title, onClose }: { record: RRoundRecord; title?: string; onClose: () => void }) {
  const replayed = useMemo(() => {
    try {
      return { states: replayRiichiRound(record), error: null }
    } catch (e) {
      return { states: [] as RRoundState[], error: (e as Error).message }
    }
  }, [record])
  // 先用快速分級，背景算完和了率模擬後換成完整分級（refined）
  const reviewed = useRiichiReview(record)
  const { states } = replayed
  const review = reviewed.review
  const data = { error: replayed.error ?? reviewed.error }
  // 每一格是一步（steps[i]），最後多一格「結果」
  const total = record.steps.length + 1
  const [index, setIndex] = useState(() => review?.decisions.find((d) => d.severity !== 'none')?.stepIndex ?? 0)
  const [showHands, setShowHands] = useState(false)
  const byStep = useMemo(() => new Map((review?.decisions ?? []).map((d) => [d.stepIndex, d])), [review])
  const mistakes = (review?.decisions ?? []).filter((d) => d.severity !== 'none').map((d) => d.stepIndex)
  const go = (i: number) => setIndex(Math.max(0, Math.min(total - 1, i)))
  const prevMistake = [...mistakes].reverse().find((i) => i < index)
  const nextMistake = mistakes.find((i) => i > index)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(total - 1, i + 1))
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [total, onClose])

  if (data.error || !review) {
    return (
      <div className="replay" role="dialog" aria-modal="true" aria-label="復盤">
        <div className="replay-inner">
          <h2>無法復盤這一局</h2>
          <p className="section-note">{data.error}</p>
          <button type="button" className="primary" onClick={onClose}>
            關閉
          </button>
        </div>
      </div>
    )
  }

  const atEnd = index >= record.steps.length
  const state = states[index]
  const step = atEnd ? null : record.steps[index]
  const decision = byStep.get(index) ?? null
  const c = review.counts
  return (
    <div className="replay riichi-replay" role="dialog" aria-modal="true" aria-labelledby="riichi-replay-title">
      <div className="replay-inner">
        <header className="replay-head">
          <div>
            <h2 id="riichi-replay-title">{playersOf(record.config.rules) === 3 ? '三麻' : '日麻'}復盤{title ? `：${title}` : ''}</h2>
            <p className="replay-summary">
              你有 {review.decisions.length} 個決定：
              <span className="sev-chip major">大失誤 {c.major}</span>
              <span className="sev-chip medium">中失誤 {c.medium}</span>
              <span className="sev-chip minor">小失誤 {c.minor}</span>
              {!reviewed.refined && <span className="replay-refining">和了率模擬中，分級可能會微調…</span>}
            </p>
          </div>
          <button type="button" className="replay-close" onClick={onClose} aria-label="關閉復盤">
            ✕
          </button>
        </header>

        <ol className="replay-timeline" aria-label="你的每一個決定">
          {review.decisions.map((d) => (
            <li key={d.stepIndex}>
              <button
                type="button"
                className={`tl-dot ${d.severity}${d.stepIndex === index ? ' current' : ''}`}
                onClick={() => go(d.stepIndex)}
                aria-current={d.stepIndex === index ? 'step' : undefined}
                title={`${describe(d.action, states[d.stepIndex])}：${R_SEVERITY_NAMES[d.severity]}`}
                aria-label={`${describe(d.action, states[d.stepIndex])}，${R_SEVERITY_NAMES[d.severity]}`}
              >
                {states[d.stepIndex].players[HUMAN].discards + 1}
              </button>
            </li>
          ))}
        </ol>
        <p className="replay-legend">
          <span>每一格是你的一個決定（數字是第幾巡）：</span>
          {(['none', 'minor', 'medium', 'major'] as const).map((sev) => (
            <span key={sev} className={`sev-chip ${sev}`}>
              {R_SEVERITY_NAMES[sev]}
            </span>
          ))}
          <span className="replay-keys">鍵盤：← → 上一步／下一步，Esc 關閉</span>
        </p>

        <div className="replay-controls">
          <button type="button" onClick={() => go(0)} disabled={index === 0} aria-label="第一步">
            ⏮
          </button>
          <button type="button" onClick={() => go(index - 1)} disabled={index === 0}>
            ← 上一步
          </button>
          <span className="replay-pos">
            {index + 1} / {total}
          </span>
          <button type="button" onClick={() => go(index + 1)} disabled={index === total - 1}>
            下一步 →
          </button>
          <button type="button" onClick={() => go(total - 1)} disabled={index === total - 1} aria-label="最後一步">
            ⏭
          </button>
          <span className="replay-gap" />
          <button type="button" onClick={() => prevMistake !== undefined && go(prevMistake)} disabled={prevMistake === undefined}>
            上一個失誤
          </button>
          <button type="button" onClick={() => nextMistake !== undefined && go(nextMistake)} disabled={nextMistake === undefined}>
            下一個失誤
          </button>
          <label className="replay-toggle">
            <input type="checkbox" checked={showHands} onChange={(e) => setShowHands(e.target.checked)} />
            顯示對手的牌
          </label>
        </div>

        <p className="replay-step" aria-live="polite">
          {step ? `這一步：${describe(step, state)}` : `結果：${resultText(states[states.length - 1])}`}
        </p>

        <div className="replay-body">
          <Board state={state} step={step} decision={decision} showHands={showHands || atEnd} />
          {decision ? (
            <DecisionPanel d={decision} state={state} record={record} refined={reviewed.refined} />
          ) : (
            <aside className="replay-panel muted">{step ? '這一步不是你的決定（或你沒有別的選擇）。用「下一個失誤」或時間軸跳到你的決定。' : '這一局結束了。'}</aside>
          )}
        </div>
      </div>
    </div>
  )
}

export function resultText(s: RRoundState): string {
  const r = s.result
  const n = s.players.length
  if (!r) return '還沒結束'
  if (r.type === 'draw') return r.reason === 'exhaustive' ? '荒牌流局' : '途中流局'
  return r.wins
    .map(
      (w) =>
        `${seatName(w.winner, n)}${w.loser === null ? '自摸' : `榮和（${seatName(w.loser, n)}放銃）`} ${w.result.yakuman > 0 ? (w.result.limit ?? '役滿') : `${w.result.han} 翻 ${w.result.fu} 符`}` +
        (w.pao ?? []).map((x) => `（${x.yaku}由${seatName(x.seat, n)}包牌）`).join(''),
    )
    .join('；')
}

function Board({ state, step, decision, showHands }: { state: RRoundState; step: RAction | null; decision: RReviewedDecision | null; showHands: boolean }) {
  const n = state.players.length
  const order = [...Array(n).keys()].map((d) => (HUMAN + d + 1) % n)
  const advice = decision?.advice ?? null
  const played = step && step.type === 'discard' && step.seat === HUMAN ? step.tile : null
  const recTile = advice ? advice.options.find((o) => o.kind === advice.recommended)?.tile ?? null : null
  return (
    <div className="replay-board">
      <p className="replay-wall">
        {handTitle(state.config.roundWind, state.config.handIndex, state.config.honba)}　·　牌山剩 {state.live.length} 張　·　寶牌指示
        {state.indicators.slice(0, state.doraCount).map((t, i) => (
          <RTile key={i} t={t} size="xs" />
        ))}
      </p>
      {order.map((seat) => {
        const p = state.players[seat]
        const reveal = seat === HUMAN || showHands
        const seen = new Set<number>()
        return (
          <section key={seat} className={`replay-seat${step?.seat === seat ? ' active' : ''}`} aria-label={seatName(seat, n)}>
            <div className="replay-seat-head">
              <strong>{seatName(seat, n)}</strong>
              <span className="replay-wind">
                {WIND[(seat - state.config.dealer + n) % n]}家{seat === state.config.dealer ? '・莊' : ''}・{state.scores[seat]} 點
              </span>
              {p.riichi > 0 && <span className="riichi-stick">立直</span>}
            </div>
            <div className="replay-hand marked">
              {reveal ? (
                sortHand(p.hand).map((t, i) => {
                  const first = !seen.has(t)
                  seen.add(t)
                  const marks: string[] = []
                  if (first && seat === HUMAN && t === played) marks.push('你打')
                  if (first && seat === HUMAN && t === recTile && t !== played) marks.push('建議')
                  return <RTile key={i} t={t} size="sm" selected={first && t === played} mark={marks.join('·') || undefined} />
                })
              ) : (
                <span className="replay-hidden">{p.hand.length} 張</span>
              )}
              {p.melds.map((m, i) => (
                <MeldView key={i} m={m} owner={seat} size="xs" players={n} />
              ))}
              <KitaView tiles={p.kita} size="xs" />
            </div>
            <div className="replay-river" aria-label={`${seatName(seat, n)}的牌河`}>
              {p.river.map((r, i) => (
                <RTile key={i} t={r.tile} size="xs" dim={r.claimed} sideways={i === p.riichiIndex} />
              ))}
              {p.river.length === 0 && <span className="replay-hidden">還沒打牌</span>}
            </div>
          </section>
        )
      })}
    </div>
  )
}

function DecisionPanel({ d, state, record, refined }: { d: RReviewedDecision; state: RRoundState; record: RRoundRecord; refined: boolean }) {
  const odds = d.odds ? new Map(d.odds.map((o) => [o.kind, o])) : null
  const topRate = d.odds ? Math.max(...d.odds.map((o) => o.winRate)) : null
  const codes = [...new Set(d.issues.map((i) => i.code))]
  const a = d.advice
  const playedKind = d.action.type === 'discard' ? kindOf(d.action.tile) : null
  const chosen = d.claim ? d.claim.options.findIndex((o) => JSON.stringify(o.action) === JSON.stringify(d.action)) : -1
  return (
    <aside className="replay-panel">
      <div className="replay-panel-head">
        <span className={`sev-chip ${d.severity}`}>{R_SEVERITY_NAMES[d.severity]}</span>
        <span>第 {state.players[HUMAN].discards + 1} 巡</span>
      </div>
      {d.issues.length > 0 ? (
        <ul className="replay-issues">
          {d.issues.map((i, k) => (
            <li key={k}>{i.text}</li>
          ))}
        </ul>
      ) : d.defensive ? (
        <p>有人立直（或副露很多），你改打比較安全的牌，這是防守，不算失誤。</p>
      ) : (
        <p>{d.kind === 'claim' ? '這次要不要喊，判斷得不錯。' : '這一手打得不錯。'}</p>
      )}
      {codes.length > 0 && (
        <ul className="replay-cats">
          {codes.map((c) => (
            <li key={c}>
              <strong>{R_ISSUE_NAMES[c]}</strong>：{R_ISSUE_HINTS[c]}
            </li>
          ))}
        </ul>
      )}

      <RiichiExplainBox key={d.stepIndex} record={record} decision={d} state={state} />

      {d.claim && <RiichiClaimHint advice={d.claim} chosen={chosen >= 0 ? chosen : undefined} odds={d.claimOdds ?? (refined ? undefined : null)} />}

      {a && (
        <>
          <p className="replay-rec">
            {a.kita ? a.reason : <>建議：打{tileName(a.options.find((o) => o.kind === a.recommended)!.tile)}。{a.reason}</>}
          </p>
          <table className="stat-table replay-compare">
            <thead>
              <tr>
                <th>打</th>
                <th>打完</th>
                <th>進張</th>
                {a.threats.length > 0 && <th>危險度</th>}
                <th>聽牌</th>
                {(odds || !refined) && <th>和了率</th>}
              </tr>
            </thead>
            <tbody>
              {a.options.slice(0, 6).concat(a.options.slice(6).filter((o) => o.kind === playedKind)).map((o) => (
                <tr key={o.kind} className={o.kind === playedKind ? 'played' : undefined}>
                  <td>
                    <span className="replay-tile-cell">
                      <RTile t={o.tile} size="xs" />
                      {o.kind === playedKind && <span className="replay-tag">你打</span>}
                      {o.kind === a.options[0].kind && <span className="replay-tag">最快</span>}
                      {o.kind === a.recommended && <span className="replay-tag">建議</span>}
                    </span>
                  </td>
                  <td>{shantenText(o.shanten)}</td>
                  <td>{o.effectiveCount} 張</td>
                  {a.threats.length > 0 && <td>{o.danger === 0 ? '現物' : `${Math.round(o.danger * 100)}%`}</td>}
                  <td>
                    {o.waits.length > 0
                      ? o.waits.map((w) => `${tileName(w.kind)}${w.furiten ? '（振聽）' : w.damaYaku ? '' : '（沒役）'}`).join('、')
                      : '—'}
                  </td>
                  {(odds || !refined) && oddsCell(odds?.get(o.kind) ?? null, odds !== null, topRate)}
                </tr>
              ))}
            </tbody>
          </table>
          {odds && <p className="riichi-odds-note">和了率是把當時看不到的牌隨機模擬 {d.odds![0]?.trials} 次的估計（含別人先和）；括號是和了時平均拿幾點。</p>}
        </>
      )}
    </aside>
  )
}

// ─────────────────────────── 解說 ───────────────────────────

interface ExplainResult {
  text: string
  source: 'ai' | 'template'
  note?: string
}

/** 同一手只問一次 AI（每次問都要花錢）。 */
const cache = new Map<string, ExplainResult>()

async function askServer(record: RRoundRecord, stepIndex: number): Promise<ExplainResult> {
  const res = await fetch('/api/explain', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ record, stepIndex, seat: HUMAN }),
  })
  const type = res.headers.get('content-type') ?? ''
  if (!type.includes('application/json')) throw new Error('找不到 AI 解說服務（本機開發時要用 vercel dev，或部署到 Vercel 後再試）')
  const data = (await res.json()) as ExplainResult & { error?: string }
  if (!res.ok) throw new Error(data.error ?? `伺服器錯誤（${res.status}）`)
  return data
}

function RiichiExplainBox({ record, decision, state }: { record: RRoundRecord; decision: RReviewedDecision; state: RRoundState }) {
  const key = `${record.config.seed}:${record.config.handIndex}:${record.steps.length}:${decision.stepIndex}`
  const template = useMemo(() => riichiTemplate(buildRiichiFacts(decision, state, HUMAN)), [decision, state])
  const [s, setS] = useState<{ status: 'idle' | 'loading' | 'error'; message?: string }>({ status: 'idle' })
  const [result, setResult] = useState<ExplainResult | null>(() => cache.get(key) ?? null)
  const ask = () => {
    setS({ status: 'loading' })
    askServer(record, decision.stepIndex)
      .then((r) => {
        cache.set(key, r)
        setResult(r)
        setS({ status: 'idle' })
      })
      .catch((e: Error) => setS({ status: 'error', message: e.message }))
  }
  return (
    <div className="explain">
      <h3 className="explain-title">解說</h3>
      {result ? (
        <>
          <p className="explain-text">{result.text}</p>
          <p className="explain-source">{result.source === 'ai' ? 'AI 解說：牌名和數字已和計算結果核對過' : result.note}</p>
        </>
      ) : (
        <>
          <p className="explain-text">{template}</p>
          <p className="explain-source">系統解說（直接由計算結果產生）</p>
          <button type="button" className="explain-ask" onClick={ask} disabled={s.status === 'loading'}>
            {s.status === 'loading' ? 'AI 解說中…' : '請 AI 用白話解說'}
          </button>
          {s.status === 'error' && <p className="explain-error">{s.message}</p>}
        </>
      )}
    </div>
  )
}
