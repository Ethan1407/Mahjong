/**
 * 用「暴力窮舉」對答案：快速版本（hand.ts：分花色、快取、公式）和直觀的慢版本（reference.ts）結果要一樣。
 * 演算法錯了用手寫案例不容易發現，所以這裡用大量隨機手牌（固定種子，失敗時可以重現）。
 */
import { describe, expect, it } from 'vitest'
import { analyzeDiscards, decompose, effectiveTiles, isStandardWin, shanten, waits } from '../hand'
import { createRng } from '../rng'
import { TILE_KINDS } from '../tiles'
import {
  enumerateWinningHands,
  exactShanten,
  naiveIsStandardWin,
  nearWinningHand,
  randomHand,
  range,
  setLabel,
  toSparse,
} from './reference'

const show = (c: number[]) =>
  c
    .map((n, t) => (n ? `${t}×${n}` : ''))
    .filter(Boolean)
    .join(' ')

describe('暴力窮舉對答案：胡牌判定', { timeout: 30_000 }, () => {
  it('分花色快取版本和整手遞迴版本結果一樣（16 張與 13 張）', () => {
    const rng = createRng(2024)
    let wins = 0
    for (let k = 0; k < 4000; k++) {
      const N = k % 2 === 0 ? 5 : 4
      const c = k % 3 === 0 ? randomHand(rng, 3 * N + 2) : nearWinningHand(rng, N, Math.floor(rng() * 3))
      const fast = isStandardWin(c)
      if (fast !== naiveIsStandardWin(c)) throw new Error(`不一致：${show(c)}`)
      if (fast) wins++
    }
    // 確認測到的不是全部不胡（否則沒有意義）
    expect(wins).toBeGreaterThan(800)
  })

  it('拆法：和窮舉所有「面子 + 對子」組合的結果完全一樣', () => {
    // 2 組面子 + 1 對（8 張）可以完整窮舉所有胡牌手
    const all = enumerateWinningHands(2)
    let checked = 0
    for (const [key, expected] of all) {
      const c = key.split(',').map(Number)
      const got = new Set(decompose(c).map((d) => `${d.pair}|${d.sets.map((s) => setLabel(s.kind === 'pung' ? [s.tile, s.tile] : [s.tile, s.tile + 1])).sort().join(',')}`))
      if (got.size !== expected.size || [...expected].some((e) => !got.has(e))) {
        throw new Error(`拆法不一致：${show(c)}\n預期 ${[...expected].join(' / ')}\n得到 ${[...got].join(' / ')}`)
      }
      expect(isStandardWin(c)).toBe(true)
      checked++
    }
    expect(checked).toBeGreaterThan(20000)
  })

  it('拆法：每一種拆法都剛好用完整手牌（16 張）', () => {
    const rng = createRng(7)
    for (let k = 0; k < 400; k++) {
      const c = nearWinningHand(rng, 5, 0)
      const ds = decompose(c)
      expect(ds.length).toBeGreaterThan(0)
      for (const d of ds) {
        const back = new Array(TILE_KINDS).fill(0)
        back[d.pair] += 2
        for (const s of d.sets) for (const t of s.kind === 'pung' ? [s.tile, s.tile, s.tile] : [s.tile, s.tile + 1, s.tile + 2]) back[t]++
        expect(back).toEqual(c)
      }
    }
  })
})

describe('暴力窮舉對答案：向聽數', { timeout: 30_000 }, () => {
  it('小手牌：和「離最近的胡牌手差幾張」完全一樣（所有牌種）', () => {
    for (const N of [1, 2]) {
      const winners = toSparse(enumerateWinningHands(N).keys())
      const rng = createRng(100 + N)
      for (let k = 0; k < 400; k++) {
        const c = randomHand(rng, 3 * N + 1)
        const got = shanten(c, 5 - N)
        const want = exactShanten(c, winners)
        if (got !== want) throw new Error(`N=${N} ${show(c)}：公式 ${got}，實際 ${want}`)
      }
    }
  })

  it('有 4 張相同的手：聽牌判定完全正確，其他層幾乎一樣（已知限制 < 1%）', () => {
    // 一種花色 + 兩種字牌，可以窮舉到 4 組面子
    const kinds = [...range(9), 27, 28]
    for (const N of [3, 4]) {
      const winners = toSparse(enumerateWinningHands(N, kinds).keys())
      const rng = createRng(300 + N)
      let off = 0
      const trials = 300
      for (let k = 0; k < trials; k++) {
        const c = new Array(TILE_KINDS).fill(0)
        c[kinds[Math.floor(rng() * kinds.length)]] = 4
        const rest = randomHand(rng, 3 * N - 3, kinds, 0)
        for (let t = 0; t < TILE_KINDS; t++) c[t] = Math.min(4, c[t] + rest[t])
        while (c.reduce((a, b) => a + b, 0) < 3 * N + 1) {
          const t = kinds[Math.floor(rng() * kinds.length)]
          if (c[t] < 4) c[t]++
        }
        const got = shanten(c, 5 - N)
        const want = exactShanten(c, winners)
        // 公式只會低估（以為比較近），不會高估
        expect(got).toBeLessThanOrEqual(want)
        // 聽牌這一層一定正確（畫面上「聽牌」不會等一張不存在的牌）
        if (want <= 1 || got <= 0) expect(got).toBe(want)
        if (got !== want) off++
      }
      expect(off / trials).toBeLessThan(0.01)
    }
  })

  it('16 張：聽牌 ⇔ 有牌可以胡；多摸一張最多前進一步', () => {
    const rng = createRng(55)
    let tenpai = 0
    for (let k = 0; k < 500; k++) {
      const hand = nearWinningHand(rng, 5, 1 + Math.floor(rng() * 2))
      // 隨機丟一張，變成 16 張（3n+1）
      const held = range(34).filter((t) => hand[t] > 0)
      hand[held[Math.floor(rng() * held.length)]]--
      const s = shanten(hand, 0)
      const ws = waits(hand, 0, { allowLiguLigu: false })
      expect(s === 0).toBe(ws.length > 0)
      if (s === 0) tenpai++
      for (let t = 0; t < TILE_KINDS; t++) {
        if (hand[t] >= 4) continue
        hand[t]++
        expect(shanten(hand, 0)).toBeGreaterThanOrEqual(s - 1)
        hand[t]--
      }
      // 有效進張 = 摸了會前進的牌
      const eff = effectiveTiles(hand, 0)
      for (const t of eff) {
        hand[t]++
        expect(shanten(hand, 0)).toBe(s - 1)
        hand[t]--
      }
    }
    expect(tenpai).toBeGreaterThan(50)
  })

  it('打牌分析：最佳選擇的向聽數 = 所有打法裡最小的', () => {
    const rng = createRng(77)
    for (let k = 0; k < 200; k++) {
      const c = nearWinningHand(rng, 5, 2)
      const opts = analyzeDiscards(c, 0)
      const min = Math.min(
        ...range(34)
          .filter((t) => c[t] > 0)
          .map((t) => {
            c[t]--
            const s = shanten(c, 0)
            c[t]++
            return s
          }),
      )
      expect(opts[0].shanten).toBe(min)
    }
  })
})
