/**
 * 對局復盤：用牌譜重播一局，逐手檢查某位玩家的決定，標出失誤並分級。
 *
 * 只用那位玩家「當時」看得到的資訊（PlayerView）判斷，不會用事後才知道的牌來挑錯。
 *
 * 分級（見 gradeDiscard）：
 *   大失誤：該胡沒胡、向聽數倒退、明明有安全牌卻打危險牌
 *   中失誤：有效進張少很多（MEDIUM_LOSS 張以上）
 *   小失誤：有效進張少一點（1 到 MEDIUM_LOSS − 1 張）
 * 打的牌和綜合建議一樣就不算失誤；對手有威脅時改打安全牌（防守）也不算牌效失誤。
 *
 * 目前只檢查打牌與放過胡牌；吃碰槓的判斷之後再加。
 */
import { isHonor, tileName, toCounts, type Tile } from '../engine'
import { getView, legalActions, replayRound, type Action, type RoundRecord, type Seat } from '../game'
import type { DangerLevel } from '../ai'
import { analyzeTurn, type DiscardAnalysis, type DiscardReport } from './discardAnalysis'

export type Severity = 'none' | 'minor' | 'medium' | 'major'

export const SEVERITY_NAMES: Record<Severity, string> = {
  none: '沒問題',
  minor: '小失誤',
  medium: '中失誤',
  major: '大失誤',
}

const SEVERITY_RANK: Record<Severity, number> = { none: 0, minor: 1, medium: 2, major: 3 }
const DANGER_RANK: Record<DangerLevel, number> = { safe: 0, low: 1, mid: 2, high: 3 }

/** 有效進張少這麼多張以上算中失誤，少於這個數算小失誤。 */
export const MEDIUM_LOSS = 4

export type IssueCode =
  /** 可以自摸或胡別人的牌，卻沒有胡。 */
  | 'missed-win'
  /** 打完離聽牌更遠（向聽數比最好的打法多）。 */
  | 'shanten-back'
  /** 打了危險牌，但有向聽數不變的安全牌可以打。 */
  | 'avoidable-danger'
  /** 向聽數一樣，但有效進張比最好的打法少。 */
  | 'fewer-tiles'

export interface Issue {
  code: IssueCode
  severity: Severity
  text: string
}

export interface DiscardGrade {
  severity: Severity
  issues: Issue[]
  /** 對手有威脅，改打比牌效最好的牌更安全的牌：這是防守，不算牌效失誤。 */
  defensive: boolean
}

const worst = (issues: Issue[]): Severity =>
  issues.reduce<Severity>((s, i) => (SEVERITY_RANK[i.severity] > SEVERITY_RANK[s] ? i.severity : s), 'none')

/** 這張牌打得好不好（analysis 是打牌前的分析）。 */
export function gradeDiscard(analysis: DiscardAnalysis, played: Tile): DiscardGrade {
  const r = analysis.reports.find((x) => x.tile === played)
  if (!r) throw new Error(`手上沒有這張牌：${tileName(played)}`)
  if (played === analysis.recommendation.tile) return { severity: 'none', issues: [], defensive: false }

  const best = analysis.best
  // 對手資訊不足時（開局幾巡），危險度只是預設值，不能拿來當防守的理由
  const defensive =
    analysis.enoughInfo &&
    DANGER_RANK[best.danger.level] >= DANGER_RANK.mid &&
    DANGER_RANK[r.danger.level] < DANGER_RANK[best.danger.level]
  const issues: Issue[] = []

  if (!defensive && r.shantenLoss > 0) {
    issues.push({
      code: 'shanten-back',
      severity: 'major',
      text: `打${tileName(played)}會慢 ${r.shantenLoss} 步（${r.shanten} 向聽），打${tileName(best.tile)}是 ${best.shanten} 向聽`,
    })
  } else if (!defensive && r.effectiveLoss > 0) {
    issues.push({
      code: 'fewer-tiles',
      severity: r.effectiveLoss >= MEDIUM_LOSS ? 'medium' : 'minor',
      text: `打${tileName(played)}的有效進張 ${r.effectiveCount} 張，打${tileName(best.tile)}有 ${best.effectiveCount} 張，少了 ${r.effectiveLoss} 張`,
    })
  }

  if (r.danger.level === 'high') {
    const safer = analysis.reports.find((o) => o.shantenLoss <= r.shantenLoss && DANGER_RANK[o.danger.level] <= DANGER_RANK.low)
    if (safer) {
      issues.push({
        code: 'avoidable-danger',
        severity: 'major',
        text: `${tileName(played)}放槍風險高（約 ${pct(r.danger.chance)}），打${tileName(safer.tile)}一樣快又安全（約 ${pct(safer.danger.chance)}）`,
      })
    }
  }

  return { severity: worst(issues), issues, defensive }
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`

// ─────────────────────────── 錯誤類型 ───────────────────────────

/** 失誤的類型（統計「最常犯哪一種錯」用）。一手牌可能同時犯好幾種。 */
export type MistakeCategory =
  /** 該胡沒胡。 */
  | 'missed-win'
  /** 有安全牌卻打危險牌。 */
  | 'dangerous-discard'
  /** 留著沒用的字牌，反而拆掉數字牌。 */
  | 'kept-honor'
  /** 拆掉連在一起的牌（搭子、對子、面子），留下孤張。 */
  | 'broke-partial'
  /** 其他牌效選擇不佳（例如留錯了搭子）。 */
  | 'inefficient'

export const MISTAKE_CATEGORIES: readonly MistakeCategory[] = ['missed-win', 'dangerous-discard', 'kept-honor', 'broke-partial', 'inefficient']

export const CATEGORY_NAMES: Record<MistakeCategory, string> = {
  'missed-win': '該胡沒胡',
  'dangerous-discard': '有安全牌卻打危險牌',
  'kept-honor': '太晚放棄字牌',
  'broke-partial': '太早拆搭子',
  inefficient: '搭子選擇不佳',
}

export const CATEGORY_HINTS: Record<MistakeCategory, string> = {
  'missed-win': '能自摸或胡牌時，記得按「胡」',
  'dangerous-discard': '對手快聽牌時，先找一樣快、又比較安全的牌',
  'kept-honor': '沒有對子、沒有台的孤張字牌，早點打掉',
  'broke-partial': '先打孤張，連在一起的牌（搭子、對子）留著',
  inefficient: '比較兩種搭子還能進幾張牌，留進張多的',
}

/** 這張牌在手上是不是孤張：只有一張，而且同花色前後兩格內都沒有牌（字牌只看張數）。 */
function isLone(counts: readonly number[], t: Tile): boolean {
  if (counts[t] !== 1) return false
  if (isHonor(t)) return true
  const suit = Math.floor(t / 9)
  for (let d = -2; d <= 2; d++) {
    const u = t + d
    if (d !== 0 && Math.floor(u / 9) === suit && u >= 0 && counts[u] > 0) return false
  }
  return true
}

/**
 * 把一手的問題歸類。hand：打牌前的暗手；best：牌效最好的那張。
 * 牌效的失誤再依「最好的那張是什麼牌」細分：最好打孤張字牌 → 太晚放棄字牌；
 * 自己打的牌連著別的牌、最好的是孤張 → 太早拆搭子；其他 → 搭子選擇不佳。
 */
export function categorize(hand: readonly Tile[], played: Tile | null, best: Tile | null, issues: readonly Issue[]): MistakeCategory[] {
  const out = new Set<MistakeCategory>()
  const counts = toCounts(hand)
  for (const i of issues) {
    if (i.code === 'missed-win') out.add('missed-win')
    else if (i.code === 'avoidable-danger') out.add('dangerous-discard')
    else if (played !== null && best !== null) {
      if (isHonor(best) && isLone(counts, best) && !isHonor(played)) out.add('kept-honor')
      else if (!isLone(counts, played) && isLone(counts, best)) out.add('broke-partial')
      else out.add('inefficient')
    }
  }
  return MISTAKE_CATEGORIES.filter((c) => out.has(c))
}

export interface ReviewedDecision {
  /** 牌譜的第幾步（從 0 開始）。 */
  stepIndex: number
  /** 第幾巡：這位玩家的第幾次打牌（放過胡牌時是下一次打牌）。 */
  turn: number
  kind: 'discard' | 'pass-win'
  action: Action
  severity: Severity
  issues: Issue[]
  /** 錯誤類型（沒有失誤時是空陣列）。 */
  categories: MistakeCategory[]
  defensive: boolean
  /** 打牌前的分析（放過胡牌時為 null）。 */
  analysis: DiscardAnalysis | null
  /** 實際打出的那張牌的報告（放過胡牌時為 null）。 */
  played: DiscardReport | null
}

export interface RoundReview {
  seat: Seat
  decisions: ReviewedDecision[]
  /** 各級失誤的次數。 */
  counts: Record<Severity, number>
}

const REL_NAMES = ['你', '下家', '對家', '上家']

/** 重播牌譜，逐手檢查 seat 的決定。 */
export function reviewRound(
  record: RoundRecord,
  seat: Seat,
  seatName: (s: Seat) => string = (s) => REL_NAMES[(s - seat + 4) % 4],
): RoundReview {
  const states = replayRound(record)
  const decisions: ReviewedDecision[] = []

  record.steps.forEach((step, i) => {
    if (step.type !== 'action' || step.action.seat !== seat) return
    const action = step.action
    const before = states[i]
    const legal = legalActions(before, seat)
    const couldWin = legal.find((a) => a.type === 'tsumo' || a.type === 'ron')
    const turn = before.players[seat].discards + 1

    if (action.type === 'pass' && couldWin) {
      decisions.push({
        stepIndex: i,
        turn,
        kind: 'pass-win',
        action,
        severity: 'major',
        issues: [{ code: 'missed-win', severity: 'major', text: `可以胡${tileName(before.pending!.tile)}，卻選擇不胡` }],
        categories: ['missed-win'],
        defensive: false,
        analysis: null,
        played: null,
      })
      return
    }
    if (action.type !== 'discard') return

    const view = getView(before, seat)
    const analysis = analyzeTurn(view, before.rules, seatName)!
    const grade = gradeDiscard(analysis, action.tile)
    // 已經自摸了還打牌：錯的是沒有胡，打完之後牌效變差只是結果，不另外算
    const issues: Issue[] =
      couldWin?.type === 'tsumo'
        ? [{ code: 'missed-win', severity: 'major', text: `已經自摸了，卻把${tileName(action.tile)}打出去` }]
        : grade.issues
    decisions.push({
      stepIndex: i,
      turn,
      kind: 'discard',
      action,
      severity: worst(issues),
      issues,
      categories: categorize(view.hand, action.tile, analysis.best.tile, issues),
      defensive: grade.defensive,
      analysis,
      played: analysis.reports.find((r) => r.tile === action.tile)!,
    })
  })

  const counts: Record<Severity, number> = { none: 0, minor: 0, medium: 0, major: 0 }
  for (const d of decisions) counts[d.severity]++
  return { seat, decisions, counts }
}
