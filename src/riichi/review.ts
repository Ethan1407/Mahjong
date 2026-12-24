/**
 * 日麻的復盤：用牌譜重播一局，逐手檢查某位玩家的決定，標出失誤並分級。
 * 只用那位玩家當時看得到的資訊（RView）判斷，不用事後才知道的牌挑錯。
 *
 * 分級：
 *   大失誤：能和沒和、向聽數倒退、有安全牌卻打很危險的牌、喊了以後沒有役
 *   中失誤：有效進張少很多（4 張以上）、聽振聽的牌（有不振聽的聽法）、聽牌沒役又不立直、喊了沒變快、
 *           三麻能拔北卻把北打掉、打出會被包牌的牌（有別的牌可以打時）
 *   小失誤：有效進張少一點、有人威脅時還喊、錯過好的鳴牌
 * 打的牌和建議一樣就不算失誤；有人威脅時改打比較安全的牌（防守）不算牌效失誤。
 *
 * 有和了率模擬（odds.ts）時：
 *   - 牌效上的失誤如果模擬的和了率其實差不多（不到 R_WIN_SAME），降成小失誤。
 *   - 和了率明顯比最好的選擇低（少 R_WIN_DROP_MEDIUM 以上、相對少 R_WIN_DROP_RELATIVE 以上），
 *     而且期望點數也沒有比較高，另外記一條「和了率比較低」。防守的那一手不比較。
 */
import { shouldKita, threatSeats } from './bots'
import { PAO_REASON, riichiAdvice, type RiichiAdvice, type RiichiDiscardAdvice } from './advice'
import { riichiClaimAdvice, type RiichiClaimAdvice } from './claimAdvice'
import { replayRiichiRound, type RRoundRecord } from './record'
import { riichiLegalActions, type RAction, type RRoundState } from './round'
import { kindOf, NORTH, tileName } from './tiles'
import { simulateRiichiClaimOdds, simulateRiichiOdds, type RiichiOdds, type RiichiSimOdds } from './odds'
import { getRiichiView, type RView } from './view'

export type RSeverity = 'none' | 'minor' | 'medium' | 'major'

export const R_SEVERITY_NAMES: Record<RSeverity, string> = { none: '沒問題', minor: '小失誤', medium: '中失誤', major: '大失誤' }
const RANK: Record<RSeverity, number> = { none: 0, minor: 1, medium: 2, major: 3 }

export type RIssueCode =
  | 'missed-win'
  | 'shanten-back'
  | 'fewer-tiles'
  | 'avoidable-danger'
  | 'furiten-wait'
  | 'missed-riichi'
  | 'no-yaku-call'
  | 'bad-call'
  | 'missed-call'
  | 'missed-kita'
  | 'lower-win-rate'
  | 'pao-risk'

export const R_ISSUE_NAMES: Record<RIssueCode, string> = {
  'missed-win': '錯過和牌',
  'shanten-back': '打完變慢',
  'fewer-tiles': '進張變少',
  'avoidable-danger': '不必要的放銃風險',
  'furiten-wait': '聽振聽的牌',
  'missed-riichi': '沒役又不立直',
  'no-yaku-call': '喊了沒有役',
  'bad-call': '不划算的鳴牌',
  'missed-call': '錯過好的鳴牌',
  'missed-kita': '北沒有拔',
  'lower-win-rate': '和了率比較低',
  'pao-risk': '打出會被包牌的牌',
}

export const R_ISSUE_HINTS: Record<RIssueCode, string> = {
  'missed-win': '能榮和或自摸時，除非要拚更大的手，否則先和。',
  'shanten-back': '先比向聽數：打完離聽牌越近越好。',
  'fewer-tiles': '向聽數一樣時，挑有效進張多的打法。',
  'avoidable-danger': '有人立直時，手還差很遠就打現物或筋，不要硬拚。',
  'furiten-wait': '聽牌前看看自己的牌河：聽自己打過的牌只能自摸。',
  'missed-riichi': '門前聽牌但沒有役時要立直，不然只能自摸。',
  'no-yaku-call': '喊之前先確定之後有役（役牌、斷么九、染手、對對和）。',
  'bad-call': '鳴牌要能變快，而且有人立直時少鳴，保留安全牌。',
  'missed-call': '碰役牌、或喊了能直接聽牌時可以考慮喊。',
  'missed-kita': '三麻摸到北先拔：北寶多 1 翻，還能從嶺上補一張，打掉就浪費了。',
  'lower-win-rate': '比較打法時，除了向聽和進張，也想想之後好不好聽、有沒有役、會不會振聽。',
  'pao-risk': '有人已經碰了兩組三元牌（或三組風牌）時，最後那種牌留在手上；讓他碰了確定役滿，他自摸要你一個人付。',
}

/**
 * 和了率的門檻（以小數表示）。每種打法模擬幾百次，兩種打法的差距大約有 ±2～3 個百分點的雜訊，
 * 所以要少 6 個百分點以上、而且相對少 25% 以上，才算明顯下降。
 */
export const R_WIN_DROP_MEDIUM = 0.06
export const R_WIN_DROP_MAJOR = 0.12
export const R_WIN_DROP_RELATIVE = 0.25
/** 牌效上的失誤，如果和了率只差這麼多以內，算影響不大。 */
export const R_WIN_SAME = 0.02
/** 期望點數有最好選擇的這麼多以上（手比較大），就不算和了率失誤。 */
const R_VALUE_KEEP = 0.95

export interface RIssue {
  code: RIssueCode
  severity: RSeverity
  text: string
}

export interface RReviewedDecision {
  stepIndex: number
  kind: 'discard' | 'claim'
  action: RAction
  severity: RSeverity
  issues: RIssue[]
  /** 打牌時的建議（立直後的摸切沒有）。 */
  advice?: RiichiAdvice
  /** 鳴牌時的建議。 */
  claim?: RiichiClaimAdvice
  /** 這一手是不是在防守（有威脅，改打比較安全的牌）。 */
  defensive?: boolean
  /** 每種打法的和了率模擬（沒有模擬時沒有這個欄位）。 */
  odds?: RiichiOdds[]
  /** 每種鳴牌選擇的模擬（和 claim.options 同順序，榮和是 null）。 */
  claimOdds?: (RiichiSimOdds | null)[]
}

export interface RRoundReview {
  seat: number
  decisions: RReviewedDecision[]
  counts: Record<RSeverity, number>
}

const pctInt = (x: number) => Math.round(x * 100)

/**
 * 用模擬的和了率調整分級：牌效失誤其實差不多就降級；明顯比較低就加一條。
 * mine、top：你的選擇和和了率最高的選擇；labels 用來寫說明。
 */
function applyOdds(issues: RIssue[], mine: RiichiSimOdds, top: RiichiSimOdds, same: boolean, mineLabel: string, topLabel: string, efficiencyCodes: RIssueCode[]) {
  const drop = top.winRate - mine.winRate
  const efficiency = issues.findIndex((i) => efficiencyCodes.includes(i.code))
  if (efficiency >= 0 && drop < R_WIN_SAME) {
    const i = issues[efficiency]
    issues[efficiency] = { ...i, severity: 'minor', text: `${i.text}；不過模擬的和了率差不多（${pctInt(mine.winRate)}% 對 ${pctInt(top.winRate)}%），影響不大` }
  } else if (!same && drop >= R_WIN_DROP_MEDIUM && drop >= top.winRate * R_WIN_DROP_RELATIVE && mine.expectedPoints < top.expectedPoints * R_VALUE_KEEP) {
    issues.push({
      code: 'lower-win-rate',
      severity: drop >= R_WIN_DROP_MAJOR ? 'major' : 'medium',
      text: `模擬和了率：${mineLabel}約 ${pctInt(mine.winRate)}%，${topLabel}約 ${pctInt(top.winRate)}%，少了 ${pctInt(top.winRate) - pctInt(mine.winRate)} 個百分點`,
    })
  }
}

const worst = (issues: RIssue[]): RSeverity => issues.reduce<RSeverity>((s, i) => (RANK[i.severity] > RANK[s] ? i.severity : s), 'none')

/** 這張牌打得好不好（odds：每種打法的和了率模擬，可省略；view：當時的局面，寫包牌的說明用）。 */
export function gradeRiichiDiscard(
  advice: RiichiAdvice,
  action: Extract<RAction, { type: 'discard' }>,
  odds?: readonly RiichiOdds[] | null,
  view?: RView,
): { issues: RIssue[]; defensive: boolean } {
  const kind = kindOf(action.tile)
  const opt = advice.options.find((o) => o.kind === kind)
  if (!opt) return { issues: [], defensive: false }
  const fastest = advice.options[0]
  const rec = advice.options.find((o) => o.kind === advice.recommended)!
  const issues: RIssue[] = []
  const threat = advice.threats.length > 0
  const defensive = threat && opt.danger < fastest.danger - 0.1
  const name = (o: RiichiDiscardAdvice) => tileName(o.tile)

  if (kind !== advice.recommended) {
    if (!defensive && opt.shanten > fastest.shanten) {
      issues.push({ code: 'shanten-back', severity: 'major', text: `打${name(opt)}是 ${opt.shanten} 向聽，打${name(fastest)}是 ${fastest.shanten} 向聽，慢了 ${opt.shanten - fastest.shanten} 步` })
    } else if (!defensive && opt.shanten === fastest.shanten && opt.effectiveCount < fastest.effectiveCount) {
      const loss = fastest.effectiveCount - opt.effectiveCount
      // 建議的牌本身進張也比較少（例如留寶牌）時，只和建議比
      const vsRec = rec.shanten === opt.shanten ? rec.effectiveCount - opt.effectiveCount : loss
      if (vsRec > 0) {
        issues.push({
          code: 'fewer-tiles',
          severity: vsRec >= 4 ? 'medium' : 'minor',
          text: `打${name(opt)}的有效進張 ${opt.effectiveCount} 張，打${name(rec)}有 ${rec.effectiveCount} 張，少了 ${vsRec} 張`,
        })
      }
    }
    if (threat && opt.danger >= 0.6) {
      const safer = advice.options.find((o) => o.shanten <= opt.shanten && o.danger <= 0.2)
      if (safer) {
        issues.push({
          code: 'avoidable-danger',
          severity: 'major',
          text: `有人立直（或副露很多），${name(opt)}危險度約 ${Math.round(opt.danger * 100)}%，打${name(safer)}一樣快又安全（約 ${Math.round(safer.danger * 100)}%）`,
        })
      }
    }
  }

  // 包牌：同向聽數（或更快）有不會被包牌的牌可以打
  if (opt.paoSeat !== null) {
    const safe = advice.options.find((o) => o.paoSeat === null && o.shanten <= opt.shanten)
    if (safe) {
      issues.push({
        code: 'pao-risk',
        severity: 'medium',
        text: `打${name(opt)}有包牌的風險${view ? `：${PAO_REASON(view, opt.paoSeat, opt.kind).replace(/。$/, '')}` : ''}；打${name(safe)}一樣快`,
      })
    }
  }

  // 聽牌時的選擇
  if (opt.shanten === 0) {
    const furiten = opt.waits.some((w) => w.furiten)
    const better = advice.options.find((o) => o.shanten === 0 && o.waits.length > 0 && !o.waits.some((w) => w.furiten))
    if (furiten && better) {
      issues.push({ code: 'furiten-wait', severity: 'medium', text: `打${name(opt)}聽的牌裡有你打過的，是振聽（只能自摸）；打${name(better)}就不會振聽` })
    }
    if (!action.riichi && opt.canRiichi && opt.waits.length > 0 && opt.waits.every((w) => !w.damaYaku) && !furiten) {
      issues.push({ code: 'missed-riichi', severity: 'medium', text: `打${name(opt)}聽牌了，但這手沒有役，不立直的話只能自摸` })
    }
  }

  // 和了率：防守時本來就會比較慢，不比較
  const mine = odds?.find((o) => o.kind === kind)
  if (odds && mine && !defensive) {
    const top = odds.reduce((a, b) => (b.winRate > a.winRate ? b : a))
    const topOpt = advice.options.find((o) => o.kind === top.kind)
    applyOdds(issues, mine, top, top.kind === kind, `打${name(opt)}`, `打${topOpt ? name(topOpt) : tileName(top.kind)}`, ['shanten-back', 'fewer-tiles'])
  }
  return { issues, defensive }
}

/** 鳴牌（或不喊）的選擇好不好（odds：每種選擇的模擬，和 claim.options 同順序，可省略）。 */
export function gradeRiichiClaim(claim: RiichiClaimAdvice, chosen: RAction, odds?: readonly (RiichiSimOdds | null)[] | null): RIssue[] {
  const issues: RIssue[] = []
  const pick = claim.options.find((o) => JSON.stringify(o.action) === JSON.stringify(chosen))
  const pass = claim.options.find((o) => o.action.type === 'pass')!
  const ron = claim.options.find((o) => o.action.type === 'ron')
  const rec = claim.options[claim.recommended]
  if (ron && chosen.type !== 'ron') {
    issues.push({ code: 'missed-win', severity: 'major', text: `可以榮和${tileName(claim.tile)}，卻${chosen.type === 'pass' ? '沒有和' : `選擇${pick?.label ?? '鳴牌'}`}` })
    return issues
  }
  if (!pick || chosen.type === 'ron') return issues
  if (chosen.type !== 'pass') {
    if (pick.yaku.length === 0) {
      issues.push({ code: 'no-yaku-call', severity: 'major', text: `${pick.label}之後沒有役（不是門前、沒有役牌、做不了斷么九或染手），聽牌也不能和` })
    } else if (pick.shanten >= pass.shanten) {
      issues.push({ code: 'bad-call', severity: 'medium', text: `${pick.label}之後是 ${pick.shanten} 向聽，不喊也是 ${pass.shanten} 向聽，沒有變快${pick.losesMenzen ? '，還失去門前（不能立直）' : ''}` })
    } else if (claim.threat && pick.shanten >= 1) {
      issues.push({ code: 'bad-call', severity: 'minor', text: `有人立直（或副露很多），${pick.label}之後還沒聽牌，手上的安全牌變少了` })
    }
  } else if (rec.action.type !== 'pass') {
    issues.push({ code: 'missed-call', severity: 'minor', text: `${rec.label}之後 ${rec.shanten === 0 ? '聽牌' : `${rec.shanten} 向聽`}，比不喊（${pass.shanten} 向聽）快，而且有役（${rec.yaku.join('、')}）` })
  }
  // 和了率：有威脅時不喊是防守，不比較
  const ci = claim.options.indexOf(pick)
  const mine = odds?.[ci]
  if (odds && mine && !(claim.threat && chosen.type === 'pass')) {
    let ti = ci
    odds.forEach((o, i) => {
      if (o && o.winRate > odds[ti]!.winRate) ti = i
    })
    applyOdds(issues, mine, odds[ti]!, ti === ci, pick.label, claim.options[ti].label, ['bad-call', 'missed-call'])
  }
  return issues
}

/** 復盤時每一手模擬的總次數（所有打法加起來）；每種打法 200 到 800 次。 */
export const R_REVIEW_ODDS_BUDGET = 4000
export const riichiReviewTrials = (kinds: number) => Math.max(200, Math.min(800, Math.floor(R_REVIEW_ODDS_BUDGET / Math.max(1, kinds))))
/** 鳴牌的選擇只有兩三種，每種模擬這麼多次。 */
export const R_REVIEW_CLAIM_TRIALS = 800

/** 一手牌所有打法的和了率。種子用步驟編號，畫面和伺服器算出來的結果才會一樣。 */
export function riichiReviewOdds(view: RView, advice: RiichiAdvice, stepIndex: number): RiichiOdds[] {
  const kinds = advice.options.map((o) => o.kind)
  return simulateRiichiOdds(view, kinds, { trials: riichiReviewTrials(kinds.length), seed: stepIndex + 1 })
}

/** 鳴牌每一種選擇的和了率（種子用步驟編號）。 */
export function riichiReviewClaimOdds(view: RView, claim: RiichiClaimAdvice, stepIndex: number): (RiichiSimOdds | null)[] {
  return simulateRiichiClaimOdds(view, claim, { trials: R_REVIEW_CLAIM_TRIALS, seed: stepIndex + 1 })
}

export interface RReviewOptions {
  /**
   * 要不要用和了率模擬來分級：'all' 每一手都模擬（比較慢，畫面上在 Web Worker 跑）；
   * 步驟編號的陣列只模擬那幾手（伺服器解說某一手時用）；省略就不模擬。
   */
  odds?: 'all' | readonly number[]
}

/** 復盤一局：seat 的每一個有選擇的決定。 */
export function reviewRiichiRound(record: RRoundRecord, seat: number, opts: RReviewOptions = {}): RRoundReview {
  const wantOdds = (i: number) => opts.odds === 'all' || (Array.isArray(opts.odds) && opts.odds.includes(i))
  const states = replayRiichiRound(record)
  const decisions: RReviewedDecision[] = []
  record.steps.forEach((action, i) => {
    if (action.seat !== seat) return
    const before: RRoundState = states[i]
    const legal = riichiLegalActions(before, seat)
    if (legal.length <= 1) return
    const view = getRiichiView(before, seat)
    if (before.phase === 'claim') {
      const claim = riichiClaimAdvice(view)
      if (!claim) return
      // 能榮和時不用模擬（沒和就是大失誤）
      const claimOdds = wantOdds(i) && !claim.options.some((o) => o.action.type === 'ron') ? riichiReviewClaimOdds(view, claim, i) : undefined
      const issues = gradeRiichiClaim(claim, action, claimOdds)
      decisions.push({ stepIndex: i, kind: 'claim', action, severity: worst(issues), issues, claim, ...(claimOdds ? { claimOdds } : {}) })
      return
    }
    const issues: RIssue[] = []
    if (legal.some((a) => a.type === 'tsumo') && action.type !== 'tsumo') {
      issues.push({ code: 'missed-win', severity: 'major', text: '可以自摸，卻沒有和' })
    }
    if (action.type === 'discard' && kindOf(action.tile) === NORTH && legal.some((a) => a.type === 'kita') && shouldKita(view)) {
      issues.push({ code: 'missed-kita', severity: 'medium', text: '把北打掉了；三麻的北可以拔出來當北寶（多 1 翻），還能補一張牌' })
    }
    let advice: RiichiAdvice | undefined
    let defensive = false
    let odds: RiichiOdds[] | undefined
    if (action.type === 'discard' && before.players[seat].riichi === 0) {
      advice = riichiAdvice(view) ?? undefined
      if (advice) {
        odds = wantOdds(i) && !legal.some((a) => a.type === 'tsumo') ? riichiReviewOdds(view, advice, i) : undefined
        const g = gradeRiichiDiscard(advice, action, odds, view)
        issues.push(...g.issues)
        defensive = g.defensive
      }
    }
    if (!advice && issues.length === 0) return
    decisions.push({ stepIndex: i, kind: 'discard', action, severity: worst(issues), issues, advice, defensive, ...(odds ? { odds } : {}) })
  })
  const counts: Record<RSeverity, number> = { none: 0, minor: 0, medium: 0, major: 0 }
  for (const d of decisions) counts[d.severity]++
  return { seat, decisions, counts }
}

/** 這一局有威脅時的提示（復盤畫面顯示用）。 */
export const threatsAt = (s: RRoundState, seat: number) => threatSeats(getRiichiView(s, seat))
