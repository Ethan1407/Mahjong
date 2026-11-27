/**
 * 「暴力窮舉」的對照版本：寫法刻意和 hand.ts 不同（不分花色、不用快取、不用公式），
 * 慢但直觀，用來對答案。測試（bruteforce.test.ts）與效能比較（scripts/bench.ts）共用。
 */
import type { Rng as RngType } from '../rng'
import { TILE_KINDS } from '../tiles'

/** 所有可能的面子：34 種刻子 + 21 種順子。 */
export const ALL_SETS: readonly (readonly number[])[] = [
  ...Array.from({ length: 34 }, (_, t) => [t, t, t]),
  ...Array.from({ length: 27 }, (_, t) => t)
    .filter((t) => t % 9 <= 6)
    .map((t) => [t, t + 1, t + 2]),
]

/** 直接對整手牌遞迴的胡牌判定（舊版的寫法）。 */
export function naiveIsStandardWin(counts: readonly number[]): boolean {
  const c = [...counts]
  const total = c.reduce((a, b) => a + b, 0)
  if (total % 3 !== 2) return false
  const sets = (i: number): boolean => {
    while (i < TILE_KINDS && c[i] === 0) i++
    if (i === TILE_KINDS) return true
    if (c[i] >= 3) {
      c[i] -= 3
      const ok = sets(i)
      c[i] += 3
      if (ok) return true
    }
    if (i < 27 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
      c[i]--, c[i + 1]--, c[i + 2]--
      const ok = sets(i)
      c[i]++, c[i + 1]++, c[i + 2]++
      if (ok) return true
    }
    return false
  }
  for (let p = 0; p < TILE_KINDS; p++) {
    if (c[p] < 2) continue
    c[p] -= 2
    const ok = sets(0)
    c[p] += 2
    if (ok) return true
  }
  return false
}

/**
 * 窮舉所有「N 組面子 + 1 對」的胡牌手（每種牌最多 4 張），只用 `kinds` 裡的牌。
 * 回傳 key（計數陣列的字串）→ 這手牌所有拆法（排序過的文字）。
 */
export function enumerateWinningHands(N: number, kinds: readonly number[] = range(34)): Map<string, Set<string>> {
  const allowed = new Set(kinds)
  const sets = ALL_SETS.map((s, i) => ({ s, i })).filter(({ s }) => s.every((t) => allowed.has(t)))
  const out = new Map<string, Set<string>>()
  const c = new Array(TILE_KINDS).fill(0)
  const chosen: number[] = []
  const rec = (start: number) => {
    if (chosen.length === N) {
      for (const p of kinds) {
        if (c[p] + 2 > 4) continue
        c[p] += 2
        const key = c.join(',')
        const desc = `${p}|${chosen.map((i) => setLabel(ALL_SETS[i])).sort().join(',')}`
        if (!out.has(key)) out.set(key, new Set())
        out.get(key)!.add(desc)
        c[p] -= 2
      }
      return
    }
    for (let k = start; k < sets.length; k++) {
      const { s, i } = sets[k]
      if (s.some((t) => c[t] + s.filter((x) => x === t).length > 4)) continue
      for (const t of s) c[t]++
      chosen.push(i)
      rec(k)
      chosen.pop()
      for (const t of s) c[t]--
    }
  }
  rec(0)
  return out
}

export const setLabel = (s: readonly number[]) => (s[0] === s[1] ? `p${s[0]}` : `c${s[0]}`)

/** 胡牌手的稀疏表示：[牌, 張數, 牌, 張數, …]，算距離比較快。 */
export type SparseHand = Int8Array

export function toSparse(keys: Iterable<string>): SparseHand[] {
  const out: SparseHand[] = []
  for (const key of keys) {
    const w = key.split(',').map(Number)
    const pairs: number[] = []
    w.forEach((n, t) => n > 0 && pairs.push(t, n))
    out.push(Int8Array.from(pairs))
  }
  return out
}

/** 真正的向聽數：離最近的胡牌手還差幾張牌（3n+1 張的手）。 */
export function exactShanten(counts: readonly number[], winners: readonly SparseHand[]): number {
  let best = Infinity
  for (const w of winners) {
    let need = 0
    for (let i = 0; i < w.length; i += 2) {
      const d = w[i + 1] - counts[w[i]]
      if (d > 0) need += d
    }
    if (need - 1 < best) best = need - 1
  }
  return best
}

export const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** 隨機手牌：只用 kinds 裡的牌，每種最多 4 張；`bias` 機率偏向同一花色，比較容易成形。 */
export function randomHand(rng: RngType, size: number, kinds: readonly number[] = range(34), bias = 0.6): number[] {
  const c = new Array(TILE_KINDS).fill(0)
  const suit = Math.floor(rng() * 3)
  let n = 0
  while (n < size) {
    const t = rng() < bias ? suit * 9 + Math.floor(rng() * 9) : kinds[Math.floor(rng() * kinds.length)]
    if (!kinds.includes(t) || c[t] >= 4) continue
    c[t]++
    n++
  }
  return c
}

/** 隨機的胡牌手（N 組面子 + 1 對），再隨機換掉 `swaps` 張，產生「差一點胡」的手。 */
export function nearWinningHand(rng: RngType, N: number, swaps: number): number[] {
  const c = new Array(TILE_KINDS).fill(0)
  const suit = Math.floor(rng() * 3)
  const pick = () => (rng() < 0.6 ? ALL_SETS.filter((s) => s[2] < 27 && Math.floor(s[0] / 9) === suit) : ALL_SETS)
  for (let k = 0; k < N; ) {
    const pool = pick()
    const s = pool[Math.floor(rng() * pool.length)]
    if (s.some((t) => c[t] + s.filter((x) => x === t).length > 4)) continue
    for (const t of s) c[t]++
    k++
  }
  for (;;) {
    const p = Math.floor(rng() * 34)
    if (c[p] + 2 > 4) continue
    c[p] += 2
    break
  }
  for (let k = 0; k < swaps; k++) {
    const held = range(34).filter((t) => c[t] > 0)
    c[held[Math.floor(rng() * held.length)]]--
    for (;;) {
      const t = rng() < 0.5 ? suit * 9 + Math.floor(rng() * 9) : Math.floor(rng() * 34)
      if (c[t] >= 4) continue
      c[t]++
      break
    }
  }
  return c
}
