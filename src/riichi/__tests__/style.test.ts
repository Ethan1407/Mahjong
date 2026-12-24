import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import {
  analyzeRiichiStyle,
  MIN_RIICHI_STYLE_HANDS,
  playOutRiichiRound,
  riichiBot,
  riichiRecordOf,
  riichiSeatStylesOf,
  rrate,
  SANMA_RULES,
  startRiichiRound,
  type RBot,
  type RiichiRules,
  type RRoundRecord,
} from '..'

function rounds(count: number, bots: RBot[], rules: Partial<RiichiRules> = {}): RRoundRecord[] {
  const n = bots.length
  return [...Array(count).keys()].map((i) => {
    const seed = 100 + i
    const s = playOutRiichiRound(
      startRiichiRound({ seed, dealer: i % n, roundWind: 0, handIndex: i % n, honba: 0, kyoutaku: 0, scores: new Array(n).fill(rules.startPoints ?? 25000), rules }),
      bots,
      createRng(seed),
    )
    return riichiRecordOf(s)
  })
}

describe('日麻的玩家風格分析', () => {
  it('每一局的數據和結果對得上', () => {
    for (const rec of rounds(30, [0, 1, 2, 3].map(() => riichiBot('normal')))) {
      const seats = riichiSeatStylesOf(rec)
      expect(seats).toHaveLength(4)
      for (const s of seats) {
        expect(s.hands).toBe(1)
        expect(s.pushes).toBeLessThanOrEqual(s.pressured)
        expect(s.farPushes).toBeLessThanOrEqual(s.pushes)
        expect(s.riichi).toBeLessThanOrEqual(1)
        expect(s.openHands).toBe(s.calls > 0 ? 1 : 0)
        if (s.wins === 0) expect(s.winPoints).toBe(0)
        else expect(s.winPoints).toBeGreaterThanOrEqual(1000)
      }
      const wins = seats.reduce((a, s) => a + s.wins, 0)
      const tsumo = seats.reduce((a, s) => a + s.tsumo, 0)
      const dealIns = seats.reduce((a, s) => a + s.dealIns, 0)
      // 一炮雙響時兩家和了、一家放銃
      if (wins > 0) expect(tsumo + dealIns).toBeGreaterThanOrEqual(1)
      expect(tsumo).toBeLessThanOrEqual(1)
    }
  })

  it('三麻也能分析', () => {
    const recs = rounds(8, [0, 1, 2].map(() => riichiBot('normal')), SANMA_RULES)
    expect(riichiSeatStylesOf(recs[0])).toHaveLength(3)
    expect(analyzeRiichiStyle(recs)?.hands).toBe(8)
  })

  it(`少於 ${MIN_RIICHI_STYLE_HANDS} 局不給結論`, () => {
    expect(analyzeRiichiStyle(rounds(MIN_RIICHI_STYLE_HANDS - 1, [0, 1, 2, 3].map(() => riichiBot('normal'))))).toBeNull()
  })

  it('不防守的簡單機器人坐在你的位置：有人立直時打危險牌比較多，被判成偏進攻型', () => {
    const recs = rounds(80, [riichiBot('easy'), riichiBot('hard'), riichiBot('hard'), riichiBot('hard')])
    const report = analyzeRiichiStyle(recs)!
    expect(report.lowSample).toBe(false)
    expect(rrate(report.me.pushes, report.me.pressured)).toBeGreaterThan(rrate(report.bots.pushes, report.bots.pressured) + 0.1)
    expect(report.traits.map((t) => t.label)).toContain('偏進攻型')
  }, 60000)

  it('壞掉的牌譜跳過，不會讓整個分析失敗', () => {
    const recs = rounds(6, [0, 1, 2, 3].map(() => riichiBot('normal')))
    const broken = { ...recs[0], steps: [{ type: 'discard', seat: 3, tile: 0 }] } as unknown as RRoundRecord
    expect(analyzeRiichiStyle([broken, ...recs])?.hands).toBe(6)
  })
})
