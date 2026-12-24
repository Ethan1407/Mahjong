import { describe, expect, it } from 'vitest'
import { createRng, shuffle } from '../../engine'
import {
  applyRiichiAction,
  decodeRiichiRecord,
  getRiichiView,
  parseRiichi as p,
  playOutRiichiRound,
  replayRiichiRound,
  reviewRiichiRound,
  riichiBot,
  riichiClaimAdvice,
  riichiRecordOf,
  riichiSeatsToAct,
  riichiTileSet,
  startRiichiRound,
  type RRoundConfig,
  type RRoundState,
  type Tile,
} from '..'

function stackedWall(hands: (Tile[] | null)[], draws: Tile[]): Tile[] {
  const pool = riichiTileSet(3)
  const take = (t: Tile) => pool.splice(pool.indexOf(t), 1)[0]
  const fixed = hands.map((h) => (h ? h.map(take) : null))
  const drawn = draws.map(take)
  const rest = shuffle(pool, createRng(5))
  const hs = fixed.map((h) => h ?? rest.splice(0, 13))
  const out: Tile[] = []
  for (let i = 0; i < 13; i++) for (let k = 0; k < 4; k++) out.push(hs[k][i])
  return [...out, ...drawn, ...rest]
}

const cfg = (wallTiles: Tile[]): RRoundConfig => ({ seed: 1, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000], wallTiles })
const passOthers = (s: RRoundState) => {
  while (s.phase === 'claim') s = applyRiichiAction(s, { type: 'pass', seat: riichiSeatsToAct(s)[0] })
  return s
}

describe('日麻復盤', () => {
  it('能榮和卻過：大失誤', () => {
    let s = startRiichiRound(cfg(stackedWall([null, p('234m 567m 345p 34s 99p'), null, null], p('5s'))))
    s = applyRiichiAction(s, { type: 'discard', seat: 0, tile: p('5s')[0] })
    s = applyRiichiAction(s, { type: 'pass', seat: 1 })
    s = passOthers(s)
    const review = reviewRiichiRound(riichiRecordOf(s), 1)
    const d = review.decisions.find((x) => x.kind === 'claim')!
    expect(d.severity).toBe('major')
    expect(d.issues[0].code).toBe('missed-win')
  })

  it('吃了以後沒有役：大失誤，建議也是不喊', () => {
    let s = startRiichiRound(cfg(stackedWall([null, p('123m 456m 78p 23s 99s 1z'), null, null], p('9p'))))
    s = applyRiichiAction(s, { type: 'discard', seat: 0, tile: p('9p')[0] })
    const advice = riichiClaimAdvice(getRiichiView(s, 1))!
    const chi = advice.options.find((o) => o.action.type === 'chi')!
    expect(chi.yaku).toEqual([])
    expect(advice.options[advice.recommended].action.type).toBe('pass')
    s = applyRiichiAction(s, chi.action)
    s = passOthers(s)
    const review = reviewRiichiRound(riichiRecordOf(s), 1)
    expect(review.decisions[0].issues.map((i) => i.code)).toContain('no-yaku-call')
  })

  it('聽牌沒役又不立直：中失誤', () => {
    // 莊家門前聽牌但沒有役（雀頭是自風東：不是平和；有 1、9：不是斷么九）
    const s0 = startRiichiRound(cfg(stackedWall([p('123m 456m 789p 13s 11z'), null, null, null], p('5z'))))
    const s = passOthers(applyRiichiAction(s0, { type: 'discard', seat: 0, tile: p('5z')[0] }))
    const review = reviewRiichiRound(riichiRecordOf(s), 0)
    expect(review.decisions[0].issues.map((i) => i.code)).toContain('missed-riichi')
  })

  it('機器人打的局可以重播和復盤，牌譜可以存成 JSON 再讀回來', () => {
    const bots = [riichiBot('hard'), riichiBot('normal'), riichiBot('easy'), riichiBot('normal')]
    for (let seed = 1; seed <= 15; seed++) {
      const s = playOutRiichiRound(startRiichiRound({ ...cfg(undefined as never), wallTiles: undefined, seed }), bots, createRng(seed))
      const record = decodeRiichiRecord(JSON.parse(JSON.stringify(riichiRecordOf(s))))
      const states = replayRiichiRound(record)
      expect(states[states.length - 1].scores).toEqual(s.scores)
      const review = reviewRiichiRound(record, 0)
      // 困難機器人的決定大多和建議一樣
      const bad = review.decisions.filter((d) => d.severity === 'major').length
      expect(bad).toBeLessThanOrEqual(Math.max(2, review.decisions.length * 0.2))
    }
  })

  it('不合法的牌譜讀不進來', () => {
    expect(() => decodeRiichiRecord({ variant: 'riichi', version: 1, config: { seed: -1 }, steps: [] })).toThrow()
    expect(() => decodeRiichiRecord({ version: 1, config: {}, steps: [] })).toThrow()
  })
})
