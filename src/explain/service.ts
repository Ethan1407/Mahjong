/**
 * AI 解說的流程（伺服器端用）：
 *   1. 檢查前端送來的「牌譜 + 第幾步」（不收任何分析結果或文字，避免被拿來亂問）
 *   2. 自己重播牌譜、重算分析和胡牌機率，整理成事實
 *   3. 請 LLM 把事實改寫成白話
 *   4. 檢查解說裡的牌名和數字都在事實裡；沒通過、LLM 拒答或連不上，就改用模板解說
 *
 * ask 是呼叫 LLM 的函式（測試時可以換成假的）；回傳 null 代表 LLM 拒答。
 */
import { decodeRecord, type RoundRecord } from '../game'
import { checkExplanation, type CheckResult } from './check'
import { factsFromRecord, type ExplainFacts } from './facts'
import { EXPLAIN_SYSTEM_PROMPT, explainUserMessage } from './prompt'
import { templateExplanation } from './template'
import { decodeRiichiRecord } from '../riichi/record'
import { RIICHI_SYSTEM_PROMPT, checkRiichiExplanation, riichiFactsFromRecord, riichiTemplate, riichiUserMessage, type RiichiFacts } from '../riichi/explain'

/** 牌譜最多幾步（正常一局大約 100～200 步）。 */
export const MAX_STEPS = 1000

export type AskLlm = ((system: string, user: string) => Promise<string | null>) | null

export interface ExplainRequest {
  record: RoundRecord
  stepIndex: number
  seat: number
}

export interface ExplainResult {
  text: string
  /** ai：LLM 寫的、而且通過檢查；template：模板解說。 */
  source: 'ai' | 'template'
  /** 為什麼用模板（source 為 template 時）。 */
  note?: string
  /** LLM 解說的檢查結果（有呼叫 LLM 時才有）。 */
  check?: CheckResult
}

/** 前端送來的資料不正確。 */
export class ExplainInputError extends Error {}

export function parseExplainRequest(body: unknown): ExplainRequest {
  if (!body || typeof body !== 'object') throw new ExplainInputError('格式不正確')
  const { record, stepIndex, seat = 0 } = body as Record<string, unknown>
  let rec: RoundRecord
  try {
    rec = decodeRecord(JSON.stringify(record))
  } catch (e) {
    throw new ExplainInputError(`牌譜不正確：${(e as Error).message}`)
  }
  if (rec.steps.length > MAX_STEPS) throw new ExplainInputError('牌譜太長')
  if (!Number.isInteger(stepIndex) || (stepIndex as number) < 0 || (stepIndex as number) >= rec.steps.length) {
    throw new ExplainInputError('步驟編號不正確')
  }
  if (!Number.isInteger(seat) || (seat as number) < 0 || (seat as number) > 3) throw new ExplainInputError('座位不正確')
  return { record: rec, stepIndex: stepIndex as number, seat: seat as number }
}

/** 伺服器的入口：依牌譜的 variant 分給台麻或日麻。 */
export async function explainAnyStep(body: unknown, ask: AskLlm): Promise<ExplainResult & { facts: ExplainFacts | RiichiFacts }> {
  if (body && typeof body === 'object' && (body as { record?: { variant?: unknown } }).record?.variant === 'riichi') return explainRiichiStep(body, ask)
  return explainStep(body, ask)
}

export async function explainStep(body: unknown, ask: AskLlm): Promise<ExplainResult & { facts: ExplainFacts }> {
  const req = parseExplainRequest(body)
  let facts: ExplainFacts
  try {
    facts = factsFromRecord(req.record, req.stepIndex, req.seat)
  } catch (e) {
    throw new ExplainInputError((e as Error).message)
  }
  const fallback = (note: string, check?: CheckResult) => ({ text: templateExplanation(facts), source: 'template' as const, note, check, facts })

  if (!ask) return fallback('伺服器沒有設定 AI，以下是系統的解說')
  let text: string | null
  try {
    text = await ask(EXPLAIN_SYSTEM_PROMPT, explainUserMessage(facts))
  } catch (e) {
    console.error('AI 解說失敗', e)
    return fallback('AI 暫時無法使用，以下是系統的解說')
  }
  if (!text || !text.trim()) return fallback('AI 沒有回答，以下是系統的解說')
  const check = checkExplanation(text, facts)
  if (!check.ok) return fallback('AI 的解說提到了計算結果裡沒有的牌或數字，為了避免講錯，改用系統的解說', check)
  return { text: text.trim(), source: 'ai', check, facts }
}

/** 日麻：一樣是「牌譜 + 第幾步」，伺服器自己重播、復盤後整理事實。 */
export async function explainRiichiStep(body: object, ask: AskLlm): Promise<ExplainResult & { facts: RiichiFacts }> {
  const { record, stepIndex, seat = 0 } = body as Record<string, unknown>
  let facts: RiichiFacts
  try {
    const rec = decodeRiichiRecord(record)
    if (rec.steps.length > MAX_STEPS) throw new Error('牌譜太長')
    if (!Number.isInteger(stepIndex) || (stepIndex as number) < 0 || (stepIndex as number) >= rec.steps.length) throw new Error('步驟編號不正確')
    if (!Number.isInteger(seat) || (seat as number) < 0 || (seat as number) > 3) throw new Error('座位不正確')
    facts = riichiFactsFromRecord(rec, stepIndex as number, seat as number)
  } catch (e) {
    throw new ExplainInputError((e as Error).message)
  }
  const fallback = (note: string, check?: CheckResult) => ({ text: riichiTemplate(facts), source: 'template' as const, note, check, facts })
  if (!ask) return fallback('伺服器沒有設定 AI，以下是系統的解說')
  let text: string | null
  try {
    text = await ask(RIICHI_SYSTEM_PROMPT, riichiUserMessage(facts))
  } catch (e) {
    console.error('AI 解說失敗', e)
    return fallback('AI 暫時無法使用，以下是系統的解說')
  }
  if (!text || !text.trim()) return fallback('AI 沒有回答，以下是系統的解說')
  const check = checkRiichiExplanation(text, facts)
  if (!check.ok) return fallback('AI 的解說提到了計算結果裡沒有的牌或數字，為了避免講錯，改用系統的解說', check)
  return { text: text.trim(), source: 'ai', check, facts }
}
