/**
 * 日本麻將的牌：136 張，沒有花牌；可以有赤寶牌（紅色的五）。
 *
 * 牌的編號（「實體牌」）：
 *   0–33 和台麻相同的牌種（0–8 萬、9–17 筒、18–26 條、27–30 東南西北、31–33 中發白）
 *   34、35、36 = 赤五萬、赤五筒、赤五條（牌種分別是 4、13、22）
 * 判斷和牌、向聽、役的時候只看牌種（kindOf）；赤寶牌只影響寶牌數和畫面。
 *
 * 簡寫和天鳳一樣用 0 表示赤五：「0m」= 赤五萬。
 *
 * 三人麻將：拿掉 2–8 萬（牌種 1–7），共 108 張；1 萬的下一張是 9 萬（寶牌用）。
 */
import { TILE_KINDS, tileName as kindName, type Tile } from '../engine'

export type { Tile }

export const RED_MAN = 34
export const RED_PIN = 35
export const RED_SOU = 36
export const RED_TILES = [RED_MAN, RED_PIN, RED_SOU] as const
/** 赤五對應的牌種。 */
const RED_KIND = [4, 13, 22]

export const isRed = (t: Tile) => t >= RED_MAN && t <= RED_SOU
/** 實體牌的牌種（赤五 → 普通的五）。 */
export const kindOf = (t: Tile): Tile => (isRed(t) ? RED_KIND[t - RED_MAN] : t)

export const tileName = (t: Tile) => (isRed(t) ? `赤${kindName(kindOf(t))}` : kindName(t))

/** 排序：依牌種，同一種的赤五排在普通五後面。 */
export const sortKey = (t: Tile) => kindOf(t) * 2 + (isRed(t) ? 1 : 0)
export const sortHand = (tiles: readonly Tile[]) => [...tiles].sort((a, b) => sortKey(a) - sortKey(b))

/** 轉成長度 34 的牌種計數陣列。 */
export function kindCounts(tiles: readonly Tile[]): number[] {
  const c = new Array(TILE_KINDS).fill(0)
  for (const t of tiles) c[kindOf(t)]++
  return c
}

/** 北（拔北用的牌種）。 */
export const NORTH = 30

export const isYaochu = (k: Tile) => k >= 27 || k % 9 === 0 || k % 9 === 8

/** 三麻拿掉的牌種：2–8 萬。 */
export const SANMA_REMOVED: readonly Tile[] = [1, 2, 3, 4, 5, 6, 7]

/** 這種人數用得到的牌種（長度 34，true = 牌山裡有）。四麻回傳 undefined（全部都有）。 */
export function availableKinds(players: number): boolean[] | undefined {
  if (players !== 3) return undefined
  const a = new Array(TILE_KINDS).fill(true)
  for (const k of SANMA_REMOVED) a[k] = false
  return a
}

/**
 * 寶牌指示牌 → 寶牌（牌種）：數牌 9 的下一張是 1；風牌 東→南→西→北→東；三元牌 中→發→白→中。
 * 這裡的三元牌順序依本專案的編號（31 中、32 發、33 白），寶牌順序是 白→發→中→白。
 * 三麻沒有 2–8 萬，所以 1 萬指示 9 萬、9 萬指示 1 萬。
 */
export function doraFromIndicator(indicator: Tile, players = 4): Tile {
  const k = kindOf(indicator)
  if (players === 3 && (k === 0 || k === 8)) return 8 - k
  if (k < 27) return Math.floor(k / 9) * 9 + ((k % 9) + 1) % 9
  if (k <= 30) return 27 + ((k - 27 + 1) % 4)
  // 白(33) → 發(32)、發(32) → 中(31)、中(31) → 白(33)
  return k === 33 ? 32 : k === 32 ? 31 : 33
}

/**
 * 一副牌（未洗）。akaDora：赤五的張數（0、2 = 筒條各一張、3 = 每種花色一張、4 = 筒子兩張）。
 * 赤五取代同一種的一張普通五。players = 3 時拿掉 2–8 萬（共 108 張）。
 */
export function riichiTileSet(akaDora: number, players = 4): Tile[] {
  const tiles: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) if (players !== 3 || !SANMA_REMOVED.includes(t)) tiles.push(t, t, t, t)
  const reds: Tile[] = akaDora >= 4 ? [RED_MAN, RED_PIN, RED_PIN, RED_SOU] : akaDora >= 3 ? [...RED_TILES] : akaDora >= 2 ? [RED_PIN, RED_SOU] : []
  for (const r of reds) if (tiles.includes(kindOf(r))) tiles.splice(tiles.indexOf(kindOf(r)), 1, r)
  return tiles
}

const SUIT_OFFSET: Record<string, number> = { m: 0, p: 9, s: 18, z: 27 }

/** 簡寫轉牌：「123m 0p 55z」；0 是赤五，z 是字牌 1–7（東南西北中發白）。 */
export function parseRiichi(text: string): Tile[] {
  const out: Tile[] = []
  const clean = text.replace(/\s+/g, '')
  const re = /(\d+)([mpsz])/g
  let m: RegExpExecArray | null
  let consumed = 0
  while ((m = re.exec(clean))) {
    consumed += m[0].length
    const suit = m[2]
    for (const ch of m[1]) {
      const n = Number(ch)
      if (n === 0) {
        if (suit === 'z') throw new Error('字牌沒有赤牌')
        out.push(RED_MAN + 'mps'.indexOf(suit))
        continue
      }
      if (n > (suit === 'z' ? 7 : 9)) throw new Error(`無效的牌：${ch}${suit}`)
      out.push(SUIT_OFFSET[suit] + n - 1)
    }
  }
  if (consumed !== clean.length) throw new Error(`無法解析：${text}`)
  return out
}
