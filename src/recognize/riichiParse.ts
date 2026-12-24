/**
 * 日麻（四麻、三麻）的截圖辨識：AI 回傳的 JSON 格式與檢查。
 *
 * 和台麻一樣，AI 只負責「看」，該打哪張由日麻的規則引擎計算。
 * 日麻和台麻不同的地方：沒有花牌、有赤寶牌（紅色的五，代號 0m 0p 0s）、副露可能是暗槓、
 * 畫面上看得到寶牌指示牌和自風場風（影響役和點數），三麻還有拔出來的北。
 */
import { kindOf, parseRiichi, sortHand, SANMA_REMOVED, type RMeld, type Tile } from '../riichi'

/** 牌的代號：1m–9m 萬、1p–9p 筒、1s–9s 條、0m 0p 0s 赤五、1z–7z 東南西北中發白。 */
export const RIICHI_TILE_CODES: readonly string[] = [
  ...['m', 'p', 's'].flatMap((s) => [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${n}${s}`)),
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => `${n}z`),
  '0m',
  '0p',
  '0s',
]

/** 實體牌 → 代號（赤五是 0m 0p 0s）。 */
export const riichiCodeOf = (t: Tile): string => RIICHI_TILE_CODES[t]

const WINDS = ['東', '南', '西', '北'] as const

export const RIICHI_RECOGNIZE_SCHEMA = {
  type: 'object',
  properties: {
    found: { type: 'boolean', description: '畫面上是否看得到玩家自己的手牌' },
    hand: { type: 'array', items: { type: 'string', enum: RIICHI_TILE_CODES }, description: '玩家自己的暗手（未亮出的牌），含剛摸進的那張' },
    melds: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tiles: { type: 'array', items: { type: 'string', enum: RIICHI_TILE_CODES } },
          concealed: { type: 'boolean', description: '暗槓（兩端或中間的牌蓋著）' },
        },
        required: ['tiles', 'concealed'],
        additionalProperties: false,
      },
      description: '玩家自己亮出的吃、碰、槓（含暗槓），每組一個物件',
    },
    kita: { type: 'array', items: { type: 'string', enum: RIICHI_TILE_CODES }, description: '三人麻將：玩家自己拔出來放在旁邊的北' },
    doraIndicators: { type: 'array', items: { type: 'string', enum: RIICHI_TILE_CODES }, description: '翻開的寶牌指示牌（畫面角落，通常 1 到 5 張）' },
    seatWind: { type: 'string', enum: [...WINDS, '不明'], description: '玩家自己的自風（座位旁的東南西北標示）' },
    roundWind: { type: 'string', enum: [...WINDS, '不明'], description: '場風（例如「東一局」的東）' },
    uncertain: { type: 'array', items: { type: 'string' }, description: '看不清楚、可能認錯的地方（中文短句）' },
  },
  required: ['found', 'hand', 'melds', 'kita', 'doraIndicators', 'seatWind', 'roundWind', 'uncertain'],
  additionalProperties: false,
} as const

export interface RecognizedRiichiHand {
  hand: Tile[]
  melds: RMeld[]
  kita: Tile[]
  doraIndicators: Tile[]
  /** 0 東 … 3 北；看不出來是 null。 */
  seatWind: number | null
  roundWind: number | null
  warnings: string[]
}

export class RiichiRecognizeError extends Error {}

const toTile = (code: unknown): Tile | null => {
  if (typeof code !== 'string') return null
  const i = RIICHI_TILE_CODES.indexOf(code.trim())
  return i >= 0 ? i : null
}

const windOf = (v: unknown): number | null => {
  const i = WINDS.indexOf(v as (typeof WINDS)[number])
  return i >= 0 ? i : null
}

/** 三張或四張牌 → 副露的種類（吃、碰、明槓、暗槓）；不成組回傳 null。 */
export function meldFromTiles(tiles: Tile[], concealed = false): RMeld | null {
  const ks = tiles.map(kindOf).sort((a, b) => a - b)
  const same = ks.every((k) => k === ks[0])
  if (tiles.length === 4 && same) return { type: concealed ? 'ankan' : 'minkan', tiles: sortHand(tiles) }
  if (tiles.length !== 3 || concealed) return null
  if (same) return { type: 'pon', tiles: sortHand(tiles) }
  const run = ks[0] < 27 && ks[1] === ks[0] + 1 && ks[2] === ks[0] + 2 && Math.floor(ks[0] / 9) === Math.floor(ks[2] / 9)
  return run ? { type: 'chi', tiles: sortHand(tiles) } : null
}

/** 檢查 AI 回傳的 JSON，整理成牌；不合理的地方放進 warnings，完全不能用就丟錯誤。 */
export function validateRiichiRecognized(raw: unknown, players: 3 | 4 = 4): RecognizedRiichiHand {
  if (!raw || typeof raw !== 'object') throw new RiichiRecognizeError('辨識結果格式不正確')
  const r = raw as Record<string, unknown>
  if (r.found === false) throw new RiichiRecognizeError('圖片裡找不到你的手牌，請換一張清楚一點的截圖，或直接手動輸入')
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

  const hand = sortHand(list(r.hand, '手牌'))
  const melds: RMeld[] = []
  if (Array.isArray(r.melds)) {
    for (const m of r.melds) {
      const o = (m ?? {}) as { tiles?: unknown; concealed?: unknown }
      const tiles = list(o.tiles, '副露')
      const meld = meldFromTiles(tiles, o.concealed === true)
      if (meld) melds.push(meld)
      else if (tiles.length > 0) warnings.push(`有一組副露（${tiles.map(riichiCodeOf).join(' ')}）不成組，已略過`)
    }
  }
  const kita = list(r.kita, '北寶')
  const doraIndicators = list(r.doraIndicators, '寶牌指示牌').slice(0, 5)
  if (kita.some((t) => t !== 30)) warnings.push('拔北區有北以外的牌，已略過')
  const seatWind = windOf(r.seatWind)
  const roundWind = windOf(r.roundWind)
  if (seatWind === null) warnings.push('看不出你的自風，先當作西家（可以在下面修改）')
  if (roundWind === null) warnings.push('看不出場風，先當作東場（可以在下面修改）')
  const north = kita.filter((t) => t === 30)
  const problems = checkRiichiHand(hand, melds, players, doraIndicators, north)
  return { hand, melds, kita: north, doraIndicators, seatWind, roundWind, warnings: [...warnings, ...problems] }
}

/** 手牌合不合理：每種牌最多 4 張、赤五每種最多一張（筒子可以兩張）、張數符合日麻、三麻沒有 2–8 萬。 */
export function checkRiichiHand(hand: Tile[], melds: RMeld[], players: 3 | 4 = 4, doraIndicators: Tile[] = [], kita: Tile[] = []): string[] {
  const problems: string[] = []
  const all = [...hand, ...melds.flatMap((m) => m.tiles), ...doraIndicators, ...kita]
  const counts = new Map<Tile, number>()
  for (const t of all) counts.set(kindOf(t), (counts.get(kindOf(t)) ?? 0) + 1)
  for (const [k, n] of counts) if (n > 4) problems.push(`${riichiCodeOf(k)} 有 ${n} 張（含寶牌指示牌，最多 4 張）`)
  for (const red of [34, 35, 36]) {
    const n = all.filter((t) => t === red).length
    if (n > (red === 35 ? 2 : 1)) problems.push(`赤五（${riichiCodeOf(red)}）有 ${n} 張，太多了`)
  }
  if (players === 3 && all.some((t) => SANMA_REMOVED.includes(kindOf(t)))) problems.push('三人麻將沒有二到八萬，請檢查有沒有認錯')
  const size = hand.length + melds.length * 3
  if (size !== 13 && size !== 14) problems.push(`手牌加副露共 ${size} 張；日本麻將應該是 13 張（輪到你打牌時 14 張）`)
  return problems
}

/** 牌轉成簡寫（「123m 0p 11z」，0 是赤五），給輸入框用。 */
export function formatRiichiTiles(tiles: readonly Tile[]): string {
  const groups: Record<string, string[]> = {}
  for (const t of sortHand(tiles)) {
    const code = riichiCodeOf(t)
    ;(groups[code[1]] ??= []).push(code[0])
  }
  return ['m', 'p', 's', 'z']
    .filter((s) => groups[s])
    .map((s) => groups[s].join('') + s)
    .join(' ')
}

/** 副露轉成簡寫，暗槓前面加「暗」：「555z，暗1111m」。 */
export const formatRiichiMelds = (melds: readonly RMeld[]) => melds.map((m) => `${m.type === 'ankan' ? '暗' : ''}${formatRiichiTiles(m.tiles)}`).join('，')

/** 解析輸入框的簡寫；格式錯誤回傳 null。 */
export function tryParseRiichi(text: string): Tile[] | null {
  if (text.trim() === '') return []
  try {
    return parseRiichi(text)
  } catch {
    return null
  }
}

/** 解析副露輸入框（逗號分開，暗槓前面加「暗」）；有一組看不懂就回傳 null。 */
export function tryParseRiichiMelds(text: string): RMeld[] | null {
  const groups = text
    .split(/[,，、;；]/)
    .map((g) => g.trim())
    .filter(Boolean)
  const out: RMeld[] = []
  for (const g of groups) {
    const concealed = /^暗/.test(g)
    const tiles = tryParseRiichi(g.replace(/^暗/, ''))
    const meld = tiles && meldFromTiles(tiles, concealed)
    if (!meld) return null
    out.push(meld)
  }
  return out
}

/** 給模型的系統提示詞。players：3 = 三人麻將。 */
export const riichiRecognizeSystem = (players: 3 | 4) => `你是麻將牌的辨識器。使用者會上傳線上日本麻將（${players === 3 ? '三人麻將' : '立直麻將'}，例如雀魂、天鳳）的截圖。
只回報畫面上「玩家自己」（通常在畫面最下方、牌面朝向自己、最大張的那一排）的牌和局面資訊：
- hand：還沒亮出來的手牌，含剛摸進來、放在旁邊的那張。
- melds：自己已經吃、碰、槓亮出來的牌組（通常在手牌右邊），每組 3 或 4 張；暗槓（有牌蓋著）concealed 填 true，蓋著的牌也照那一種牌填。
- kita：${players === 3 ? '自己拔出來放在旁邊的北（沒有就空陣列）' : '四人麻將沒有拔北，回傳空陣列'}。
- doraIndicators：畫面角落翻開的寶牌指示牌（不是寶牌本身）。
- seatWind：自己座位的風（東南西北）；roundWind：場風（例如「東一局」是東、「南二局」是南）。看不出來就填「不明」。
不要回報對手的牌、牌河（打出去的牌）或牌牆。

牌的代號：1m–9m 是萬（一萬到九萬）；1p–9p 是筒（圓形圖案）；1s–9s 是條（竹子圖案，一條常畫成鳥）；
1z 東、2z 南、3z 西、4z 北、5z 紅中、6z 青發、7z 白板（空白或框）；紅色的五（赤寶牌）用 0m、0p、0s。${players === 3 ? '\n三人麻將沒有二到八萬；看到萬子只會是一萬或九萬。' : ''}
仔細數每一張，不要猜測或補齊張數：看不清楚的牌依你最可能的判斷填寫，並在 uncertain 用中文說明是哪一張、為什麼不確定。
畫面上看不到玩家自己的手牌時，found 回傳 false，其他陣列回傳空陣列、風填「不明」。`
