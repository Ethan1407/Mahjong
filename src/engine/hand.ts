/**
 * 手牌分析：胡牌判定、拆牌、向聽數、聽牌、有效進張。
 *
 * 所有函式都以「暗手計數陣列」（長度 34）為輸入，`meldCount` 為已經吃碰槓出去的組數。
 * `totalSets` 為胡牌需要的面子總數：台灣十六張為 5（預設），日麻、三麻等十三張玩法為 4。
 * 暗手需要 `setsNeeded = totalSets - meldCount` 組面子。
 *   - 等待摸牌時暗手有 3n+1 張
 *   - 摸牌後／胡牌時暗手有 3n+2 張
 */
import { TILE_KINDS, type Tile } from './tiles'

export const TOTAL_SETS = 5

export const setsNeeded = (meldCount: number, totalSets = TOTAL_SETS) => totalSets - meldCount

const sum = (c: readonly number[]) => c.reduce((a, b) => a + b, 0)

/** 數牌才能組順子：同一花色且點數 ≤ 7。 */
const canStartChow = (t: number) => t < 27 && t % 9 <= 6

// ─────────────────────────── 胡牌判定 ───────────────────────────

// 做法：萬／筒／條／字四組各自判斷（有快取），再合併。
// 一手牌胡了 ⇔ 剛好一組是「1 對 + 面子」、其他組都是「全部面子」。
// 速度和直接對整手牌遞迴差不多（遞迴很早就會停，見 npm run bench），保留這個寫法是因為它和
// 對照用的直接遞迴版本（__tests__/reference.ts）是兩種不同的演算法，用大量隨機手牌互相對答案才有意義。

/** 位元：這組牌能全部拆成面子（SETS）、能拆成 1 對 + 面子（PAIR）。 */
const SETS = 1
const PAIR = 2
const suitWinCache = new Map<number, number>()

function canFormSetsGroup(c: number[], i: number): boolean {
  while (i < c.length && c[i] === 0) i++
  if (i === c.length) return true
  if (c[i] >= 3) {
    c[i] -= 3
    const ok = canFormSetsGroup(c, i)
    c[i] += 3
    if (ok) return true
  }
  if (i + 2 < c.length && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i]--, c[i + 1]--, c[i + 2]--
    const ok = canFormSetsGroup(c, i)
    c[i]++, c[i + 1]++, c[i + 2]++
    if (ok) return true
  }
  return false
}

/** 數牌一組（9 種）的胡牌型態。 */
function suitWinMask(c: number[]): number {
  let key = 0
  for (const n of c) key = key * 5 + n
  const hit = suitWinCache.get(key)
  if (hit !== undefined) return hit
  let mask = 0
  const total = sum(c)
  if (total % 3 === 0 && canFormSetsGroup(c, 0)) mask |= SETS
  if (total % 3 === 2) {
    for (let t = 0; t < c.length && !(mask & PAIR); t++) {
      if (c[t] < 2) continue
      c[t] -= 2
      if (canFormSetsGroup(c, 0)) mask |= PAIR
      c[t] += 2
    }
  }
  suitWinCache.set(key, mask)
  return mask
}

/** 字牌一組：不能組順子，每種只能是 0、3（刻子）或 2（對子，最多一種）。 */
function honorWinMask(c: number[]): number {
  let pairs = 0
  for (const n of c) {
    if (n === 1 || n === 4) return 0
    if (n === 2) pairs++
  }
  return pairs === 0 ? SETS : pairs === 1 ? PAIR : 0
}

/** 一般型：n 組面子 + 1 對。 */
export function isStandardWin(counts: readonly number[]): boolean {
  if (sum(counts) % 3 !== 2) return false
  let pairGroups = 0
  for (let g = 0; g < 4; g++) {
    const start = g * 9
    const group = counts.slice(start, start + (g === 3 ? 7 : 9))
    const r = sum(group) % 3
    if (r === 1) return false
    const mask = g === 3 ? honorWinMask(group) : suitWinMask(group)
    if (r === 0 && !(mask & SETS)) return false
    if (r === 2) {
      if (!(mask & PAIR)) return false
      pairGroups++
    }
  }
  return pairGroups === 1
}

/** 嚦咕嚦咕：門清 17 張 = 7 對 + 1 刻（四張相同算 2 對）。 */
export function isLiguLigu(counts: readonly number[]): boolean {
  if (sum(counts) !== 17) return false
  let pairs = 0
  let triplets = 0
  for (const n of counts) {
    if (n === 0) continue
    if (n === 1) return false
    if (n === 2) pairs++
    else if (n === 3) triplets++
    else if (n === 4) pairs += 2
  }
  return pairs === 7 && triplets === 1
}

export interface WinOptions {
  /** 是否承認嚦咕嚦咕，預設 true。 */
  allowLiguLigu?: boolean
  /** 胡牌需要的面子總數，預設 5（台灣十六張）。 */
  totalSets?: number
}

export function isWinningHand(counts: readonly number[], meldCount: number, opts: WinOptions = {}): boolean {
  if (sum(counts) !== setsNeeded(meldCount, opts.totalSets) * 3 + 2) return false
  if (isStandardWin(counts)) return true
  return (opts.allowLiguLigu ?? true) && meldCount === 0 && isLiguLigu(counts)
}

// ─────────────────────────── 拆牌 ───────────────────────────

export interface ConcealedSet {
  kind: 'chow' | 'pung'
  /** 刻子的牌，或順子最小的那張。 */
  tile: Tile
}

export interface Decomposition {
  pair: Tile
  sets: ConcealedSet[]
}

/** 列出一般型胡牌的所有拆法（計台時取最高分的拆法）。 */
export function decompose(counts: readonly number[]): Decomposition[] {
  const results: Decomposition[] = []
  const seen = new Set<string>()
  const c = [...counts]
  const sets: ConcealedSet[] = []

  const rec = (pair: Tile, i: number) => {
    while (i < TILE_KINDS && c[i] === 0) i++
    if (i === TILE_KINDS) {
      const d = { pair, sets: [...sets] }
      const key = `${pair}|${d.sets.map((s) => s.kind[0] + s.tile).join(',')}`
      if (!seen.has(key)) {
        seen.add(key)
        results.push(d)
      }
      return
    }
    if (c[i] >= 3) {
      c[i] -= 3
      sets.push({ kind: 'pung', tile: i })
      rec(pair, i)
      sets.pop()
      c[i] += 3
    }
    if (canStartChow(i) && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--, c[i + 1]--, c[i + 2]--
      sets.push({ kind: 'chow', tile: i })
      rec(pair, i)
      sets.pop()
      c[i]++, c[i + 1]++, c[i + 2]++
    }
  }

  if (sum(c) % 3 !== 2) return results
  for (let t = 0; t < TILE_KINDS; t++) {
    if (c[t] < 2) continue
    c[t] -= 2
    rec(t, 0)
    c[t] += 2
  }
  return results
}

// ─────────────────────────── 向聽數 ───────────────────────────
//
// 向聽數 = 還差幾張有效牌才能聽牌。-1 = 已胡，0 = 聽牌。
// 公式：2N − 2m − t − h，其中 N=需要的面子數、m=完整面子、t=搭子（兩張的半成品）、h=是否有雀頭；
// 且 m + t ≤ N（多出的搭子沒有用）。
//
// 做法：萬／筒／條／字四組各自拆（有快取），再合併。
// 每一組的結果是一張小表：「有沒有雀頭 h、幾組面子 m」→ 最多幾個搭子 t。
// h、m 固定時搭子越多越好，所以只記最多的就不會漏掉最佳解；表的大小固定，合併時不用配置物件。

/** m、t 的上限：N 最多 5，超過的部分不影響結果。 */
const CAP = 6
const TABLE = 2 * (CAP + 1)
type Table = Int8Array
const idx = (h: number, m: number) => h * (CAP + 1) + m

function emptyTable(): Table {
  return new Int8Array(TABLE).fill(-1)
}

const suitCache = new Map<number, Table>()
const honorCache = new Map<number, Table>()

function solveGroup(arr: number[], allowSeq: boolean, cache: Map<number, Table>): Table {
  let key = 0
  for (const n of arr) key = key * 5 + n
  const hit = cache.get(key)
  if (hit) return hit

  let i = 0
  while (i < arr.length && arr[i] === 0) i++
  const out = emptyTable()
  if (i === arr.length) {
    out[idx(0, 0)] = 0
    cache.set(key, out)
    return out
  }

  const tryOption = (take: [number, number][], dm: number, dt: number, dh: number) => {
    for (const [k, n] of take) arr[k] -= n
    const sub = solveGroup(arr, allowSeq, cache)
    for (const [k, n] of take) arr[k] += n
    for (let h = 0; h + dh <= 1; h++) {
      for (let m = 0; m <= CAP; m++) {
        const t = sub[idx(h, m)]
        if (t < 0) continue
        const j = idx(h + dh, Math.min(CAP, m + dm))
        const tt = Math.min(CAP, t + dt)
        if (tt > out[j]) out[j] = tt
      }
    }
  }

  const n = arr.length
  if (arr[i] >= 3) tryOption([[i, 3]], 1, 0, 0)
  if (allowSeq && i + 2 < n && arr[i + 1] > 0 && arr[i + 2] > 0) tryOption([[i, 1], [i + 1, 1], [i + 2, 1]], 1, 0, 0)
  if (arr[i] >= 2) {
    tryOption([[i, 2]], 0, 0, 1) // 當雀頭
    tryOption([[i, 2]], 0, 1, 0) // 當對子搭子
  }
  if (allowSeq && i + 1 < n && arr[i + 1] > 0) tryOption([[i, 1], [i + 1, 1]], 0, 1, 0)
  if (allowSeq && i + 2 < n && arr[i + 2] > 0) tryOption([[i, 1], [i + 2, 1]], 0, 1, 0)
  tryOption([[i, 1]], 0, 0, 0) // 孤張

  cache.set(key, out)
  return out
}

const GROUPS = [
  { start: 0, len: 9, seq: true },
  { start: 9, len: 9, seq: true },
  { start: 18, len: 9, seq: true },
  { start: 27, len: 7, seq: false },
] as const

const groupOf = (t: number) => (t < 27 ? Math.floor(t / 9) : 3)

function groupTable(counts: readonly number[], g: number): Table {
  const { start, len, seq } = GROUPS[g]
  return solveGroup(counts.slice(start, start + len), seq, seq ? suitCache : honorCache)
}

const IDENTITY: Table = (() => {
  const t = emptyTable()
  t[idx(0, 0)] = 0
  return t
})()

function merge(a: Table, b: Table): Table {
  const out = emptyTable()
  for (let ha = 0; ha <= 1; ha++) {
    for (let ma = 0; ma <= CAP; ma++) {
      const ta = a[idx(ha, ma)]
      if (ta < 0) continue
      for (let hb = 0; ha + hb <= 1; hb++) {
        for (let mb = 0; mb <= CAP; mb++) {
          const tb = b[idx(hb, mb)]
          if (tb < 0) continue
          const j = idx(ha + hb, Math.min(CAP, ma + mb))
          const t = Math.min(CAP, ta + tb)
          if (t > out[j]) out[j] = t
        }
      }
    }
  }
  return out
}

function finish(table: Table, N: number): number {
  let best = Infinity
  for (let h = 0; h <= 1; h++) {
    for (let m = 0; m <= CAP; m++) {
      const t = table[idx(h, m)]
      if (t < 0) continue
      const mm = Math.min(m, N)
      const tt = Math.min(t, N - mm)
      best = Math.min(best, 2 * N - 2 * mm - tt - h)
    }
  }
  return best
}

/** 一般型的向聽數。 */
export function shanten(counts: readonly number[], meldCount: number, totalSets = TOTAL_SETS): number {
  const s = formulaShanten(counts, meldCount, totalSets)
  // 公式不知道「每種牌只有 4 張」：手上已經有 4 張的牌，公式可能以為還能等第 5 張。
  // 只有手上有 4 張相同時才會發生，這時在聽牌這一層用實際的胡牌判定修正（暴力窮舉的對照見 bruteforce.test.ts）。
  if (s !== 0 || !counts.includes(4)) return s
  const c = [...counts]
  if (sum(c) % 3 === 1) return hasStandardWait(c) ? 0 : 1
  for (let d = 0; d < TILE_KINDS; d++) {
    if (c[d] === 0) continue
    c[d]--
    const ok = formulaShanten(c, meldCount, totalSets) === 0 && (!c.includes(4) || hasStandardWait(c))
    c[d]++
    if (ok) return 0
  }
  return 1
}

/** 暗手 3n+1 張：有沒有一種還摸得到的牌能湊成一般型胡牌。 */
function hasStandardWait(c: number[]): boolean {
  for (let t = 0; t < TILE_KINDS; t++) {
    if (c[t] >= 4) continue
    c[t]++
    const ok = isStandardWin(c)
    c[t]--
    if (ok) return true
  }
  return false
}

/** 向聽數公式（不考慮每種牌只有 4 張）。 */
function formulaShanten(counts: readonly number[], meldCount: number, totalSets: number): number {
  let acc = IDENTITY
  for (let g = 0; g < 4; g++) acc = merge(acc, groupTable(counts, g))
  return finish(acc, setsNeeded(meldCount, totalSets))
}

/**
 * 同一手牌多摸一張的向聽數（effectiveTiles 用）：其他三組先合併好，
 * 每試一張牌只重算那張牌所在的那一組。
 */
function shantenAfterEachDraw(counts: readonly number[], meldCount: number, totalSets: number): (t: number) => number {
  const N = setsNeeded(meldCount, totalSets)
  const tables = [0, 1, 2, 3].map((g) => groupTable(counts, g))
  const others = [0, 1, 2, 3].map((g) => {
    let acc = IDENTITY
    for (let k = 0; k < 4; k++) if (k !== g) acc = merge(acc, tables[k])
    return acc
  })
  const c = [...counts]
  return (t) => {
    c[t]++
    const g = groupOf(t)
    let s = finish(merge(others[g], groupTable(c, g)), N)
    if (s === 0 && c.includes(4)) s = shanten(c, meldCount, totalSets)
    c[t]--
    return s
  }
}

// ─────────────────────────── 聽牌與進張 ───────────────────────────

/** 暗手 3n+1 張時，摸到哪些牌就胡。已經自己握有 4 張的牌不算（不可能再摸到）。 */
export function waits(counts: readonly number[], meldCount: number, opts: WinOptions = {}): Tile[] {
  const c = [...counts]
  const out: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (c[t] >= 4) continue
    c[t]++
    if (isWinningHand(c, meldCount, opts)) out.push(t)
    c[t]--
  }
  return out
}

/** 暗手 3n+1 張時，哪些牌能讓向聽數下降（有效進張）。 */
export function effectiveTiles(counts: readonly number[], meldCount: number, totalSets = TOTAL_SETS): Tile[] {
  const now = shanten(counts, meldCount, totalSets)
  const after = shantenAfterEachDraw(counts, meldCount, totalSets)
  const out: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (counts[t] >= 4) continue
    if (after(t) < now) out.push(t)
  }
  return out
}

export interface DiscardOption {
  tile: Tile
  /** 打出後的向聽數。 */
  shanten: number
  /** 打出後的有效進張（牌種）。 */
  effective: Tile[]
  /** 有效進張的剩餘張數（扣掉自己看得到的牌）。 */
  effectiveCount: number
}

/**
 * 暗手 3n+2 張時，列出每一種可打的牌及打出後的效率。
 * `visible` 為自己看得到的牌數（自己的手牌、所有牌河、所有人的副露），用來算剩餘張數；
 * 省略時只扣自己的手牌。結果依「向聽數低 → 進張多」排序。
 */
export function analyzeDiscards(
  counts: readonly number[],
  meldCount: number,
  visible?: readonly number[],
  totalSets = TOTAL_SETS,
): DiscardOption[] {
  const seenCounts = visible ?? counts
  const c = [...counts]
  const out: DiscardOption[] = []
  for (let t = 0; t < TILE_KINDS; t++) {
    if (c[t] === 0) continue
    c[t]--
    const s = shanten(c, meldCount, totalSets)
    const effective = effectiveTiles(c, meldCount, totalSets)
    const effectiveCount = effective.reduce((acc, e) => acc + Math.max(0, 4 - seenCounts[e]), 0)
    out.push({ tile: t, shanten: s, effective, effectiveCount })
    c[t]++
  }
  return out.sort((a, b) => a.shanten - b.shanten || b.effectiveCount - a.effectiveCount || a.tile - b.tile)
}
