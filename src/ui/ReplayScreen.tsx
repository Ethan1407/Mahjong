/**
 * 復盤畫面：用牌譜逐手播放一局，標出你的失誤，並顯示每一手的分析。
 *
 * 操作：← → 上一步／下一步；「上一個／下一個失誤」直接跳到有問題的那一手；
 * 時間軸上每一格是你的一次打牌，顏色代表失誤等級，點一下就跳過去。
 */
import { useEffect, useMemo, useState } from 'react'
import { WIND_NAMES, tileName, type Tile as TileId } from '../engine'
import { replayRound, seatWindOf, type RoundRecord, type RoundState, type Seat } from '../game'
import type { DangerLevel } from '../ai'
import { buildFrames, type ReplayFrame } from '../analysis/replayFrames'
import { ClaimHint } from './ClaimHint'
import { sameClaim } from '../analysis/claimAnalysis'
import { CATEGORY_HINTS, CATEGORY_NAMES, SEVERITY_NAMES, WIN_SAME, type ReviewedDecision } from '../analysis/review'
import type { DiscardAnalysis } from '../analysis/discardAnalysis'
import type { WinOdds } from '../analysis/winOdds'
import { Tile, TileRow } from './Tile'
import { useRoundReview } from './useRoundReview'
import { ExplainBox } from './ExplainBox'
import { HUMAN, seatName } from './useGame'
import './table.css'
import './replay.css'

const RISK_TEXT: Record<DangerLevel, string> = {
  safe: '很低',
  low: '低',
  mid: '中',
  high: '高',
}
const SHANTEN_TEXT = (n: number) => (n <= 0 ? (n < 0 ? '胡牌' : '聽牌') : `${n} 向聽`)
/** 比較表預設列出幾種打法。 */
const COMPARE_ROWS = 6

export function ReplayScreen({ record, title, onClose }: { record: RoundRecord; title?: string; onClose: () => void }) {
  // 先用快速分級，背景算完胡牌機率模擬後換成完整分級（refined）
  const { review, refined, error } = useRoundReview(record)
  const data = useMemo(() => {
    if (!review) return { states: [], frames: [], error }
    try {
      const states = replayRound(record)
      return {
        states,
        frames: buildFrames(states, review, seatName),
        error: null,
      }
    } catch (e) {
      return { states: [], frames: [], error: (e as Error).message }
    }
  }, [record, review, error])
  const [index, setIndex] = useState(0)
  const [showHands, setShowHands] = useState(false)
  const { frames, states } = data

  const mistakeFrames = useMemo(
    () => frames.map((f, i) => (f.decision && f.decision.severity !== 'none' ? i : -1)).filter((i) => i >= 0),
    [frames],
  )
  const go = (i: number) => setIndex(Math.max(0, Math.min(frames.length - 1, i)))
  const prevMistake = [...mistakeFrames].reverse().find((i) => i < index)
  const nextMistake = mistakeFrames.find((i) => i > index)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(0, i - 1))
      else if (e.key === 'ArrowRight') setIndex((i) => Math.min(frames.length - 1, i + 1))
      else if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [frames.length, onClose])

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

  const frame = frames[index]
  const state = states[frame.stateIndex]
  const c = review.counts

  return (
    <div className="replay" role="dialog" aria-modal="true" aria-labelledby="replay-title">
      <div className="replay-inner">
        <header className="replay-head">
          <div>
            <h2 id="replay-title">復盤{title ? `：${title}` : ''}</h2>
            <p className="replay-summary">
              你打了 {review.decisions.length} 手：
              <span className="sev-chip major">大失誤 {c.major}</span>
              <span className="sev-chip medium">中失誤 {c.medium}</span>
              <span className="sev-chip minor">小失誤 {c.minor}</span>
              {!refined && <span className="replay-refining">胡牌機率模擬中，分級可能會微調…</span>}
            </p>
          </div>
          <button type="button" className="replay-close" onClick={onClose} aria-label="關閉復盤">
            ✕
          </button>
        </header>

        <Timeline frames={frames} index={index} onPick={go} />
        <p className="replay-legend">
          <span>每一格是你的一手（數字是第幾巡），點一下就跳過去：</span>
          {(['none', 'minor', 'medium', 'major'] as const).map((sev) => (
            <span key={sev} className={`sev-chip ${sev}`}>
              {SEVERITY_NAMES[sev]}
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
            {index + 1} / {frames.length}
          </span>
          <button type="button" onClick={() => go(index + 1)} disabled={index === frames.length - 1}>
            下一步 →
          </button>
          <button type="button" onClick={() => go(frames.length - 1)} disabled={index === frames.length - 1} aria-label="最後一步">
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
          {frame.step ? '這一步：' : '結果：'}
          {frame.text}
        </p>

        <div className="replay-body">
          <Board state={state} frame={frame} showHands={showHands} />
          {frame.decision ? (
            <DecisionPanel d={frame.decision} state={state} record={record} refined={refined} />
          ) : (
            <aside className="replay-panel muted">
              {frame.step ? '這一步不是你的決定。用「下一個失誤」或時間軸跳到你打牌的地方。' : '這一局結束了。'}
            </aside>
          )}
        </div>
      </div>
    </div>
  )
}

/** 時間軸：每一格是你的一次決定，顏色代表失誤等級。 */
function Timeline({ frames, index, onPick }: { frames: ReplayFrame[]; index: number; onPick: (i: number) => void }) {
  return (
    <ol className="replay-timeline" aria-label="你的每一手">
      {frames.map((f, i) =>
        f.decision ? (
          <li key={i}>
            <button
              type="button"
              className={`tl-dot ${f.decision.severity}${i === index ? ' current' : ''}`}
              onClick={() => onPick(i)}
              aria-label={`第 ${f.decision.turn} 巡：${f.text}，${SEVERITY_NAMES[f.decision.severity]}`}
              aria-current={i === index ? 'step' : undefined}
              title={`第 ${f.decision.turn} 巡：${SEVERITY_NAMES[f.decision.severity]}`}
            >
              {f.decision.turn}
            </button>
          </li>
        ) : null,
      )}
    </ol>
  )
}

/** 四家的局面：你在最下面，其他三家依「下家、對家、上家」排在上面。 */
function Board({ state, frame, showHands }: { state: RoundState; frame: ReplayFrame; showHands: boolean }) {
  const order = [1, 2, 3, 0].map((d) => (HUMAN + d) % 4)
  const step = frame.step
  const actor = step ? (step.type === 'action' ? step.action.seat : step.by) : null
  const analysis = frame.decision?.analysis ?? null
  const played = step?.type === 'action' && step.action.type === 'discard' && step.action.seat === HUMAN ? step.action.tile : null
  return (
    <div className="replay-board">
      <p className="replay-wall">
        {WIND_NAMES[state.config.roundWind]}風圈　·　牌牆剩 {state.wall.drawable} 張
      </p>
      {order.map((seat) => (
        <SeatRow
          key={seat}
          state={state}
          seat={seat}
          active={seat === actor}
          reveal={seat === HUMAN || showHands || state.phase === 'ended'}
          played={seat === HUMAN ? played : null}
          analysis={seat === HUMAN ? analysis : null}
          discarded={step?.type === 'action' && step.action.type === 'discard' && step.action.seat === seat ? step.action.tile : null}
        />
      ))}
    </div>
  )
}

function SeatRow({
  state,
  seat,
  active,
  reveal,
  played,
  analysis,
  discarded,
}: {
  state: RoundState
  seat: Seat
  active: boolean
  reveal: boolean
  played: TileId | null
  analysis: DiscardAnalysis | null
  discarded: TileId | null
}) {
  const p = state.players[seat]
  const isDealer = state.config.dealer === seat
  const pendingTile = state.pending && state.pending.from === seat ? state.pending.tile : null
  /** 手牌上的標籤：你打的、牌效最好的、綜合建議（同一張就合併）。 */
  const markOf = (t: TileId) => {
    const marks: string[] = []
    if (t === played) marks.push('你打')
    if (analysis && t === analysis.best.tile && t !== played) marks.push('最快')
    if (analysis && t === analysis.recommendation.tile && t !== played && t !== analysis.best.tile) marks.push('建議')
    return marks.join('·') || undefined
  }
  const seen = new Set<TileId>()
  return (
    <section className={`replay-seat${active ? ' active' : ''}`} aria-label={seatName(seat)}>
      <div className="replay-seat-head">
        <strong>{seatName(seat)}</strong>
        <span className="replay-wind">
          {WIND_NAMES[seatWindOf(state, seat)]}家{isDealer ? '・莊' : ''}
        </span>
        {p.flowers.length > 0 && (
          <span className="replay-flowers">
            <TileRow tiles={p.flowers} size="xs" />
          </span>
        )}
      </div>
      <div className={`replay-hand${analysis ? ' marked' : ''}`}>
        {reveal ? (
          p.hand.map((t, i) => {
            // 同一種牌有好幾張時，只在第一張上標
            const first = !seen.has(t)
            seen.add(t)
            const mark = first ? markOf(t) : undefined
            return <Tile key={i} tile={t} size="sm" selected={first && (t === played || t === discarded)} mark={mark} />
          })
        ) : (
          <span className="replay-hidden">{p.hand.length} 張</span>
        )}
        {p.melds.map((m, i) => (
          <span className="meld" key={i}>
            {m.tiles.map((t, k) => (
              <Tile key={k} tile={t} size="xs" />
            ))}
          </span>
        ))}
      </div>
      <div className="replay-river" aria-label={`${seatName(seat)}的牌河`}>
        {p.river.map((r, i) => (
          <Tile
            key={i}
            tile={r.tile}
            size="xs"
            dim={r.claimed}
            highlight={pendingTile !== null && i === p.river.length - 1}
            note={r.claimedBy ? `被${seatName(r.claimedBy.seat)}拿走` : undefined}
          />
        ))}
        {p.river.length === 0 && <span className="replay-hidden">還沒打牌</span>}
      </div>
    </section>
  )
}

/** 你這一手的檢查結果與分析。 */
function DecisionPanel({ d, state, record, refined }: { d: ReviewedDecision; state: RoundState; record: RoundRecord; refined: boolean }) {
  const [all, setAll] = useState(false)
  const a = d.analysis
  // 胡牌機率：復盤時已經用你當時的視角模擬好了（分級也是用這份結果）
  const odds = useMemo(() => (d.odds ? new Map<TileId, WinOdds>(d.odds.map((o) => [o.tile, o])) : null), [d.odds])
  const topRate = odds ? Math.max(...[...odds.values()].map((o) => o.winRate)) : null
  const playedOdds = d.action.type === 'discard' ? odds?.get(d.action.tile) : undefined
  const bestOdds = odds ? [...odds.values()].reduce((x, y) => (y.winRate > x.winRate ? y : x)) : undefined
  return (
    <aside className="replay-panel">
      <div className="replay-panel-head">
        <span className={`sev-chip ${d.severity}`}>{SEVERITY_NAMES[d.severity]}</span>
        <span>第 {d.turn} 巡</span>
      </div>

      {d.issues.length > 0 ? (
        <ul className="replay-issues">
          {d.issues.map((i, k) => (
            <li key={k}>{i.text}</li>
          ))}
        </ul>
      ) : d.defensive ? (
        <p>
          {d.kind === 'claim'
            ? '有人可能聽牌了，你還差很遠，所以不喊（不用多打一張牌），這是防守，不算失誤。'
            : '對手有威脅，你改打比較安全的牌，這是防守，不算失誤。'}
        </p>
      ) : (
        <p>{d.kind === 'claim' ? '這次要不要喊，判斷得不錯。' : '這一手打得不錯。'}</p>
      )}

      {d.categories.length > 0 && (
        <ul className="replay-cats">
          {d.categories.map((c) => (
            <li key={c}>
              <strong>{CATEGORY_NAMES[c]}</strong>：{CATEGORY_HINTS[c]}
            </li>
          ))}
        </ul>
      )}

      <ExplainBox key={d.stepIndex} record={record} decision={d} state={state} odds={odds} />

      {d.claim && (
        <ClaimHint
          analysis={d.claim}
          odds={d.claimOdds ?? null}
          chosen={d.claim.options.findIndex((o) => sameClaim(o.action, d.action))}
          noOdds={refined && !d.claimOdds}
        />
      )}

      {a && (
        <>
          <p className="replay-rec">
            綜合建議：
            {a.recommendation.tile !== null ? `打${tileName(a.recommendation.tile)}，` : ''}
            {a.recommendation.reason}
          </p>
          <p className="replay-odds">
            {!odds
              ? refined
                ? '這一手不用比較胡牌機率。'
                : '胡牌機率模擬中…'
              : playedOdds && bestOdds
                ? bestOdds.tile !== playedOdds.tile && bestOdds.winRate - playedOdds.winRate >= WIN_SAME
                  ? `模擬胡牌機率：你打的${tileName(playedOdds.tile)}約 ${Math.round(playedOdds.winRate * 100)}%，打${tileName(bestOdds.tile)}約 ${Math.round(bestOdds.winRate * 100)}%。`
                  : `模擬胡牌機率：你打的${tileName(playedOdds.tile)}約 ${Math.round(playedOdds.winRate * 100)}%，和最好的打法差不多。`
                : null}
            {odds && <span className="stat-note">　（用你當時看得到的資訊，把看不到的牌隨機模擬 {bestOdds?.trials ?? '…'} 次，含吃碰和別人先胡，適合拿來比較打法）</span>}
          </p>
          <table className="stat-table replay-compare">
            <thead>
              <tr>
                <th>打</th>
                <th>打完</th>
                <th>進張</th>
                <th>胡牌率</th>
                <th>放槍風險</th>
              </tr>
            </thead>
            <tbody>
              {(all ? a.reports : a.reports.slice(0, COMPARE_ROWS)).map((r) => {
                const isPlayed = d.action.type === 'discard' && d.action.tile === r.tile
                return (
                  <tr key={r.tile} className={isPlayed ? 'played' : undefined}>
                    <td>
                      <span className="replay-tile-cell">
                        <Tile tile={r.tile} size="xs" />
                        {isPlayed && <span className="replay-tag">你打</span>}
                        {r.tile === a.best.tile && <span className="replay-tag">最快</span>}
                        {r.tile === a.recommendation.tile && <span className="replay-tag">建議</span>}
                      </span>
                    </td>
                    <td>{SHANTEN_TEXT(r.shanten)}</td>
                    <td>{r.effectiveCount} 張</td>
                    <td className={odds && odds.get(r.tile)?.winRate === topRate ? 'odds-top' : undefined}>
                      {odds ? `${Math.round((odds.get(r.tile)?.winRate ?? 0) * 100)}%` : refined ? '—' : '…'}
                    </td>
                    <td>
                      <span className={`risk-text ${r.danger.level}`}>{RISK_TEXT[r.danger.level]}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          {a.reports.length > COMPARE_ROWS && (
            <button type="button" className="link-button" onClick={() => setAll((v) => !v)} aria-expanded={all}>
              {all ? '收起' : `列出全部 ${a.reports.length} 種打法`}
            </button>
          )}
        </>
      )}
    </aside>
  )
}
