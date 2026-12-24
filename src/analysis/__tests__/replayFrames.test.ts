import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { applyAction, efficiencyBot, playOutRound, randomBot, recordOf, replayRound, startRound } from '../../game'
import { stackedRound, tile } from '../../game/__tests__/helpers'
import { buildFrames, describeStep } from '../replayFrames'
import { reviewRound } from '../review'

const NAMES = ['你', '下家', '對家', '上家']
const name = (s: number) => NAMES[s]

describe('復盤畫面的逐手格', () => {
  const s = playOutRound(startRound({ seed: 31, dealer: 0, dealerStreak: 0, roundWind: 0 }), [randomBot, efficiencyBot, efficiencyBot, efficiencyBot], createRng(31))
  const record = recordOf(s)
  const states = replayRound(record)
  const review = reviewRound(record, 0, name)
  const frames = buildFrames(states, review, name)

  it('跳過「過」（要檢查的「不喊」、放過胡牌除外），最後一格是結果', () => {
    const passes = record.steps.filter((st) => st.type === 'action' && st.action.type === 'pass').length
    const passWins = review.decisions.filter((d) => d.action.type === 'pass').length
    expect(frames).toHaveLength(record.steps.length - passes + passWins + 1)
    const last = frames[frames.length - 1]
    expect(last.step).toBeNull()
    expect(last.stateIndex).toBe(record.steps.length)
  })

  it('每一個被檢查的決定都有一格，而且顯示的是做決定之前的局面', () => {
    const withDecision = frames.filter((f) => f.decision)
    expect(withDecision.map((f) => f.decision!.stepIndex)).toEqual(review.decisions.map((d) => d.stepIndex))
    for (const f of withDecision) {
      expect(f.stateIndex).toBe(f.decision!.stepIndex)
      const st = states[f.stateIndex]
      if (f.decision!.kind === 'discard') expect(st.phase === 'discard' && st.turn === 0).toBe(true)
    }
  })
})

describe('每一步的說明', () => {
  it('打牌、吃、碰都說出是哪張牌', () => {
    const hands = [
      '3m 456m 789m 123p 456p 789p 5z',
      '124m 111s 222s 333s 444s 6z',
      '33m 555s 666s 777s 888s 17z',
      '12m 999p 999s 111z 222z 34z',
    ]
    const s = stackedRound({ hands, front: '1z 1z' })
    const discard = { type: 'action' as const, action: { type: 'discard' as const, seat: 0, tile: tile('3m') } }
    expect(describeStep(discard, s, name)).toBe('你打出三萬')
    const after = applyAction(s, discard.action)
    expect(describeStep({ type: 'action', action: { type: 'pung', seat: 2 } }, after, name)).toBe('對家碰三萬')
    expect(describeStep({ type: 'action', action: { type: 'chow', seat: 1, tiles: [tile('1m'), tile('2m')] } }, after, name)).toBe('下家吃三萬（用一萬二萬）')
    expect(describeStep({ type: 'double', by: 0, factor: 2 }, s, name)).toBe('你把台數加倍 ×2')
  })
})
