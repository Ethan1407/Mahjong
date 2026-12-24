/**
 * Vercel 函式：POST /api/explain
 * 收 { record, stepIndex, seat? }，回傳 { text, source, note?, check? }。
 *
 * 這個檔案會用 esbuild 打包成 api/explain.js（npm run build:api），所有依賴都包進去，
 * Vercel 不用再處理 TypeScript 或 import 路徑。
 * 需要在 Vercel 的環境變數設定 ANTHROPIC_API_KEY；沒設定就只回傳模板解說。
 */
import { ExplainInputError, explainAnyStep } from '../src/explain/service'
import { makeAsk } from './claude'

/** 請求最大幾個位元組（一局的牌譜大約 5～10 KB）。 */
const MAX_BODY = 64_000

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

export async function POST(request: Request): Promise<Response> {
  const text = await request.text()
  if (text.length > MAX_BODY) return json({ error: '請求太大' }, 413)
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    return json({ error: '不是 JSON' }, 400)
  }
  try {
    const { facts: _facts, ...result } = await explainAnyStep(body, makeAsk())
    return json(result)
  } catch (e) {
    if (e instanceof ExplainInputError) return json({ error: e.message }, 400)
    console.error(e)
    return json({ error: '伺服器錯誤' }, 500)
  }
}
