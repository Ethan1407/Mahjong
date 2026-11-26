import { beforeEach, describe, expect, it } from 'vitest'
import type { RoundReview } from '../analysis/review'
import {
  RECENT_LIMIT,
  addHandReview,
  emptyMistakeStats,
  loadMistakeStats,
  recordHandReview,
  resetMistakeStats,
  summarizeReview,
  topCategories,
  type HandReviewEntry,
} from '../mistakeStats'

beforeEach(() => {
  const store = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage
})

/** 一局的摘要：categories 依序是每一手的錯誤類型（空字串代表沒失誤）。 */
function entry(hand: number, opts: { dealer?: boolean; minor?: number; major?: number; cats?: HandReviewEntry['categories']; decisions?: number } = {}): HandReviewEntry {
  const minor = opts.minor ?? 0
  const major = opts.major ?? 0
  const decisions = opts.decisions ?? 10
  return {
    match: 1,
    hand,
    at: 1000 + hand,
    dealer: opts.dealer ?? false,
    decisions,
    bySeverity: { none: decisions - minor - major, minor, medium: 0, major },
    categories: opts.cats ?? {},
  }
}

describe('錯誤統計', () => {
  it('把一局的復盤結果整理成摘要', () => {
    const review = {
      seat: 0,
      counts: { none: 1, minor: 1, medium: 0, major: 1 },
      decisions: [{ categories: [] }, { categories: ['broke-partial'] }, { categories: ['broke-partial', 'dangerous-discard'] }],
    } as unknown as RoundReview
    const e = summarizeReview(review, { match: 3, hand: 2, dealer: true, at: 5 })
    expect(e).toEqual({
      match: 3,
      hand: 2,
      at: 5,
      dealer: true,
      decisions: 3,
      bySeverity: { none: 1, minor: 1, medium: 0, major: 1 },
      categories: { 'broke-partial': 2, 'dangerous-discard': 1 },
    })
  })

  it('累計各級失誤、各類型次數與最近一次的時間；同一局不重複記', () => {
    let s = emptyMistakeStats()
    s = addHandReview(s, entry(0, { minor: 2, cats: { 'broke-partial': 2 } }))
    s = addHandReview(s, entry(0, { minor: 2, cats: { 'broke-partial': 2 } })) // 重複
    s = addHandReview(s, entry(1, { major: 1, cats: { 'missed-win': 1 } }))
    expect(s.hands).toBe(2)
    expect(s.decisions).toBe(20)
    expect(s.bySeverity).toEqual({ none: 17, minor: 2, medium: 0, major: 1 })
    expect(s.byCategory['broke-partial']).toEqual({ count: 2, lastAt: 1000 })
    expect(s.byCategory['missed-win']).toEqual({ count: 1, lastAt: 1001 })
    expect(s.byCategory['kept-honor']).toEqual({ count: 0, lastAt: null })
    expect(s.recent.map((e) => e.hand)).toEqual([1, 0])
  })

  it('當莊和不當莊分開算失誤率', () => {
    let s = emptyMistakeStats()
    s = addHandReview(s, entry(0, { dealer: true, minor: 3 }))
    s = addHandReview(s, entry(1, { dealer: false, minor: 1 }))
    s = addHandReview(s, entry(2, { dealer: false }))
    expect(s.byRole.dealer).toEqual({ hands: 1, decisions: 10, mistakes: 3 })
    expect(s.byRole.other).toEqual({ hands: 2, decisions: 20, mistakes: 1 })
  })

  it('最近 N 局最常犯的錯誤：只看最近的局，次數多的在前', () => {
    let s = emptyMistakeStats()
    s = addHandReview(s, entry(0, { cats: { 'kept-honor': 5 } })) // 比較舊
    s = addHandReview(s, entry(1, { cats: { 'broke-partial': 1, inefficient: 2 } }))
    s = addHandReview(s, entry(2, { cats: { 'broke-partial': 2 } }))
    expect(topCategories(s, 2)).toEqual([
      { category: 'broke-partial', count: 3 },
      { category: 'inefficient', count: 2 },
    ])
    expect(topCategories(s)[0]).toEqual({ category: 'kept-honor', count: 5 })
  })

  it(`只保留最近 ${RECENT_LIMIT} 局的明細，總計不受影響`, () => {
    let s = emptyMistakeStats()
    for (let i = 0; i < RECENT_LIMIT + 5; i++) s = addHandReview(s, entry(i))
    expect(s.recent).toHaveLength(RECENT_LIMIT)
    expect(s.recent[0].hand).toBe(RECENT_LIMIT + 4)
    expect(s.hands).toBe(RECENT_LIMIT + 5)
  })

  it('存在瀏覽器裡，重新讀取還在；清除後歸零', () => {
    recordHandReview(entry(0, { minor: 1, cats: { inefficient: 1 } }))
    expect(loadMistakeStats().byCategory.inefficient.count).toBe(1)
    resetMistakeStats()
    expect(loadMistakeStats().hands).toBe(0)
  })

  it('舊資料少了欄位也讀得進來', () => {
    localStorage.setItem('mahjong.mistakes', JSON.stringify({ hands: 3, byCategory: { inefficient: { count: 2, lastAt: 9 } } }))
    const s = loadMistakeStats()
    expect(s.hands).toBe(3)
    expect(s.byCategory.inefficient.count).toBe(2)
    expect(s.byCategory['missed-win'].count).toBe(0)
    expect(s.byRole.dealer.hands).toBe(0)
    expect(s.recent).toEqual([])
  })
})

describe('失誤率走勢', () => {
  it('由舊到新排列，算出每局失誤率和最近幾局的平均（以手數加權）', async () => {
    const { trendPoints } = await import('../ui/MistakeCharts')
    let s = emptyMistakeStats()
    s = addHandReview(s, entry(0, { minor: 5, decisions: 10 })) // 50%
    s = addHandReview(s, entry(1, { minor: 0, decisions: 10 })) // 0%
    s = addHandReview(s, entry(2, { major: 2, decisions: 20 })) // 10%
    const pts = trendPoints(s.recent, 2)
    expect(pts.map((p) => p.e.hand)).toEqual([0, 1, 2])
    expect(pts.map((p) => p.rate)).toEqual([0.5, 0, 0.1])
    expect(pts[1].avg).toBeCloseTo(5 / 20)
    expect(pts[2].avg).toBeCloseTo(2 / 30)
  })
})
