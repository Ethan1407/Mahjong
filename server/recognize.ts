/**
 * Vercel 函式：POST /api/recognize
 * 收 { image: base64（不含 data: 前綴）, mediaType, variant? }，回傳辨識結果或 { error }。
 *   variant 省略或 'taiwan16'：台麻，回傳 { hand, melds, flowers, warnings }
 *   variant 'riichi'／'sanma'：日麻、三麻，回傳 { hand, melds, kita, doraIndicators, seatWind, roundWind, warnings }
 *
 * 用 Claude 的圖片辨識讀出截圖裡你自己的手牌；結果一律經過 validateRecognized（日麻：validateRiichiRecognized）檢查。
 * 打包成 api/recognize.js（npm run build:api）。需要 ANTHROPIC_API_KEY。
 */
import Anthropic from '@anthropic-ai/sdk'
import { RECOGNIZE_SCHEMA, RECOGNIZE_SYSTEM, RecognizeError, validateRecognized } from '../src/recognize/parse'
import { RIICHI_RECOGNIZE_SCHEMA, RiichiRecognizeError, riichiRecognizeSystem, validateRiichiRecognized } from '../src/recognize/riichiParse'
import { EXPLAIN_MODEL } from './claude'

const VARIANTS = ['taiwan16', 'riichi', 'sanma'] as const
type Variant = (typeof VARIANTS)[number]

/** 每種玩法用的 schema、提示詞和檢查。 */
function variantSetup(variant: Variant) {
  if (variant === 'taiwan16') {
    return { schema: RECOGNIZE_SCHEMA, system: RECOGNIZE_SYSTEM, ask: '請辨識這張截圖裡我自己的手牌、副露和花牌。', validate: (raw: unknown) => validateRecognized(raw) }
  }
  const players = variant === 'sanma' ? 3 : 4
  return {
    schema: RIICHI_RECOGNIZE_SCHEMA,
    system: riichiRecognizeSystem(players),
    ask: `請辨識這張截圖裡我自己的手牌、副露${players === 3 ? '、拔北' : ''}、寶牌指示牌和自風場風。`,
    validate: (raw: unknown) => validateRiichiRecognized(raw, players),
  }
}

/** base64 最多幾個字元（約 5 MB 的圖片，API 的單張圖片上限）。 */
const MAX_IMAGE_CHARS = 7_000_000
const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const
type MediaType = (typeof MEDIA_TYPES)[number]

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8' } })

export async function POST(request: Request): Promise<Response> {
  if (!process.env.ANTHROPIC_API_KEY) return json({ error: '伺服器沒有設定 AI 金鑰，請改用手動輸入' }, 503)
  const text = await request.text()
  if (text.length > MAX_IMAGE_CHARS + 1000) return json({ error: '圖片太大（上限約 5 MB），請裁切或壓縮後再試' }, 413)
  let body: { image?: unknown; mediaType?: unknown; variant?: unknown }
  try {
    body = JSON.parse(text)
  } catch {
    return json({ error: '不是 JSON' }, 400)
  }
  const { image, mediaType } = body
  if (typeof image !== 'string' || !/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: '圖片格式不正確' }, 400)
  if (!MEDIA_TYPES.includes(mediaType as MediaType)) return json({ error: '只支援 PNG、JPEG、WebP、GIF' }, 400)
  const variant = body.variant ?? 'taiwan16'
  if (!VARIANTS.includes(variant as Variant)) return json({ error: '不支援這種玩法' }, 400)
  const setup = variantSetup(variant as Variant)

  const client = new Anthropic({ timeout: 90_000, maxRetries: 1 })
  try {
    const response = await client.beta.messages.create({
      model: EXPLAIN_MODEL,
      max_tokens: 16000,
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: setup.schema } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: setup.system,
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType as MediaType, data: image } },
            { type: 'text', text: setup.ask },
          ],
        },
      ],
    })
    if (response.stop_reason === 'refusal') return json({ error: 'AI 無法辨識這張圖片，請改用手動輸入' }, 422)
    if (response.stop_reason === 'max_tokens') return json({ error: '辨識結果不完整，請再試一次' }, 502)
    const out = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('')
    return json(setup.validate(JSON.parse(out)))
  } catch (e) {
    if (e instanceof RecognizeError || e instanceof RiichiRecognizeError) return json({ error: e.message }, 422)
    if (e instanceof SyntaxError) return json({ error: '辨識結果格式不正確，請再試一次' }, 502)
    if (e instanceof Anthropic.RateLimitError) return json({ error: '使用的人太多，請稍後再試' }, 429)
    if (e instanceof Anthropic.APIError) {
      console.error(e.status, e.message)
      return json({ error: e.status === 400 ? '這張圖片無法處理，請換一張' : 'AI 服務暫時無法使用' }, 502)
    }
    console.error(e)
    return json({ error: '伺服器錯誤' }, 500)
  }
}
