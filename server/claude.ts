/**
 * 呼叫 Claude 把事實改寫成白話（AI 解說用）。
 * 用 ANTHROPIC_API_KEY 環境變數；沒設定就回傳 null（只用模板解說）。
 */
import Anthropic from '@anthropic-ai/sdk'
import type { AskLlm } from '../src/explain/service'

export const EXPLAIN_MODEL = 'claude-opus-5-5'

export function makeAsk(): AskLlm {
  if (!process.env.ANTHROPIC_API_KEY) return null
  const client = new Anthropic({ timeout: 60_000, maxRetries: 1 })
  return async (system, user) => {
    const response = await client.beta.messages.create({
      model: EXPLAIN_MODEL,
      max_tokens: 16000,
      // 解說很短，不需要深入思考
      output_config: { effort: 'low' },
      // 被安全分類器擋下時，由 API 自動改用其他模型重試
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system,
      messages: [{ role: 'user', content: user }],
    })
    if (response.stop_reason === 'refusal') return null
    return response.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
  }
}
