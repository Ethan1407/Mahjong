import { describe, expect, it } from 'vitest'
import {
  RIICHI_HARD_LIKE,
  SANMA_RULES,
  finalPoints,
  playOutRiichiMatch,
  riichiBot,
  riichiLearnedBot,
  riichiLearnedWeights,
  sameRAction,
  type RBot,
  type RiichiLearnedWeights,
} from '..'

/** 包一層：每個動作都必須在合法動作裡。 */
const checked =
  (bot: RBot, bad: string[]): RBot =>
  (v, rng) => {
    const a = bot(v, rng)
    if (!v.legal.some((x) => sameRAction(x, a))) bad.push(JSON.stringify(a))
    return a
  }

describe('日麻自我對打學出來的機器人', () => {
  it('四麻：只做合法的動作、半莊打得完', () => {
    const bad: string[] = []
    const me = checked(riichiLearnedBot(riichiLearnedWeights(4)), bad)
    for (let seed = 1; seed <= 4; seed++) {
      const m = playOutRiichiMatch({ seed }, [me, riichiBot('hard'), me, riichiBot('normal')])
      expect(m.finished).toBe(true)
      expect(Math.abs(finalPoints(m).reduce((a, b) => a + b, 0))).toBeLessThan(0.01)
    }
    expect(bad).toEqual([])
  }, 60000)

  it('三麻：只做合法的動作、半莊打得完', () => {
    const bad: string[] = []
    const me = checked(riichiLearnedBot(riichiLearnedWeights(3)), bad)
    for (let seed = 1; seed <= 4; seed++) {
      const m = playOutRiichiMatch({ seed, rules: SANMA_RULES }, [me, riichiBot('hard'), me])
      expect(m.finished).toBe(true)
    }
    expect(bad).toEqual([])
  }, 60000)

  it('極端的權重也只做合法的動作（一律棄、從不立直）', () => {
    const bad: string[] = []
    const w: RiichiLearnedWeights = { ...RIICHI_HARD_LIKE, riskCalm: 5000, riskFolding: 6000, pushHan: 13, farPushHan: 99, riichiWall: 70, dealerRisk: -200 }
    const me = checked(riichiLearnedBot(w), bad)
    const m = playOutRiichiMatch({ seed: 7 }, [me, me, me, me])
    expect(m.finished).toBe(true)
    expect(bad).toEqual([])
  }, 60000)

  it('沒訓練過的那一組用起點權重', () => {
    const w = riichiLearnedWeights(4)
    for (const k of Object.keys(RIICHI_HARD_LIKE) as (keyof RiichiLearnedWeights)[]) expect(typeof w[k]).toBe('number')
  })
})
