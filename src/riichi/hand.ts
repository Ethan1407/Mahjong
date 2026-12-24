/**
 * 日麻的手牌分析：和牌判定、向聽數、聽牌、有效進張、打牌選擇。
 *
 * 一般型（4 面子 + 1 雀頭）沿用 engine/hand.ts（totalSets = 4）；另外加上兩種特殊型：
 *   七對子：門前 7 種不同的對子（同一種 4 張不算兩對）
 *   國士無雙：13 種么九牌各一張，其中一種兩張
 * 所有函式都用牌種計數陣列（長度 34，見 kindCounts）。
 * avail（見 tiles.ts 的 availableKinds）：三麻沒有 2–8 萬，算聽牌、進張時要跳過；四麻不用給。
 */
import { TILE_KINDS, isStandardWin, shanten as standardShanten, type Tile } from '../engine'

/** 日麻胡牌需要 4 組面子。 */
export const RIICHI_SETS = 4

export const YAOCHU: readonly Tile[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33]

const sum = (c: readonly number[]) => c.reduce((a, b) => a + b, 0)

export function isChiitoitsu(c: readonly number[]): boolean {
  if (sum(c) !== 14) return false
  let pairs = 0
  for (const n of c) {
    if (n === 2) pairs++
    else if (n !== 0) return false
  }
  return pairs === 7
}

export function isKokushi(c: readonly number[]): boolean {
  if (sum(c) !== 14) return false
  let pair = false
  for (const t of YAOCHU) {
    if (c[t] === 0) return false
    if (c[t] === 2) pair = true
  }
  return pair && YAOCHU.reduce((a, t) => a + c[t], 0) === 14
}

/** 暗手（3n+2 張）是不是和牌的形狀（不管有沒有役）。 */
export function isAgariShape(c: readonly number[], meldCount: number): boolean {
  if (sum(c) !== (RIICHI_SETS - meldCount) * 3 + 2) return false
  if (isStandardWin(c)) return true
  return meldCount === 0 && (isChiitoitsu(c) || isKokushi(c))
}

/** 七對子的向聽數：6 − 對子數 + 不足 7 種時的補正。 */
export function chiitoiShanten(c: readonly number[]): number {
  let pairs = 0
  let kinds = 0
  for (const n of c) {
    if (n > 0) kinds++
    if (n >= 2) pairs++
  }
  return 6 - pairs + Math.max(0, 7 - kinds)
}

/** 國士無雙的向聽數：13 − 么九牌種類數 − 有沒有么九的對子。 */
export function kokushiShanten(c: readonly number[]): number {
  let kinds = 0
  let pair = 0
  for (const t of YAOCHU) {
    if (c[t] > 0) kinds++
    if (c[t] >= 2) pair = 1
  }
  return 13 - kinds - pair
}

/** 向聽數（一般型、七對子、國士取最小；有副露時只看一般型）。-1 = 已和牌。 */
export function riichiShanten(c: readonly number[], meldCount: number): number {
  const s = standardShanten(c, meldCount, RIICHI_SETS)
  if (meldCount > 0) return s
  return Math.min(s, chiitoiShanten(c), kokushiShanten(c))
}

/** 暗手 3n+1 張時，摸到（或別人打出）哪些牌種就和牌的形狀。手上已經有 4 張的不算。 */
export function riichiWaits(c: readonly number[], meldCount: number, avail?: readonly boolean[]): Tile[] {
  const x = [...c]
  const out: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (x[t] >= 4 || (avail && !avail[t])) continue
    x[t]++
    if (isAgariShape(x, meldCount)) out.push(t)
    x[t]--
  }
  return out
}

/** 暗手 3n+1 張時，哪些牌種能讓向聽數下降。 */
export function riichiEffective(c: readonly number[], meldCount: number, avail?: readonly boolean[]): Tile[] {
  const now = riichiShanten(c, meldCount)
  const x = [...c]
  const out: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (x[t] >= 4 || (avail && !avail[t])) continue
    x[t]++
    if (riichiShanten(x, meldCount) < now) out.push(t)
    x[t]--
  }
  return out
}

export interface RiichiDiscardOption {
  /** 打哪一種牌（牌種）。 */
  kind: Tile
  shanten: number
  effective: Tile[]
  /** 有效進張剩幾張（扣掉看得到的牌）。 */
  effectiveCount: number
}

/** 暗手 3n+2 張時每種打法的效率，依「向聽數低 → 進張多」排序。visible：看得到的每種牌張數。 */
export function riichiDiscards(c: readonly number[], meldCount: number, visible?: readonly number[], avail?: readonly boolean[]): RiichiDiscardOption[] {
  const seen = visible ?? c
  const x = [...c]
  const out: RiichiDiscardOption[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (x[t] === 0) continue
    x[t]--
    const shanten = riichiShanten(x, meldCount)
    const effective = riichiEffective(x, meldCount, avail)
    out.push({ kind: t, shanten, effective, effectiveCount: effective.reduce((a, e) => a + Math.max(0, 4 - seen[e]), 0) })
    x[t]++
  }
  return out.sort((a, b) => a.shanten - b.shanten || b.effectiveCount - a.effectiveCount || a.kind - b.kind)
}
