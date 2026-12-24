/**
 * AI 解說的「事實」：把引擎算好的結果整理成一份小小的資料，交給 LLM 改寫成白話。
 *
 * 設計原則：打哪張最好一律由引擎算，LLM 只負責解釋。
 * 這份資料裡的每一個牌名和數字都來自引擎，解說寫完後會用 check.ts 檢查有沒有多出資料裡沒有的東西。
 */
import { tileName } from '../engine'
import { replayRound, type RoundRecord, type RoundState, type Seat } from '../game'
import type { DangerLevel } from '../ai'
import { CATEGORY_HINTS, CATEGORY_NAMES, SEVERITY_NAMES, reviewRound, type ReviewedDecision, type Severity } from '../analysis/review'
import type { WinOdds } from '../analysis/winOdds'
import { claimLabel, sameClaim } from '../analysis/claimAnalysis'

/** 比較表最多列幾種打法（你打的那張一定會列）。 */
export const FACT_OPTIONS = 5

const RISK_TEXT: Record<DangerLevel, string> = {
  safe: '很低',
  low: '低',
  mid: '中',
  high: '高',
}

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

/** 吃碰的一種選擇（吃、碰、槓或不喊）。 */
export interface ClaimFact {
  /** 「吃三萬四萬五萬」「碰紅中」「不喊」 */
  choice: string
  /** 選了之後幾向聽（0 = 聽牌）。 */
  shanten: number
  effective: number
  /** 吃碰之後要打的牌（槓、不喊時為 null）。 */
  thenDiscard: string | null
  /** 碰出來確定有的台。 */
  gainedTai: string[]
  /** 會失去門清。 */
  losesMenqing: boolean
  /** 模擬的胡牌機率（百分比，整數）與平均台數（一位小數）；沒有模擬時為 null。 */
  winPct: number | null
  avgTai: number | null
  chosen: boolean
  recommended: boolean
}

export interface ExplainFacts {
  /** 第幾巡。 */
  turn: number
  kind: 'discard' | 'pass-win' | 'claim'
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
  /** 吃碰的時候：別人打出的牌、誰打的、每一種選擇（不是吃碰時為 null）。 */
  claim: {
    tile: string
    from: string
    menqingTai: number
    threat: boolean
    choices: ClaimFact[]
  } | null
  wallLeft: number
}

const REL = ['你', '下家', '對家', '上家']

const pct = (x: number) => Math.round(x * 100)

/** 從復盤結果整理出事實。胡牌機率優先用復盤時算好的（d.odds），沒有才用 fallbackOdds。 */
export function buildFacts(d: ReviewedDecision, before: RoundState, seat: Seat, fallbackOdds?: Map<number, WinOdds> | null): ExplainFacts {
  const odds = d.odds ? new Map(d.odds.map((o) => [o.tile, o])) : fallbackOdds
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
  const c = d.claim
  const claim: ExplainFacts['claim'] = c
    ? {
        tile: tileName(c.tile),
        from: REL[(c.from - seat + 4) % 4],
        menqingTai: c.menqingTai,
        threat: c.threat !== null,
        choices: c.options.map((o, i) => {
          const od = d.claimOdds?.[i]
          return {
            choice: claimLabel(o, c.tile),
            shanten: o.shanten,
            effective: o.effectiveCount,
            thenDiscard: o.discard === null ? null : tileName(o.discard),
            gainedTai: o.gainedTai.map((t) => t.name),
            losesMenqing: o.kind !== 'pass' && o.losesMenqing && c.menqingTai > 0,
            winPct: od ? pct(od.winRate) : null,
            avgTai: od && od.avgTai !== null ? Math.round(od.avgTai * 10) / 10 : null,
            chosen: sameClaim(o.action, d.action),
            recommended: i === c.recommended,
          }
        }),
      }
    : null
  return {
    turn: d.turn,
    kind: d.kind,
    hand: before.players[seat].hand.map(tileName),
    played: playedTile === null ? null : tileName(playedTile),
    severity: d.severity,
    severityName: SEVERITY_NAMES[d.severity],
    issues: d.issues.map((i) => i.text),
    categories: d.categories.map((c) => ({
      name: CATEGORY_NAMES[c],
      hint: CATEGORY_HINTS[c],
    })),
    defensive: d.defensive,
    recommendation: a
      ? {
          tile: a.recommendation.tile === null ? null : tileName(a.recommendation.tile),
          reason: a.recommendation.reason,
        }
      : c
        ? {
            tile: null,
            reason: `${claimLabel(c.options[c.recommended], c.tile)}：${c.reason}`,
          }
        : null,
    options,
    claim,
    wallLeft: before.wall.drawable,
  }
}

/** 伺服器用：牌譜 + 第幾步，自己重播、重算分析與胡牌機率，整理出事實（不相信前端送來的任何分析結果）。 */
export function factsFromRecord(record: RoundRecord, stepIndex: number, seat: Seat): ExplainFacts {
  const states = replayRound(record)
  // 只模擬要解說的這一手；種子和畫面上的復盤相同，分級才會一致
  const review = reviewRound(record, seat, undefined, { odds: [stepIndex] })
  const d = review.decisions.find((x) => x.stepIndex === stepIndex)
  if (!d) throw new Error(`第 ${stepIndex + 1} 步不是要檢查的決定`)
  return buildFacts(d, states[stepIndex], seat)
}
