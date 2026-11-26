/**
 * 復盤畫面的解說：先顯示系統（模板）解說，按下按鈕再請 AI 用白話解說。
 * AI 的解說由伺服器核對過牌名和數字，沒通過就會改回系統解說。
 */
import { useMemo, useState } from 'react'
import type { Tile } from '../engine'
import type { RoundRecord, RoundState } from '../game'
import type { ReviewedDecision } from '../analysis/review'
import type { WinOdds } from '../analysis/winOdds'
import { buildFacts } from '../explain/facts'
import { templateExplanation } from '../explain/template'
import type { ExplainResult } from '../explain/service'
import { HUMAN } from './useGame'

/** 同一手只問一次 AI（每次問都要花錢）。 */
const cache = new Map<string, ExplainResult>()

type State = { status: 'idle' } | { status: 'loading' } | { status: 'done'; result: ExplainResult } | { status: 'error'; message: string }

async function askServer(record: RoundRecord, stepIndex: number): Promise<ExplainResult> {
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

export function ExplainBox({
  record,
  decision,
  state,
  odds,
}: {
  record: RoundRecord
  decision: ReviewedDecision
  state: RoundState
  odds: Map<Tile, WinOdds> | null
}) {
  const key = `${record.config.seed}:${record.steps.length}:${decision.stepIndex}`
  const template = useMemo(() => templateExplanation(buildFacts(decision, state, HUMAN, odds)), [decision, state, odds])
  const [s, setS] = useState<State & { key?: string }>({ status: 'idle' })
  const cached = cache.get(key)
  const current: State = cached ? { status: 'done', result: cached } : s.key === key ? s : { status: 'idle' }

  const ask = () => {
    setS({ status: 'loading', key })
    askServer(record, decision.stepIndex)
      .then((result) => {
        cache.set(key, result)
        setS({ status: 'done', result, key })
      })
      .catch((e: Error) => setS({ status: 'error', message: e.message, key }))
  }

  return (
    <div className="explain">
      <h3 className="explain-title">解說</h3>
      {current.status === 'done' ? (
        <>
          <p className="explain-text">{current.result.text}</p>
          <p className="explain-source">
            {current.result.source === 'ai' ? 'AI 解說：牌名和數字已和計算結果核對過' : current.result.note}
          </p>
        </>
      ) : (
        <>
          <p className="explain-text">{template}</p>
          <p className="explain-source">系統解說（直接由計算結果產生）</p>
          <button type="button" className="explain-ask" onClick={ask} disabled={current.status === 'loading'}>
            {current.status === 'loading' ? 'AI 解說中…' : '請 AI 用白話解說'}
          </button>
          {current.status === 'error' && <p className="explain-error">{current.message}</p>}
        </>
      )}
    </div>
  )
}
