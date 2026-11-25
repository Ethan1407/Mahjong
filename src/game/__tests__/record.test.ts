import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { efficiencyBot, randomBot } from '../bots'
import { playOutMatch, playOutRound } from '../match'
import { decodeRecord, encodeRecord, recordOf, replayRound } from '../record'
import { doubleStakes, startRound } from '../round'

const bots = [efficiencyBot, randomBot, efficiencyBot, randomBot]

describe('牌譜與重播', () => {
  it('每一局的牌譜都能重播出一模一樣的過程與結果', () => {
    const m = playOutMatch({ seed: 2026, winds: 1, firstDealer: 0 }, bots)
    expect(m.history.length).toBeGreaterThan(0)
    for (const h of m.history) {
      const states = replayRound(decodeRecord(encodeRecord(h.record)))
      const last = states[states.length - 1]
      expect(states).toHaveLength(h.record.steps.length + 1)
      expect(last.phase).toBe('ended')
      expect(last.result).toEqual(h.result)
      expect(last.steps).toEqual(h.record.steps)
    }
  })

  it('重播的每一步都和實際打的時候相同（包含台數加倍）', () => {
    let s = startRound({ seed: 77, dealer: 1, dealerStreak: 2, roundWind: 1 })
    s = doubleStakes(s, 0, 3)
    s = playOutRound(s, bots, createRng(77))
    const states = replayRound(recordOf(s))
    const last = states[states.length - 1]
    expect(states[1].doubled).toEqual({ by: 0, fromPerTai: s.doubled!.fromPerTai, factor: 3 })
    expect(last.log).toEqual(s.log)
    expect(last.players.map((p) => p.hand)).toEqual(s.players.map((p) => p.hand))
    expect(last.rules).toEqual(s.rules)
    expect(last.result).toEqual(s.result)
  })

  it('被改過的牌譜重播時會指出是第幾步出錯', () => {
    const s = playOutRound(startRound({ seed: 5, dealer: 0, dealerStreak: 0, roundWind: 0 }), bots, createRng(5))
    const record = recordOf(s)
    const steps = [...record.steps]
    const i = steps.findIndex((st) => st.type === 'action' && st.action.type === 'discard')
    steps[i] = { type: 'action', action: { type: 'discard', seat: 3, tile: 0 } }
    expect(() => replayRound({ ...record, steps })).toThrow(`牌譜第 ${i + 1} 步`)
  })

  it('讀不懂的牌譜會被拒絕', () => {
    expect(() => decodeRecord('{"version":99,"config":{},"steps":[]}')).toThrow('版本')
    expect(() => decodeRecord('{"steps":1}')).toThrow('格式')
  })
})
