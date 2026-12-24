/**
 * 日麻的牌譜與失誤統計：和台麻分開存在這台裝置的瀏覽器（localStorage）。
 * 每打完一局：存牌譜（最近 RIICHI_REPLAY_LIMIT 局），並把復盤結果累計到失誤統計。
 * 四麻（mode = 'riichi'）和三麻（mode = 'sanma'）各存各的。
 */
import type { RIssueCode, RRoundReview, RSeverity } from './riichi/review'
import type { RRoundRecord } from './riichi/record'

export const RIICHI_REPLAY_LIMIT = 20
export const RIICHI_RECENT_LIMIT = 100

export interface SavedRiichiReplay {
  /** `${場的種子}:${第幾局}`。 */
  id: string
  at: number
  /** 「東一局 1 本場」 */
  roundLabel: string
  /** 「你榮和 3900」「荒牌流局」 */
  resultText: string
  /** 這一局你的點數變化。 */
  delta: number
  dealer: boolean
  counts: Record<RSeverity, number>
  record: RRoundRecord
}

export interface RiichiHandEntry {
  id: string
  at: number
  dealer: boolean
  decisions: number
  bySeverity: Record<RSeverity, number>
  issues: Partial<Record<RIssueCode, number>>
}

export interface RiichiMistakeStats {
  hands: number
  decisions: number
  bySeverity: Record<RSeverity, number>
  byIssue: Partial<Record<RIssueCode, number>>
  /** 新的在前面。 */
  recent: RiichiHandEntry[]
  /** 記過的局（避免重複記），只留最近的。 */
  seen: string[]
}

export type RiichiMode = 'riichi' | 'sanma'

const REPLAYS: Record<RiichiMode, string> = { riichi: 'mahjong.riichi.replays', sanma: 'mahjong.sanma.replays' }
const STATS: Record<RiichiMode, string> = { riichi: 'mahjong.riichi.mistakes', sanma: 'mahjong.sanma.mistakes' }

/** 人數 → 存在哪一份。 */
export const riichiModeOf = (players: number): RiichiMode => (players === 3 ? 'sanma' : 'riichi')

const emptySeverity = (): Record<RSeverity, number> => ({ none: 0, minor: 0, medium: 0, major: 0 })

export const emptyRiichiStats = (): RiichiMistakeStats => ({ hands: 0, decisions: 0, bySeverity: emptySeverity(), byIssue: {}, recent: [], seen: [] })

function read<T>(key: string, fallback: T): T {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? 'null') as T | null
    return v ?? fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // 無痕模式或空間不夠時無法儲存，忽略
  }
}

export function loadRiichiReplays(mode: RiichiMode = 'riichi'): SavedRiichiReplay[] {
  const list = read<unknown>(REPLAYS[mode], [])
  return Array.isArray(list) ? (list as SavedRiichiReplay[]).filter((r) => r?.record?.variant === 'riichi' && Array.isArray(r.record.steps)) : []
}

export function saveRiichiReplay(r: SavedRiichiReplay, mode: RiichiMode = 'riichi'): SavedRiichiReplay[] {
  const list = [r, ...loadRiichiReplays(mode).filter((x) => x.id !== r.id)].slice(0, RIICHI_REPLAY_LIMIT)
  write(REPLAYS[mode], list)
  return list
}

export function loadRiichiStats(mode: RiichiMode = 'riichi'): RiichiMistakeStats {
  const s = read<Partial<RiichiMistakeStats>>(STATS[mode], {})
  const e = emptyRiichiStats()
  return {
    hands: Number(s.hands) || 0,
    decisions: Number(s.decisions) || 0,
    bySeverity: { ...e.bySeverity, ...s.bySeverity },
    byIssue: { ...s.byIssue },
    recent: Array.isArray(s.recent) ? s.recent : [],
    seen: Array.isArray(s.seen) ? s.seen : [],
  }
}

/** 把一局的復盤加進統計（同一局只記一次）。 */
export function addRiichiReview(stats: RiichiMistakeStats, id: string, review: RRoundReview, dealer: boolean, at = Date.now()): RiichiMistakeStats {
  if (stats.seen.includes(id)) return stats
  const issues: Partial<Record<RIssueCode, number>> = {}
  for (const d of review.decisions) for (const i of d.issues) issues[i.code] = (issues[i.code] ?? 0) + 1
  const byIssue = { ...stats.byIssue }
  for (const [k, n] of Object.entries(issues) as [RIssueCode, number][]) byIssue[k] = (byIssue[k] ?? 0) + n
  const bySeverity = { ...stats.bySeverity }
  for (const k of Object.keys(bySeverity) as RSeverity[]) bySeverity[k] += review.counts[k]
  const entry: RiichiHandEntry = { id, at, dealer, decisions: review.decisions.length, bySeverity: { ...review.counts }, issues }
  return {
    hands: stats.hands + 1,
    decisions: stats.decisions + review.decisions.length,
    bySeverity,
    byIssue,
    recent: [entry, ...stats.recent].slice(0, RIICHI_RECENT_LIMIT),
    seen: [id, ...stats.seen].slice(0, RIICHI_RECENT_LIMIT * 2),
  }
}

export function recordRiichiReview(id: string, review: RRoundReview, dealer: boolean, mode: RiichiMode = 'riichi'): RiichiMistakeStats {
  const next = addRiichiReview(loadRiichiStats(mode), id, review, dealer)
  write(STATS[mode], next)
  return next
}

/** 清掉四麻和三麻的日麻資料。 */
export function clearRiichiData() {
  try {
    for (const key of [...Object.values(REPLAYS), ...Object.values(STATS)]) localStorage.removeItem(key)
  } catch {
    // 忽略
  }
}

/** 最近 n 局最常犯的失誤類型（次數多的在前）。 */
export function topRiichiIssues(stats: RiichiMistakeStats, n = RIICHI_RECENT_LIMIT): [RIssueCode, number][] {
  const count: Partial<Record<RIssueCode, number>> = {}
  for (const e of stats.recent.slice(0, n)) for (const [k, v] of Object.entries(e.issues) as [RIssueCode, number][]) count[k] = (count[k] ?? 0) + v
  return (Object.entries(count) as [RIssueCode, number][]).sort((a, b) => b[1] - a[1])
}
