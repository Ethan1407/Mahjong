import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { standaloneRiichiView } from '../../recognize/riichiHand'
import {
  HARD_TWEAKS,
  HARD_V1_TWEAKS,
  SANMA_RULES,
  applyRiichiAction,
  chooseClaim,
  getRiichiView,
  kindOf,
  parseRiichi,
  playOutRiichiMatch,
  riichiBot,
  riichiHardBot,
  riichiTileSet,
  sameRAction,
  startRiichiRound,
  type RBot,
  type RView,
  type Tile,
} from '..'

const p = parseRiichi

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

  it('門前兩向聽：不為了斷么吃牌（第一版會吃）', () => {
    const pool = riichiTileSet(3)
    const take = (t: Tile) => pool.splice(pool.indexOf(t), 1)[0]
    const mine = p('234m 56m 45p 6s 8s 22s 77p').map(take)
    const draw = take(p('3p')[0])
    const others = [pool.splice(0, 13), pool.splice(0, 13), pool.splice(0, 13)]
    const wall: Tile[] = []
    for (let i = 0; i < 13; i++) wall.push(others[0][i], mine[i], others[1][i], others[2][i])
    wall.push(draw, ...pool)
    let s = startRiichiRound({ seed: 1, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000], wallTiles: wall })
    s = applyRiichiAction(s, { type: 'discard', seat: 0, tile: draw })
    const v = getRiichiView(s, 1)
    expect(v.legal.some((a) => a.type === 'chi')).toBe(true)
    expect(chooseClaim(v, 'hard').type).toBe('pass')
    expect(chooseClaim(v, 'hard', HARD_V1_TWEAKS).type).toBe('chi')
  })

  it('有人立直、牌山剩不多時也照樣追立（第一版改默聽）', () => {
    const v = { ...tenpaiChoice(false), wallLeft: 5 }
    v.seats = v.seats.map((st, i) => (i === 1 ? { ...st, riichi: 1, riichiIndex: 0 } : st))
    const now = riichiBot('hard')(v, createRng(1))
    expect(now.type === 'discard' && !!now.riichi).toBe(true)
    const old = riichiHardBot(HARD_V1_TWEAKS)(v, createRng(1))
    expect(old.type === 'discard' && !!old.riichi).toBe(false)
  })
})
