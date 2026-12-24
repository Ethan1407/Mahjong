/**
 * 日麻的復盤：用牌譜重播一局，逐手檢查某位玩家的決定，標出失誤並分級。
 * 只用那位玩家當時看得到的資訊（RView）判斷，不用事後才知道的牌挑錯。
 *
 * 分級：
 *   大失誤：能和沒和、向聽數倒退、有安全牌卻打很危險的牌、喊了以後沒有役
 *   中失誤：有效進張少很多（4 張以上）、聽振聽的牌（有不振聽的聽法）、聽牌沒役又不立直、喊了沒變快、
 *           三麻能拔北卻把北打掉
 *   小失誤：有效進張少一點、有人威脅時還喊、錯過好的鳴牌
 * 打的牌和建議一樣就不算失誤；有人威脅時改打比較安全的牌（防守）不算牌效失誤。
 */
import { shouldKita, threatSeats } from './bots'
import { riichiAdvice, type RiichiAdvice, type RiichiDiscardAdvice } from './advice'
import { riichiClaimAdvice, type RiichiClaimAdvice } from './claimAdvice'
import { replayRiichiRound, type RRoundRecord } from './record'
import { riichiLegalActions, type RAction, type RRoundState } from './round'
import { kindOf, NORTH, tileName } from './tiles'
import { getRiichiView } from './view'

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
}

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
}

export interface RRoundReview {
  seat: number
  decisions: RReviewedDecision[]
  counts: Record<RSeverity, number>
}

const worst = (issues: RIssue[]): RSeverity => issues.reduce<RSeverity>((s, i) => (RANK[i.severity] > RANK[s] ? i.severity : s), 'none')

/** 這張牌打得好不好。 */
export function gradeRiichiDiscard(advice: RiichiAdvice, action: Extract<RAction, { type: 'discard' }>): { issues: RIssue[]; defensive: boolean } {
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
  return { issues, defensive }
}

/** 鳴牌（或不喊）的選擇好不好。 */
export function gradeRiichiClaim(claim: RiichiClaimAdvice, chosen: RAction): RIssue[] {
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
  return issues
}

/** 復盤一局：seat 的每一個有選擇的決定。 */
export function reviewRiichiRound(record: RRoundRecord, seat: number): RRoundReview {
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
      const issues = gradeRiichiClaim(claim, action)
      decisions.push({ stepIndex: i, kind: 'claim', action, severity: worst(issues), issues, claim })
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
    if (action.type === 'discard' && before.players[seat].riichi === 0) {
      advice = riichiAdvice(view) ?? undefined
      if (advice) {
        const g = gradeRiichiDiscard(advice, action)
        issues.push(...g.issues)
        defensive = g.defensive
      }
    }
    if (!advice && issues.length === 0) return
    decisions.push({ stepIndex: i, kind: 'discard', action, severity: worst(issues), issues, advice, defensive })
  })
  const counts: Record<RSeverity, number> = { none: 0, minor: 0, medium: 0, major: 0 }
  for (const d of decisions) counts[d.severity]++
  return { seat, decisions, counts }
}

/** 這一局有威脅時的提示（復盤畫面顯示用）。 */
export const threatsAt = (s: RRoundState, seat: number) => threatSeats(getRiichiView(s, seat))
