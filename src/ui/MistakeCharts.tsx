/**
 * 個人中心的錯誤統計圖表：
 *   - CategoryBars：各類型失誤的次數（橫向長條，單一系列，數字標在長條末端）
 *   - RateTrend：最近每一局的失誤率走勢（取 TREND_WINDOW 局移動平均，單一折線）
 * 兩張圖都有滑鼠移上去的說明，也都有數據表（長條圖的數據表就是下面的「各類型累計」表）。
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { CATEGORY_HINTS, CATEGORY_NAMES, MISTAKE_CATEGORIES } from '../analysis/review'
import { mistakesOf, type HandReviewEntry, type MistakeStats } from '../mistakeStats'

/** 走勢圖的移動平均取幾局。 */
export const TREND_WINDOW = 5
const HEIGHT = 220
const PAD = { top: 16, right: 16, bottom: 28, left: 48 }

const dateText = (t: number) => new Date(t).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
const pctText = (x: number) => `${Math.round(x * 100)}%`

/** 各類型失誤次數的長條圖。 */
export function CategoryBars({ m }: { m: MistakeStats }) {
  const [hover, setHover] = useState<number | null>(null)
  const rows = MISTAKE_CATEGORIES.map((c) => ({ c, count: m.byCategory[c].count, lastAt: m.byCategory[c].lastAt })).sort((a, b) => b.count - a.count)
  const max = Math.max(1, ...rows.map((r) => r.count))
  return (
    <div className="mistake-bars" role="img" aria-label={`各類型失誤次數：${rows.map((r) => `${CATEGORY_NAMES[r.c]} ${r.count} 次`).join('、')}`}>
      {rows.map((r, i) => (
        <div
          key={r.c}
          className="mb-row"
          onPointerEnter={() => setHover(i)}
          onPointerLeave={() => setHover(null)}
          onFocus={() => setHover(i)}
          onBlur={() => setHover(null)}
          tabIndex={0}
        >
          <span className="mb-label">{CATEGORY_NAMES[r.c]}</span>
          <span className="mb-track">
            {r.count > 0 && <span className="mb-bar" style={{ width: `${(r.count / max) * 100}%` }} />}
            <span className="mb-value">{r.count}</span>
          </span>
          {hover === i && (
            <span className="chart-tooltip mb-tip" role="tooltip">
              <strong>
                {CATEGORY_NAMES[r.c]}：{r.count} 次
              </strong>
              <span>{CATEGORY_HINTS[r.c]}</span>
              <span>最近一次：{r.lastAt ? dateText(r.lastAt) : '—'}</span>
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

interface TrendPoint {
  e: HandReviewEntry
  /** 這一局的失誤率。 */
  rate: number
  /** 到這一局為止、最近 TREND_WINDOW 局的失誤率（失誤手數 ÷ 檢查手數）。 */
  avg: number
}

/** 由舊到新排好，算出每一局的失誤率和移動平均。 */
export function trendPoints(recent: HandReviewEntry[], window = TREND_WINDOW): TrendPoint[] {
  const list = [...recent].reverse().filter((e) => e.decisions > 0)
  return list.map((e, i) => {
    const span = list.slice(Math.max(0, i - window + 1), i + 1)
    const mistakes = span.reduce((n, x) => n + mistakesOf(x.bySeverity), 0)
    const decisions = span.reduce((n, x) => n + x.decisions, 0)
    return { e, rate: mistakesOf(e.bySeverity) / e.decisions, avg: mistakes / decisions }
  })
}

/** 最近每一局的失誤率走勢。 */
export function RateTrend({ m }: { m: MistakeStats }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(640)
  const [hover, setHover] = useState<number | null>(null)
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, e.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pts = useMemo(() => trendPoints(m.recent), [m.recent])
  const n = pts.length
  // 外層的 div 一直都在（量寬度用），資料不夠時只顯示說明
  if (n < 3)
    return (
      <div ref={boxRef}>
        <p className="section-note">打滿 3 局之後，這裡會畫出你的失誤率走勢。</p>
      </div>
    )

  const plotW = width - PAD.left - PAD.right
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const yMax = Math.min(1, Math.max(0.5, Math.ceil(Math.max(...pts.map((p) => p.avg)) * 4) / 4))
  const ticks = [0, yMax / 2, yMax]
  const x = (i: number) => PAD.left + (i / (n - 1)) * plotW
  const y = (v: number) => PAD.top + (1 - v / yMax) * plotH
  const path = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.avg).toFixed(1)}`).join(' ')
  const area = `${path} L${x(n - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`
  const first = pts[Math.min(n - 1, TREND_WINDOW - 1)].avg
  const last = pts[n - 1].avg
  const onMove = (e: React.PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - rect.left) / rect.width) * (n - 1)))))
  }
  const hp = hover !== null ? pts[hover] : null

  return (
    <div className="chip-chart" ref={boxRef}>
      <p className="trend-summary">
        最近 {TREND_WINDOW} 局的失誤率 <strong>{pctText(last)}</strong>
        {n > TREND_WINDOW && Math.abs(last - first) >= 0.02 && (
          <>（剛開始記錄時是 {pctText(first)}，{last < first ? '進步了' : '變高了'}）</>
        )}
      </p>
      <svg width={width} height={HEIGHT} role="img" aria-label={`最近 ${n} 局的失誤率走勢，目前最近 ${TREND_WINDOW} 局平均 ${pctText(last)}`}>
        {ticks.map((v) => (
          <g key={v}>
            <line className="chart-grid" x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} />
            <text className="chart-axis" x={PAD.left - 8} y={y(v)} textAnchor="end" dominantBaseline="middle">
              {pctText(v)}
            </text>
          </g>
        ))}
        {[0, n - 1].map((i) => (
          <text key={i} className="chart-axis" x={x(i)} y={HEIGHT - 8} textAnchor={i === 0 ? 'start' : 'end'}>
            {i === 0 ? `${n} 局前` : '最近一局'}
          </text>
        ))}
        <path className="trend-area" d={area} />
        <path className="chart-line" d={path} />
        <circle className="chart-last" cx={x(n - 1)} cy={y(last)} r={4} />
        {hp && hover !== null && (
          <g pointerEvents="none">
            <line className="chart-cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} />
            <circle className="chart-hover" cx={x(hover)} cy={y(hp.avg)} r={5} />
          </g>
        )}
        <rect
          className="chart-hit"
          x={PAD.left}
          y={PAD.top}
          width={Math.max(1, plotW)}
          height={plotH}
          onPointerMove={onMove}
          onPointerDown={onMove}
          onPointerLeave={() => setHover(null)}
        />
      </svg>
      {hp && hover !== null && (
        <div className="chart-tooltip" style={{ left: Math.min(Math.max(x(hover), 100), width - 100), top: Math.max(0, y(hp.avg) - 30) }}>
          <strong>最近 {TREND_WINDOW} 局平均 {pctText(hp.avg)}</strong>
          <span>
            這一局 {hp.e.decisions} 手中有 {mistakesOf(hp.e.bySeverity)} 手失誤（{pctText(hp.rate)}）
          </span>
          <span>
            {dateText(hp.e.at)}
            {hp.e.dealer ? '・你當莊' : ''}
          </span>
        </div>
      )}
      <details className="chart-table">
        <summary>看數據表（最近 20 局）</summary>
        <table className="stat-table">
          <thead>
            <tr>
              <th>時間</th>
              <th>檢查手數</th>
              <th>失誤</th>
              <th>這一局</th>
              <th>近 {TREND_WINDOW} 局平均</th>
            </tr>
          </thead>
          <tbody>
            {pts
              .slice(-20)
              .reverse()
              .map((p) => (
                <tr key={`${p.e.match}:${p.e.hand}`}>
                  <td>{dateText(p.e.at)}</td>
                  <td>{p.e.decisions}</td>
                  <td>{mistakesOf(p.e.bySeverity)}</td>
                  <td>{pctText(p.rate)}</td>
                  <td>{pctText(p.avg)}</td>
                </tr>
              ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
