import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { standaloneRiichiView } from '../../recognize/riichiHand'
import { HARD_TWEAKS, HARD_V1_TWEAKS, SANMA_RULES, kindOf, parseRiichi, playOutRiichiMatch, riichiBot, riichiHardBot, sameRAction, type RBot, type RView } from '..'

/** 門前 14 張：打 6s 聽 2s5s（兩面 8 張），打 3s 聽 5s 崁張（4 張）。 */
function tenpaiChoice(furiten2s: boolean): RView {
  const v = standaloneRiichiView({ hand: parseRiichi('123m 456m 789p 11z 346s'), melds: [], doraIndicators: [], kita: [], seatWind: 1, roundWind: 0, players: 4 })
  if (furiten2s) {
    const me = v.seats[0]
    v.seats[0] = { ...me, river: [{ tile: parseRiichi('2s')[0], claimed: false, riichi: false, tsumogiri: false }] }
  }
  return v
}

const discardKind = (bot: RBot, v: RView) => {
  const a = bot(v, createRng(1))
  if (a.type !== 'discard') throw new Error(`不是打牌：${a.type}`)
  return kindOf(a.tile)
}

describe('困難機器人第二版', () => {
  it('選聽牌：一般時候聽張數多的兩面', () => {
    expect(discardKind(riichiBot('hard'), tenpaiChoice(false))).toBe(kindOf(parseRiichi('6s')[0]))
  })

  it('選聽牌：兩面那一邊自己打過（振聽）時，改聽崁張；第一版還是聽振聽的兩面', () => {
    expect(discardKind(riichiBot('hard'), tenpaiChoice(true))).toBe(kindOf(parseRiichi('3s')[0]))
    expect(discardKind(riichiHardBot(HARD_V1_TWEAKS), tenpaiChoice(true))).toBe(kindOf(parseRiichi('6s')[0]))
  })

  it('各種開關組合都只做合法的動作（四麻、三麻）', () => {
    const bad: string[] = []
    const check =
      (bot: RBot): RBot =>
      (v, rng) => {
        const a = bot(v, rng)
        if (!v.legal.some((x) => sameRAction(x, a))) bad.push(JSON.stringify(a))
        return a
      }
    const all = check(riichiHardBot(Object.fromEntries(Object.keys(HARD_TWEAKS).map((k) => [k, true])) as unknown as typeof HARD_TWEAKS))
    const v1 = check(riichiHardBot(HARD_V1_TWEAKS))
    const hard = check(riichiBot('hard'))
    for (let seed = 1; seed <= 2; seed++) {
      expect(playOutRiichiMatch({ seed }, [all, v1, hard, all]).finished).toBe(true)
      expect(playOutRiichiMatch({ seed, rules: SANMA_RULES }, [all, hard, v1]).finished).toBe(true)
    }
    expect(bad).toEqual([])
  }, 120000)
})
