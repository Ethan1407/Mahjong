import { describe, expect, it } from 'vitest'
import { botFor } from '../ai'
import { createRng } from '../engine'
import { playOutRound, recordOf, startRound, type Bot, type RoundRecord } from '../game'
import { analyzeStyle, seatStylesOf } from '../style'

function records(seat0: Bot, n: number, seed: number): RoundRecord[] {
  const hard = botFor('hard')
  return Array.from({ length: n }, (_, i) => {
    const s = playOutRound(startRound({ seed: seed + i, dealer: i % 4, dealerStreak: 0, roundWind: 0 }), [seat0, hard, hard, hard], createRng(seed + i))
    return recordOf(s)
  })
}

describe('玩家風格分析', { timeout: 60_000 }, () => {
  it('一局的數據和結果一致', () => {
    for (const rec of records(botFor('hard'), 6, 300)) {
      const seats = seatStylesOf(rec)
      expect(seats.reduce((a, s) => a + s.wins, 0)).toBeLessThanOrEqual(1)
      expect(seats.reduce((a, s) => a + s.dealIns, 0)).toBeLessThanOrEqual(1)
      for (const s of seats) expect(s.pushes).toBeLessThanOrEqual(s.pressured)
    }
  })

  it('樣本太少時不給結論', () => {
    expect(analyzeStyle(records(botFor('hard'), 3, 1))).toBeNull()
  })

  it('完全不防守的玩家會被看出是進攻型（或放槍偏多）', () => {
    // 簡單機器人只看牌效、不防守（差距要超過用局數估計的誤差，所以要打夠多局）
    const report = analyzeStyle(records(botFor('easy'), 100, 5000))!
    expect(report.hands).toBe(100)
    expect(report.me.pushes / report.me.pressured).toBeGreaterThan(report.bots.pushes / report.bots.pressured)
    expect(report.traits.map((t) => t.label)).toEqual(expect.arrayContaining([expect.stringMatching(/進攻|放槍偏多|硬拚/)]))
  })

  it('同樣強度的玩家不會被下攻守的結論（局數少時的差距只算待觀察）', () => {
    const report = analyzeStyle(records(botFor('hard'), 40, 8000))!
    const labels = report.traits.map((t) => t.label)
    expect(labels.some((l) => /進攻|防守型|放槍偏多|硬拚/.test(l))).toBe(false)
    expect(report.me.pressuredHands).toBeLessThanOrEqual(report.me.hands)
  })
})
