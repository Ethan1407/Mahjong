/**
 * AI 解說的「事實」：把引擎算好的結果整理成一份小小的資料，交給 LLM 改寫成白話。
 *
 * 設計原則：打哪張最好一律由引擎算，LLM 只負責解釋。
 * 這份資料裡的每一個牌名和數字都來自引擎，解說寫完後會用 check.ts 檢查有沒有多出資料裡沒有的東西。
 */
import { tileName, type RuleConfig } from '../engine'
import { getView, replayRound, type RoundRecord, type RoundState, type Seat } from '../game'
import type { DangerLevel } from '../ai'
import { CATEGORY_HINTS, CATEGORY_NAMES, SEVERITY_NAMES, reviewRound, type ReviewedDecision, type Severity } from '../analysis/review'
import { simulateWinOdds, type WinOdds } from '../analysis/winOdds'

/** 比較表最多列幾種打法（你打的那張一定會列）。 */
export const FACT_OPTIONS = 5

const RISK_TEXT: Record<DangerLevel, string> = { safe: '很低', low: '低', mid: '中', high: '高' }

export interface OptionFact {
  tile: string
  /** 打完幾向聽（0 = 聽牌）。 */
  shanten: number
  /** 有效進張剩幾張。 */
  effective: number
  /** 放槍風險（很低、低、中、高）和估計機率（百分比，整數）。 */
  risk: string
  riskPct: number
  /** 模擬的胡牌機率（百分比，整數）；沒有模擬時為 null。 */
  winPct: number | null
  played: boolean
  /** 牌效最好（向聽數最低、進張最多）。 */
  fastest: boolean
  /** 綜合建議。 */
  recommended: boolean
}

export interface ExplainFacts {
  /** 第幾巡。 */
  turn: number
  kind: 'discard' | 'pass-win'
  /** 你的暗手（打牌前）。 */
  hand: string[]
  /** 你打的牌；放過胡牌時為 null。 */
  played: string | null
  severity: Severity
  severityName: string
  /** 引擎找出的問題（每一條都是完整的句子）。 */
  issues: string[]
  categories: { name: string; hint: string }[]
  /** 對手有威脅時改打安全牌（防守，不算失誤）。 */
  defensive: boolean
  recommendation: { tile: string | null; reason: string } | null
  options: OptionFact[]
  wallLeft: number
}

const pct = (x: number) => Math.round(x * 100)

/** 從復盤結果整理出事實。odds：胡牌機率的模擬結果（可省略）。 */
export function buildFacts(d: ReviewedDecision, before: RoundState, seat: Seat, odds?: Map<number, WinOdds> | null): ExplainFacts {
  const a = d.analysis
  const playedTile = d.action.type === 'discard' ? d.action.tile : null
  let options: OptionFact[] = []
  if (a) {
    const top = a.reports.slice(0, FACT_OPTIONS)
    const playedReport = a.reports.find((r) => r.tile === playedTile)
    if (playedReport && !top.includes(playedReport)) top.push(playedReport)
    options = top.map((r) => {
      const o = odds?.get(r.tile)
      return {
        tile: tileName(r.tile),
        shanten: r.shanten,
        effective: r.effectiveCount,
        risk: RISK_TEXT[r.danger.level],
        riskPct: pct(r.danger.chance),
        winPct: o ? pct(o.winRate) : null,
        played: r.tile === playedTile,
        fastest: r.tile === a.best.tile,
        recommended: r.tile === a.recommendation.tile,
      }
    })
  }
  return {
    turn: d.turn,
    kind: d.kind,
    hand: before.players[seat].hand.map(tileName),
    played: playedTile === null ? null : tileName(playedTile),
    severity: d.severity,
    severityName: SEVERITY_NAMES[d.severity],
    issues: d.issues.map((i) => i.text),
    categories: d.categories.map((c) => ({ name: CATEGORY_NAMES[c], hint: CATEGORY_HINTS[c] })),
    defensive: d.defensive,
    recommendation: a ? { tile: a.recommendation.tile === null ? null : tileName(a.recommendation.tile), reason: a.recommendation.reason } : null,
    options,
    wallLeft: before.wall.drawable,
  }
}

/** 伺服器用：牌譜 + 第幾步，自己重播、重算分析與胡牌機率，整理出事實（不相信前端送來的任何分析結果）。 */
export function factsFromRecord(record: RoundRecord, stepIndex: number, seat: Seat, opts: { trials?: number } = {}): ExplainFacts {
  const states = replayRound(record)
  const review = reviewRound(record, seat)
  const d = review.decisions.find((x) => x.stepIndex === stepIndex)
  if (!d) throw new Error(`第 ${stepIndex + 1} 步不是要檢查的決定`)
  const before = states[stepIndex]
  let odds: Map<number, WinOdds> | null = null
  if (d.analysis) {
    const tiles = d.analysis.reports.slice(0, FACT_OPTIONS).map((r) => r.tile)
    if (d.action.type === 'discard' && !tiles.includes(d.action.tile)) tiles.push(d.action.tile)
    const rules: RuleConfig = before.rules
    odds = new Map(simulateWinOdds(getView(before, seat), rules, tiles, { trials: opts.trials ?? 600, seed: stepIndex + 1 }).map((o) => [o.tile, o]))
  }
  return buildFacts(d, before, seat, odds)
}
