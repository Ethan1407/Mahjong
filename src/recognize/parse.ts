/**
 * 截圖辨識手牌：AI 回傳的 JSON 格式與檢查。
 *
 * 原則和 AI 解說一樣：AI 只負責「看」，不負責判斷打哪張。
 * 辨識結果一律經過這裡檢查（牌名合法、每種牌不超過 4 張、張數合理），
 * 再交給規則引擎分析；使用者也可以在畫面上直接修正辨識錯的牌。
 */
import { FLOWER_FIRST, parseTiles, sortTiles, type Tile } from '../engine'

/** 牌的代號：1m–9m 萬、1p–9p 筒、1s–9s 條、1z–7z 東南西北中發白、1f–8f 春夏秋冬梅蘭竹菊。 */
export const TILE_CODES: readonly string[] = [
  ...['m', 'p', 's'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}${s}`)),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => `${n}z`),
  ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => `${n}f`),
]

export const codeOf = (t: Tile): string => TILE_CODES[t]

/** 給模型用的 JSON schema（structured outputs）。 */
export const RECOGNIZE_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean', description: '畫面上是否看得到玩家自己的手牌' },
    hand: { type: 'array', items: { type: 'string', enum: TILE_CODES }, description: '玩家自己的暗手（未亮出的牌），含剛摸進的那張' },
    melds: {
      type: 'array',
      items: { type: 'array', items: { type: 'string', enum: TILE_CODES } },
      description: '玩家自己亮出的吃、碰、槓，每組一個陣列',
    },
    flowers: { type: 'array', items: { type: 'string', enum: TILE_CODES }, description: '玩家自己的花牌' },
    uncertain: { type: 'array', items: { type: 'string' }, description: '看不清楚、可能認錯的地方（中文短句）' },
  },
  required: ['found', 'hand', 'melds', 'flowers', 'uncertain'],
  additionalProperties: false,
} as const

export interface RecognizedHand {
  hand: Tile[]
  melds: Tile[][]
  flowers: Tile[]
  /** 需要使用者確認的地方（AI 自己說不確定的、檢查發現的問題）。 */
  warnings: string[]
}

export class RecognizeError extends Error {}

const toTile = (code: unknown): Tile | null => {
  if (typeof code !== 'string') return null
  const i = TILE_CODES.indexOf(code.trim())
  return i >= 0 ? i : null
}

/** 檢查 AI 回傳的 JSON，整理成牌；不合理的地方放進 warnings，完全不能用就丟錯誤。 */
export function validateRecognized(raw: unknown): RecognizedHand {
  if (!raw || typeof raw !== 'object') throw new RecognizeError('辨識結果格式不正確')
  const r = raw as Record<string, unknown>
  if (r.found === false) throw new RecognizeError('圖片裡找不到你的手牌，請換一張清楚一點的截圖，或直接手動輸入')
  const warnings: string[] = Array.isArray(r.uncertain) ? r.uncertain.filter((x): x is string => typeof x === 'string').slice(0, 5) : []

  const list = (v: unknown, where: string): Tile[] => {
    if (!Array.isArray(v)) return []
    const out: Tile[] = []
    for (const c of v) {
      const t = toTile(c)
      if (t === null) warnings.push(`${where}有看不懂的牌「${String(c)}」，已略過`)
      else out.push(t)
    }
    return out
  }

  const all = list(r.hand, '手牌')
  const flowers = [...all.filter((t) => t >= FLOWER_FIRST), ...list(r.flowers, '花牌')]
  const hand = sortTiles(all.filter((t) => t < FLOWER_FIRST))
  if (all.length !== hand.length) warnings.push('手牌裡的花牌已移到花牌區')
  const melds: Tile[][] = []
  if (Array.isArray(r.melds)) {
    for (const m of r.melds) {
      const tiles = list(m, '副露').filter((t) => t < FLOWER_FIRST)
      if (tiles.length >= 3 && tiles.length <= 4) melds.push(sortTiles(tiles))
      else if (tiles.length > 0) warnings.push(`有一組副露是 ${tiles.length} 張，已略過`)
    }
  }
  const problems = checkHand(hand, melds, flowers)
  return { hand, melds, flowers: [...new Set(flowers)], warnings: [...warnings, ...problems] }
}

/** 手牌合不合理：每種牌最多 4 張、張數符合十六張麻將。回傳問題清單。 */
export function checkHand(hand: Tile[], melds: Tile[][], flowers: Tile[] = []): string[] {
  const problems: string[] = []
  const counts = new Map<Tile, number>()
  for (const t of [...hand, ...melds.flat()]) counts.set(t, (counts.get(t) ?? 0) + 1)
  for (const [t, n] of counts) if (n > 4) problems.push(`${codeOf(t)} 有 ${n} 張（最多 4 張）`)
  if (new Set(flowers).size !== flowers.length) problems.push('同一張花出現兩次')
  const size = hand.length + melds.length * 3
  if (size !== 16 && size !== 17) problems.push(`手牌加副露共 ${size} 張；台灣麻將應該是 16 張（輪到你打牌時 17 張）`)
  return problems
}

/** 牌轉成簡寫（「123m 45p 1z」），給輸入框用。 */
export function formatTiles(tiles: readonly Tile[]): string {
  const groups: Record<string, number[]> = {}
  for (const t of sortTiles(tiles)) {
    const code = codeOf(t)
    ;(groups[code[1]] ??= []).push(Number(code[0]))
  }
  return ['m', 'p', 's', 'z', 'f']
    .filter((s) => groups[s])
    .map((s) => groups[s].join('') + s)
    .join(' ')
}

/** 解析輸入框的簡寫；格式錯誤回傳 null。 */
export function tryParseTiles(text: string): Tile[] | null {
  if (text.trim() === '') return []
  try {
    return parseTiles(text)
  } catch {
    return null
  }
}

/** 給模型的系統提示詞。 */
export const RECOGNIZE_SYSTEM = `你是麻將牌的辨識器。使用者會上傳線上麻將遊戲（台灣十六張麻將）的截圖。
只回報畫面上「玩家自己」（通常在畫面最下方、牌面朝向自己、最大張的那一排）的牌：
- hand：還沒亮出來的手牌，含剛摸進來、放在旁邊的那張。
- melds：自己已經吃、碰、槓亮出來的牌組（通常在手牌旁邊或前方，每組 3 或 4 張）。
- flowers：自己的花牌（春夏秋冬梅蘭竹菊）。
不要回報對手的牌、牌河（打出去的牌）或牌牆。

牌的代號：1m–9m 是萬（一萬到九萬）；1p–9p 是筒（圓形圖案）；1s–9s 是條（竹子圖案，一條常畫成鳥）；
1z 東、2z 南、3z 西、4z 北、5z 紅中、6z 青發、7z 白板（空白或藍框）；1f–8f 是春、夏、秋、冬、梅、蘭、竹、菊。
仔細數每一張，不要猜測或補齊張數：看不清楚的牌依你最可能的判斷填寫，並在 uncertain 用中文說明是哪一張、為什麼不確定。
畫面上看不到玩家自己的手牌時，found 回傳 false，其他欄位回傳空陣列。`
