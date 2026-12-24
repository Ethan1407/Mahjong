/**
 * 復盤畫面的「格」：把牌譜的每一步整理成一格一格，讓畫面逐手播放。
 *
 * 每一格顯示「做這一步之前」的局面（打牌前的手牌，才看得出該打哪張），
 * 和這一步做了什麼。別人「過」的步驟不用看，直接跳過；最後一格是結束時的局面。
 */
import { tileName } from '../engine'
import { describeResult, type RecordStep, type RoundState, type Seat } from '../game'
import type { ReviewedDecision, RoundReview } from './review'

export interface ReplayFrame {
  /** 顯示哪一個狀態：states[stateIndex]（也是這一步在牌譜裡的位置；最後一格是 steps.length）。 */
  stateIndex: number
  /** 這一格要做的那一步；最後一格為 null。 */
  step: RecordStep | null
  /** 這一步是被檢查的決定（自己的打牌、吃碰或不喊、放過胡牌）時，附上檢查結果。 */
  decision: ReviewedDecision | null
  /** 這一步的一句話說明。 */
  text: string
}

/** 一步的說明。before：做這一步之前的狀態。 */
export function describeStep(step: RecordStep, before: RoundState, name: (s: Seat) => string): string {
  if (step.type === 'double') return `${name(step.by)}把台數加倍 ×${step.factor}`
  const a = step.action
  const who = name(a.seat)
  const claimed = before.pending ? tileName(before.pending.tile) : ''
  switch (a.type) {
    case 'discard':
      return `${who}打出${tileName(a.tile)}`
    case 'tsumo':
      return `${who}自摸`
    case 'ron':
      return `${who}胡${claimed}`
    case 'pung':
      return `${who}碰${claimed}`
    case 'minkan':
      return `${who}槓${claimed}`
    case 'chow':
      return `${who}吃${claimed}（用${tileName(a.tiles[0])}${tileName(a.tiles[1])}）`
    case 'ankan':
      return `${who}暗槓${tileName(a.tile)}`
    case 'kakan':
      return `${who}加槓${tileName(a.tile)}`
    case 'pass':
      return `${who}沒有${before.pending?.kind === 'discard' ? '要' : '搶'}${claimed}`
  }
}

/** 把整局整理成一格一格。states：replayRound 的結果。 */
export function buildFrames(states: RoundState[], review: RoundReview, name: (s: Seat) => string): ReplayFrame[] {
  const steps = states[states.length - 1].steps
  const byStep = new Map(review.decisions.map((d) => [d.stepIndex, d]))
  const frames: ReplayFrame[] = []
  steps.forEach((step, i) => {
    const decision = byStep.get(i) ?? null
    // 別人（或自己沒什麼好說的）「過」不用看；放過胡牌、可以吃碰卻不喊是要檢查的決定，留著
    if (step.type === 'action' && step.action.type === 'pass' && !decision) return
    frames.push({ stateIndex: i, step, decision, text: describeStep(step, states[i], name) })
  })
  const last = states[states.length - 1]
  frames.push({
    stateIndex: states.length - 1,
    step: null,
    decision: null,
    text: last.result ? describeResult(last.result, name) : '牌譜到這裡為止（這一局還沒打完）',
  })
  return frames
}
