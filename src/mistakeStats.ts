/**
 * 錯誤統計：每打完一局就用牌譜復盤一次（analysis/review.ts），把你的失誤累計起來。
 * 和個人中心的遊玩數據一樣存在這台裝置的瀏覽器（localStorage）。
 *
 * 除了總計，也保留最近 RECENT_LIMIT 局的明細，用來回答
 *   「我最近 20 局最常犯的錯誤是什麼？」「我當莊的時候失誤率比較高嗎？」
 */
import { MISTAKE_CATEGORIES, type MistakeCategory, type RoundReview, type Severity } from './analysis/review'

/** 保留最近幾局的明細。 */
export const RECENT_LIMIT = 100

type SeverityCounts = Record<Severity, number>

/** 一局的復盤摘要。 */
export interface HandReviewEntry {
  match: number
  hand: number
  at: number
  /** 這一局你是不是莊家。 */
  dealer: boolean
  /** 檢查了幾個決定（打牌、放過胡牌）。 */
  decisions: number
  bySeverity: SeverityCounts
  /** 各類型的失誤次數（沒犯的類型不列）。 */
  categories: Partial<Record<MistakeCategory, number>>
}

export interface CategoryStats {
  count: number
  lastAt: number | null
}

export interface RoleStats {
  hands: number
  decisions: number
  /** 有失誤（小、中、大）的決定數。 */
  mistakes: number
}

export interface MistakeStats {
  hands: number
  decisions: number
  bySeverity: SeverityCounts
  byCategory: Record<MistakeCategory, CategoryStats>
  byRole: { dealer: RoleStats; other: RoleStats }
  /** 最近的局，新的在前面。 */
  recent: HandReviewEntry[]
  /** 最後記到哪一將的第幾局（避免重複記）。 */
  lastHand: { match: number; hand: number } | null
}

const KEY = 'mahjong.mistakes'

const emptySeverity = (): SeverityCounts => ({ none: 0, minor: 0, medium: 0, major: 0 })
const emptyRole = (): RoleStats => ({ hands: 0, decisions: 0, mistakes: 0 })
const emptyCategories = () =>
  Object.fromEntries(MISTAKE_CATEGORIES.map((c) => [c, { count: 0, lastAt: null }])) as Record<MistakeCategory, CategoryStats>

export function emptyMistakeStats(): MistakeStats {
  return {
    hands: 0,
    decisions: 0,
    bySeverity: emptySeverity(),
    byCategory: emptyCategories(),
    byRole: { dealer: emptyRole(), other: emptyRole() },
    recent: [],
    lastHand: null,
  }
}

/** 有失誤的決定數。 */
export const mistakesOf = (s: SeverityCounts) => s.minor + s.medium + s.major

/** 把一局的復盤結果整理成摘要。 */
export function summarizeReview(review: RoundReview, meta: { match: number; hand: number; dealer: boolean; at?: number }): HandReviewEntry {
  const categories: Partial<Record<MistakeCategory, number>> = {}
  for (const d of review.decisions) for (const c of d.categories) categories[c] = (categories[c] ?? 0) + 1
  return {
    match: meta.match,
    hand: meta.hand,
    at: meta.at ?? Date.now(),
    dealer: meta.dealer,
    decisions: review.decisions.length,
    bySeverity: { ...review.counts },
    categories,
  }
}

/** 把一局的摘要加進統計（回傳新的統計，不修改舊的）；同一將的同一局只會記一次。 */
export function addHandReview(stats: MistakeStats, e: HandReviewEntry): MistakeStats {
  if (stats.lastHand && stats.lastHand.match === e.match && stats.lastHand.hand >= e.hand) return stats
  const s: MistakeStats = structuredClone(stats)
  s.lastHand = { match: e.match, hand: e.hand }
  s.hands++
  s.decisions += e.decisions
  for (const k of Object.keys(s.bySeverity) as Severity[]) s.bySeverity[k] += e.bySeverity[k]
  for (const [c, n] of Object.entries(e.categories) as [MistakeCategory, number][]) {
    const cs = (s.byCategory[c] ??= { count: 0, lastAt: null })
    cs.count += n
    cs.lastAt = e.at
  }
  const role = e.dealer ? s.byRole.dealer : s.byRole.other
  role.hands++
  role.decisions += e.decisions
  role.mistakes += mistakesOf(e.bySeverity)
  s.recent = [e, ...s.recent].slice(0, RECENT_LIMIT)
  return s
}

/** 最常犯的錯誤類型（次數多的在前；沒犯過的不列）。只看最近 lastN 局；省略就看所有保留的局。 */
export function topCategories(stats: MistakeStats, lastN?: number): { category: MistakeCategory; count: number }[] {
  const totals = new Map<MistakeCategory, number>()
  for (const e of stats.recent.slice(0, lastN)) {
    for (const [c, n] of Object.entries(e.categories) as [MistakeCategory, number][]) totals.set(c, (totals.get(c) ?? 0) + n)
  }
  return MISTAKE_CATEGORIES.filter((c) => (totals.get(c) ?? 0) > 0)
    .map((category) => ({ category, count: totals.get(category)! }))
    .sort((a, b) => b.count - a.count)
}

// ─────────────────────────── 存取 ───────────────────────────

export function loadMistakeStats(): MistakeStats {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<MistakeStats> | null
    if (!saved || typeof saved !== 'object') return emptyMistakeStats()
    const base = emptyMistakeStats()
    // 和預設值合併：以後新增欄位或錯誤類型時，舊資料也讀得進來
    return {
      ...base,
      ...saved,
      bySeverity: { ...base.bySeverity, ...saved.bySeverity },
      byCategory: { ...base.byCategory, ...saved.byCategory },
      byRole: { dealer: { ...base.byRole.dealer, ...saved.byRole?.dealer }, other: { ...base.byRole.other, ...saved.byRole?.other } },
      recent: Array.isArray(saved.recent) ? saved.recent : [],
    }
  } catch {
    return emptyMistakeStats()
  }
}

function saveMistakeStats(s: MistakeStats) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // 無痕模式等情況下無法儲存，忽略即可
  }
}

/** 記一局的復盤摘要。 */
export function recordHandReview(e: HandReviewEntry): MistakeStats {
  const before = loadMistakeStats()
  const after = addHandReview(before, e)
  if (after !== before) saveMistakeStats(after)
  return after
}

export function resetMistakeStats(): MistakeStats {
  const s = emptyMistakeStats()
  saveMistakeStats(s)
  return s
}
