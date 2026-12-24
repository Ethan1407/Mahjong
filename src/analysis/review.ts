/**
 * 對局復盤：用牌譜重播一局，逐手檢查某位玩家的決定，標出失誤並分級。
 *
 * 只用那位玩家「當時」看得到的資訊（PlayerView）判斷，不會用事後才知道的牌來挑錯。
 *
 * 分級（見 gradeDiscard）：
 *   大失誤：該胡沒胡、向聽數倒退、明明有安全牌卻打危險牌、模擬胡牌機率少 WIN_DROP_MAJOR 以上
 *   中失誤：有效進張少很多（MEDIUM_LOSS 張以上）、模擬胡牌機率明顯下降（WIN_DROP_MEDIUM 以上）
 *   小失誤：有效進張少一點（1 到 MEDIUM_LOSS − 1 張）
 * 有胡牌機率的模擬結果時，牌效上的失誤如果胡牌機率其實差不多（不到 WIN_SAME），降成小失誤。
 * 打的牌和綜合建議一樣就不算失誤；對手有威脅時改打安全牌（防守）也不算牌效失誤。
 *
 * 吃碰槓（或不喊）的選擇另外用 gradeClaim 分級。
 */
import { isHonor, tileName, toCounts, type Tile } from '../engine'
import { getView, legalActions, replayRound, type Action, type RoundRecord, type Seat } from '../game'
import type { DangerLevel } from '../ai'
import { analyzeTurn, type DiscardAnalysis, type DiscardReport } from './discardAnalysis'
import { analyzeClaim, claimLabel, sameClaim, simulateClaimOdds, type ClaimAnalysis, type ClaimOdds, type ClaimOption } from './claimAnalysis'
import { simulateWinOdds, type WinOdds } from './winOdds'
import type { RuleConfig } from '../engine'
import type { PlayerView } from '../game'

export type Severity = 'none' | 'minor' | 'medium' | 'major'

export const SEVERITY_NAMES: Record<Severity, string> = {
  none: '沒問題',
  minor: '小失誤',
  medium: '中失誤',
  major: '大失誤',
}

const SEVERITY_RANK: Record<Severity, number> = {
  none: 0,
  minor: 1,
  medium: 2,
  major: 3,
}
const DANGER_RANK: Record<DangerLevel, number> = {
  safe: 0,
  low: 1,
  mid: 2,
  high: 3,
}

/** 有效進張少這麼多張以上算中失誤，少於這個數算小失誤。 */
export const MEDIUM_LOSS = 4

/**
 * 胡牌機率的門檻（百分點，以小數表示）。每種打法模擬約 400 次時，兩種打法的差距大約有 ±2 個百分點的雜訊，
 * 所以要少 6 個百分點（約 3 倍雜訊）、而且相對少 WIN_DROP_RELATIVE 以上，才算「明顯下降」。
 */
export const WIN_DROP_MEDIUM = 0.06
export const WIN_DROP_MAJOR = 0.12
export const WIN_DROP_RELATIVE = 0.25
/** 牌效上的失誤，如果胡牌機率只差這麼多以內，算影響不大。 */
export const WIN_SAME = 0.02

export type IssueCode =
  /** 可以自摸或胡別人的牌，卻沒有胡。 */
  | 'missed-win'
  /** 打完離聽牌更遠（向聽數比最好的打法多）。 */
  | 'shanten-back'
  /** 打了危險牌，但有向聽數不變的安全牌可以打。 */
  | 'avoidable-danger'
  /** 向聽數一樣，但有效進張比最好的打法少。 */
  | 'fewer-tiles'
  /** 模擬的胡牌機率比最好的打法明顯低。 */
  | 'lower-win-rate'
  /** 吃碰槓之後沒有變快（或變慢、失去門清），或是有人可能聽牌時還喊。 */
  | 'bad-call'
  /** 喊了能變快（或碰出來有台），卻沒有喊。 */
  | 'missed-call'
  /** 有好幾種吃法，選了比較慢或進張比較少的。 */
  | 'worse-call'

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

const pctInt = (x: number) => Math.round(x * 100)

/** 這張牌打得好不好（analysis 是打牌前的分析；odds 是各種打法的胡牌機率模擬，可省略）。 */
export function gradeDiscard(analysis: DiscardAnalysis, played: Tile, odds?: readonly WinOdds[] | null): DiscardGrade {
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

  // 胡牌機率：防守時本來就會比較慢，不比較
  const mine = odds?.find((o) => o.tile === played)
  if (odds && mine && !defensive) {
    const top = odds.reduce((a, b) => (b.winRate > a.winRate ? b : a))
    const drop = top.winRate - mine.winRate
    const efficiency = issues.findIndex((i) => i.code === 'shanten-back' || i.code === 'fewer-tiles')
    if (efficiency >= 0 && drop < WIN_SAME) {
      const i = issues[efficiency]
      issues[efficiency] = {
        ...i,
        severity: 'minor',
        text: `${i.text}；不過模擬胡牌機率差不多（${pctInt(mine.winRate)}% 對 ${pctInt(top.winRate)}%），影響不大`,
      }
    } else if (top.tile !== played && drop >= WIN_DROP_MEDIUM && drop >= top.winRate * WIN_DROP_RELATIVE) {
      issues.push({
        code: 'lower-win-rate',
        severity: drop >= WIN_DROP_MAJOR ? 'major' : 'medium',
        text: `模擬胡牌機率：打${tileName(played)}約 ${pctInt(mine.winRate)}%，打${tileName(top.tile)}約 ${pctInt(top.winRate)}%，少了 ${pctInt(top.winRate) - pctInt(mine.winRate)} 個百分點`,
      })
    }
  }

  return { severity: worst(issues), issues, defensive }
}

/** 復盤時每一手模擬的總次數（所有打法加起來）；每種打法 300 到 1000 次。 */
export const REVIEW_ODDS_BUDGET = 6000
export const reviewTrials = (kinds: number) => Math.max(300, Math.min(1000, Math.floor(REVIEW_ODDS_BUDGET / Math.max(1, kinds))))

/** 一手牌所有打法的胡牌機率。種子用步驟編號，畫面和伺服器算出來的結果才會一樣。 */
export function reviewOdds(view: PlayerView, rules: RuleConfig, analysis: DiscardAnalysis, stepIndex: number): WinOdds[] {
  const tiles = analysis.reports.map((r) => r.tile)
  return simulateWinOdds(view, rules, tiles, {
    trials: reviewTrials(tiles.length),
    seed: stepIndex + 1,
  })
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`

// ─────────────────────────── 吃碰槓 ───────────────────────────

export interface ClaimGrade {
  severity: Severity
  issues: Issue[]
  /** 有人可能聽牌、自己還很遠，所以不喊：這是防守，不算失誤。 */
  defensive: boolean
}

const verbOf = (o: ClaimOption) => (o.kind === 'chow' ? '吃' : o.kind === 'pung' ? '碰' : o.kind === 'minkan' ? '槓' : '不喊')
const shantenText = (n: number) => (n <= 0 ? '聽牌' : `${n} 向聽`)
const oddsText = (label: string, o: ClaimOdds) => `${label}約 ${pctInt(o.winRate)}%${o.avgTai !== null ? `（平均 ${o.avgTai.toFixed(1)} 台）` : ''}`

/**
 * 這次吃碰槓（或不喊）的選擇好不好。chosen：實際的動作；odds：每種選擇的模擬（和 analysis.options 同順序，可省略）。
 *
 * 和綜合建議一樣就沒問題。不一樣時：
 *   不喊、但喊了能變快：小失誤（能直接聽牌是中失誤）；碰出來有台又不會變慢：小失誤
 *   喊了沒有變快：小失誤，還因此失去門清是中失誤；喊了反而變慢：中失誤
 *   有人可能聽牌、自己還很遠卻喊：小失誤（多打一張牌就多一次放槍的機會）
 *   吃的方法選錯（比較慢或進張少）：依少的張數分級
 * 有模擬結果時：考慮台數之後胡牌機率差不多（不到 WIN_SAME），降成小失誤；明顯比較低就另外記一條。
 */
export function gradeClaim(analysis: ClaimAnalysis, chosen: Action, odds?: readonly ClaimOdds[] | null): ClaimGrade {
  const ci = analysis.options.findIndex((o) => sameClaim(o.action, chosen))
  if (ci < 0) throw new Error(`不是可以選的動作：${chosen.type}`)
  const C = analysis.options[ci]
  const R = analysis.options[analysis.recommended]
  const name = tileName(analysis.tile)
  const defensive = C.kind === 'pass' && analysis.threat !== null
  if (ci === analysis.recommended) return { severity: 'none', issues: [], defensive }

  const issues: Issue[] = []
  const before = analysis.pass.shanten
  if (C.kind === 'pass' && !defensive) {
    if (R.progress > 0) {
      issues.push({
        code: 'missed-call',
        severity: R.shanten <= 0 ? 'medium' : 'minor',
        text: `${claimLabel(R, analysis.tile)}可以從 ${shantenText(before)}變成${R.shanten <= 0 ? '直接聽牌' : ` ${R.shanten} 向聽`}，你選擇不喊`,
      })
    } else if (R.gainedTai.length > 0) {
      issues.push({
        code: 'missed-call',
        severity: 'minor',
        text: `碰${name}有台（${R.gainedTai.map((t) => t.name).join('、')}），而且不會變慢，你選擇不喊`,
      })
    }
  } else if (C.kind !== 'pass' && R.kind === 'pass') {
    if (analysis.threat !== null && C.progress >= 0) {
      issues.push({
        code: 'bad-call',
        severity: 'minor',
        text: `有人可能聽牌了，你還有 ${before} 向聽，${verbOf(C)}了之後要多打一張牌，比較容易放槍`,
      })
    } else if (C.progress < 0) {
      issues.push({
        code: 'bad-call',
        severity: 'medium',
        text: `${claimLabel(C, analysis.tile)}之後反而變慢（${shantenText(before)}變 ${shantenText(C.shanten)}）`,
      })
    } else if (C.progress === 0) {
      const menqing = C.losesMenqing && analysis.menqingTai > 0
      issues.push({
        code: 'bad-call',
        severity: menqing ? 'medium' : 'minor',
        text: `${claimLabel(C, analysis.tile)}沒有變快（還是${shantenText(before)}）${menqing ? `，還失去門清（${analysis.menqingTai} 台）` : ''}`,
      })
    }
  } else if (C.kind !== 'pass' && R.kind !== 'pass') {
    if (C.shanten > R.shanten) {
      issues.push({
        code: 'worse-call',
        severity: 'medium',
        text: `${claimLabel(C, analysis.tile)}是 ${shantenText(C.shanten)}，${claimLabel(R, analysis.tile)}是 ${shantenText(R.shanten)}`,
      })
    } else if (C.shanten === R.shanten && C.effectiveCount < R.effectiveCount) {
      const loss = R.effectiveCount - C.effectiveCount
      issues.push({
        code: 'worse-call',
        severity: loss >= MEDIUM_LOSS ? 'medium' : 'minor',
        text: `${claimLabel(C, analysis.tile)}之後有效進張 ${C.effectiveCount} 張，${claimLabel(R, analysis.tile)}有 ${R.effectiveCount} 張，少了 ${loss} 張`,
      })
    }
  }

  // 胡牌機率（考慮台數）：防守時本來就會比較慢，不比較
  const mine = odds?.[ci]
  if (odds && mine && !defensive) {
    const ti = odds.reduce((best, o, i) => (o.value > odds[best].value ? i : best), 0)
    const top = odds[ti]
    const drop = top.value - mine.value
    const labelOf = (i: number) => (analysis.options[i].kind === 'pass' ? '不喊' : claimLabel(analysis.options[i], analysis.tile))
    if (issues.length > 0 && drop < WIN_SAME) {
      issues[0] = {
        ...issues[0],
        severity: 'minor',
        text: `${issues[0].text}；不過模擬胡牌機率差不多（${oddsText('你的選擇', mine)}，${oddsText(labelOf(ti), top)}），影響不大`,
      }
    } else if (ti !== ci && drop >= WIN_DROP_MEDIUM && drop >= top.value * WIN_DROP_RELATIVE) {
      issues.push({
        code: 'lower-win-rate',
        severity: drop >= WIN_DROP_MAJOR ? 'major' : 'medium',
        text: `模擬胡牌機率：${oddsText(labelOf(ci), mine)}，${oddsText(labelOf(ti), top)}，算上台數後差了不少`,
      })
    }
  }
  return { severity: worst(issues), issues, defensive }
}

/** 一手吃碰的模擬：每種選擇 REVIEW_CLAIM_TRIALS 次（選擇通常只有兩三種，可以多模擬一點）。 */
export const REVIEW_CLAIM_TRIALS = 1000

/** 一手吃碰所有選擇的胡牌機率。種子用步驟編號，畫面和伺服器算出來的結果才會一樣。 */
export function reviewClaimOdds(view: PlayerView, rules: RuleConfig, claim: ClaimAnalysis, stepIndex: number): ClaimOdds[] {
  return simulateClaimOdds(view, rules, claim, {
    trials: REVIEW_CLAIM_TRIALS,
    seed: stepIndex + 1,
  })
}

/** 吃碰的錯誤類型：胡牌機率明顯比較低時，不喊算「錯過好的吃碰」，喊了算「不划算的吃碰」。 */
function claimCategories(action: Action, issues: readonly Issue[]): MistakeCategory[] {
  const out = new Set<MistakeCategory>()
  for (const i of issues) {
    if (i.code === 'missed-call') out.add('missed-call')
    else if (i.code === 'bad-call' || i.code === 'worse-call') out.add('bad-call')
    else if (i.code === 'lower-win-rate') out.add(action.type === 'pass' ? 'missed-call' : 'bad-call')
  }
  return MISTAKE_CATEGORIES.filter((c) => out.has(c))
}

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
  /** 吃碰槓了卻沒有比較好（沒變快、失去門清、該防守時還喊、吃法選錯）。 */
  | 'bad-call'
  /** 該吃碰時沒有喊。 */
  | 'missed-call'

export const MISTAKE_CATEGORIES: readonly MistakeCategory[] = [
  'missed-win',
  'dangerous-discard',
  'kept-honor',
  'broke-partial',
  'inefficient',
  'bad-call',
  'missed-call',
]

export const CATEGORY_NAMES: Record<MistakeCategory, string> = {
  'missed-win': '該胡沒胡',
  'dangerous-discard': '有安全牌卻打危險牌',
  'kept-honor': '太晚放棄字牌',
  'broke-partial': '太早拆搭子',
  inefficient: '搭子選擇不佳',
  'bad-call': '不划算的吃碰',
  'missed-call': '錯過好的吃碰',
}

export const CATEGORY_HINTS: Record<MistakeCategory, string> = {
  'missed-win': '能自摸或胡牌時，記得按「胡」',
  'dangerous-discard': '對手快聽牌時，先找一樣快、又比較安全的牌',
  'kept-honor': '沒有對子、沒有台的孤張字牌，早點打掉',
  'broke-partial': '先打孤張，連在一起的牌（搭子、對子）留著',
  inefficient: '比較兩種搭子還能進幾張牌，留進張多的',
  'bad-call': '吃碰之前先想：會不會變快、值不值得放棄門清；有人快聽牌時少喊',
  'missed-call': '能讓你變快（尤其是直接聽牌）、或碰出來有台的牌，通常要喊',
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
    else if (i.code === 'bad-call' || i.code === 'worse-call') out.add('bad-call')
    else if (i.code === 'missed-call') out.add('missed-call')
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
  /** discard：打牌；pass-win：放過胡牌（不胡、或胡不喊改吃碰）；claim：吃碰槓或不喊。 */
  kind: 'discard' | 'pass-win' | 'claim'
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
  /** 每種打法的胡牌機率模擬（沒有模擬時為 null）。 */
  odds: WinOdds[] | null
  /** 吃碰的分析（kind 為 claim 時才有）。 */
  claim?: ClaimAnalysis
  /** 每種吃碰選擇的模擬（和 claim.options 同順序；沒有模擬時為 null）。 */
  claimOdds?: ClaimOdds[] | null
}

export interface RoundReview {
  seat: Seat
  decisions: ReviewedDecision[]
  /** 各級失誤的次數。 */
  counts: Record<Severity, number>
}

const REL_NAMES = ['你', '下家', '對家', '上家']

export interface ReviewOptions {
  /**
   * 要不要用胡牌機率的模擬來分級：'all' 每一手都模擬（比較慢，畫面上在 Web Worker 跑）；
   * 步驟編號的陣列只模擬那幾手（伺服器解說某一手時用）；省略就不模擬。
   */
  odds?: 'all' | readonly number[]
}

/** 重播牌譜，逐手檢查 seat 的決定。 */
export function reviewRound(
  record: RoundRecord,
  seat: Seat,
  seatName: (s: Seat) => string = (s) => REL_NAMES[(s - seat + 4) % 4],
  opts: ReviewOptions = {},
): RoundReview {
  const wantOdds = (i: number) => opts.odds === 'all' || (Array.isArray(opts.odds) && opts.odds.includes(i))
  const states = replayRound(record)
  const decisions: ReviewedDecision[] = []

  record.steps.forEach((step, i) => {
    if (step.type !== 'action' || step.action.seat !== seat) return
    const action = step.action
    const before = states[i]
    const legal = legalActions(before, seat)
    const couldWin = legal.find((a) => a.type === 'tsumo' || a.type === 'ron')
    const turn = before.players[seat].discards + 1

    const isCall = action.type === 'chow' || action.type === 'pung' || action.type === 'minkan'
    if ((action.type === 'pass' || isCall) && couldWin) {
      const verb = action.type === 'pass' ? '不胡' : action.type === 'chow' ? '吃' : action.type === 'pung' ? '碰' : '槓'
      decisions.push({
        stepIndex: i,
        turn,
        kind: 'pass-win',
        action,
        severity: 'major',
        issues: [
          {
            code: 'missed-win',
            severity: 'major',
            text: `可以胡${tileName(before.pending!.tile)}，卻選擇${verb}`,
          },
        ],
        categories: ['missed-win'],
        defensive: false,
        analysis: null,
        played: null,
        odds: null,
      })
      return
    }
    if (action.type === 'pass' || isCall) {
      const view = getView(before, seat)
      const claim = analyzeClaim(view, before.rules, seatName)
      if (!claim) return
      const claimOdds = wantOdds(i) ? reviewClaimOdds(view, before.rules, claim, i) : null
      const grade = gradeClaim(claim, action, claimOdds)
      decisions.push({
        stepIndex: i,
        turn,
        kind: 'claim',
        action,
        severity: grade.severity,
        issues: grade.issues,
        categories: claimCategories(action, grade.issues),
        defensive: grade.defensive,
        analysis: null,
        played: null,
        odds: null,
        claim,
        claimOdds,
      })
      return
    }
    if (action.type !== 'discard') return

    const view = getView(before, seat)
    const analysis = analyzeTurn(view, before.rules, seatName)!
    const canTsumo = couldWin?.type === 'tsumo'
    const odds = !canTsumo && wantOdds(i) ? reviewOdds(view, before.rules, analysis, i) : null
    const grade = gradeDiscard(analysis, action.tile, odds)
    // 已經自摸了還打牌：錯的是沒有胡，打完之後牌效變差只是結果，不另外算
    const issues: Issue[] =
      canTsumo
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
      odds,
    })
  })

  const counts: Record<Severity, number> = {
    none: 0,
    minor: 0,
    medium: 0,
    major: 0,
  }
  for (const d of decisions) counts[d.severity]++
  return { seat, decisions, counts }
}
