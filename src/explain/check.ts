/**
 * 檢查 LLM 的解說有沒有「亂講」：提到的牌名、數字都必須出現在事實裡（或是事實裡兩個數字的差）。
 * 檢查不過的解說不顯示，改用模板解說。
 */
import { TILE_NAMES } from '../engine'
import type { ExplainFacts } from './facts'

export interface CheckResult {
  ok: boolean
  /** 解說裡出現、但事實裡沒有的牌。 */
  unknownTiles: string[]
  /** 解說裡出現、但事實裡沒有的數字。 */
  unknownNumbers: string[]
}

const numbersIn = (text: string) => (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
const tilesIn = (text: string) => TILE_NAMES.filter((n) => text.includes(n))

/** 事實裡出現過的所有牌名。 */
function allowedTiles(f: ExplainFacts): Set<string> {
  const s = new Set<string>([...f.hand, ...f.options.map((o) => o.tile)])
  if (f.played) s.add(f.played)
  if (f.claim) {
    s.add(f.claim.tile)
    for (const c of f.claim.choices) {
      for (const n of tilesIn(c.choice)) s.add(n)
      if (c.thenDiscard) s.add(c.thenDiscard)
    }
  }
  if (f.recommendation?.tile) s.add(f.recommendation.tile)
  for (const t of [...f.issues, f.recommendation?.reason ?? '']) for (const n of tilesIn(t)) s.add(n)
  return s
}

/** 事實裡出現過的所有數字，以及同一類數字兩兩的差（例如「少了 3 張」「高 5 個百分點」）。 */
function allowedNumbers(f: ExplainFacts): Set<number> {
  const s = new Set<number>([f.turn, f.wallLeft, f.hand.length])
  for (const t of [...f.issues, f.recommendation?.reason ?? '', ...f.categories.map((c) => c.hint)]) for (const n of numbersIn(t)) s.add(n)
  const groups: number[][] = [[], [], [], [], []]
  for (const o of f.options) {
    groups[0].push(o.shanten)
    groups[1].push(o.effective)
    groups[2].push(o.riskPct)
    if (o.winPct !== null) groups[3].push(o.winPct)
  }
  if (f.claim) {
    s.add(f.claim.menqingTai)
    for (const c of f.claim.choices) {
      groups[0].push(c.shanten)
      groups[1].push(c.effective)
      if (c.winPct !== null) groups[3].push(c.winPct)
      if (c.avgTai !== null) groups[4].push(c.avgTai)
    }
  }
  for (const g of groups) {
    for (const a of g) {
      s.add(a)
      for (const b of g) s.add(Math.abs(a - b))
    }
  }
  return s
}

export function checkExplanation(text: string, f: ExplainFacts): CheckResult {
  const tiles = allowedTiles(f)
  const numbers = allowedNumbers(f)
  // 「中」字也是紅中的簡稱，但太常見；只檢查完整的牌名
  const unknownTiles = tilesIn(text).filter((n) => !tiles.has(n))
  const unknownNumbers = [...new Set(numbersIn(text).filter((n) => !numbers.has(n)).map(String))]
  return { ok: unknownTiles.length === 0 && unknownNumbers.length === 0, unknownTiles, unknownNumbers }
}
