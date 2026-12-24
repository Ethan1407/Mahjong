import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import {
  agariPayments,
  applyRiichiAction,
  getRiichiView,
  gradeRiichiDiscard,
  kindOf,
  parseRiichi as p,
  riichiAdvice,
  riichiBot,
  riichiLegalActions,
  riichiSeatsToAct,
  startRiichiRound,
  type RAction,
  type RRoundState,
  type RiichiRules,
} from '..'

const k = (s: string) => kindOf(p(s)[0])

describe('包牌的付款', () => {
  const base = { winner: 1, dealer: 0, honba: 1, kyoutaku: 0 }

  it('自摸：負責的人一個人付全部（含本場）', () => {
    const d = agariPayments({ ...base, base: 8000, loser: null, pao: [{ seat: 2, base: 8000 }] })
    expect(d).toEqual([0, 32300, -32300, 0])
  })

  it('別人放銃：負責的人和放銃者各付一半，本場由放銃者付', () => {
    const d = agariPayments({ ...base, base: 8000, loser: 3, pao: [{ seat: 2, base: 8000 }] })
    expect(d).toEqual([0, 32300, -16000, -16300])
  })

  it('負責的人自己放銃：他全付', () => {
    const d = agariPayments({ ...base, base: 8000, loser: 2, pao: [{ seat: 2, base: 8000 }] })
    expect(d).toEqual([0, 32300, -32300, 0])
  })

  it('複合役滿：只有包牌的那一份由負責的人付，其他照平常付', () => {
    // 大三元＋字一色自摸（閒家）：字一色那份照自摸付（莊 16000、閒 8000），大三元那份 32000 由座位 2 付
    const d = agariPayments({ ...base, honba: 0, base: 16000, loser: null, pao: [{ seat: 2, base: 8000 }] })
    expect(d).toEqual([-16000, 64000, -40000, -8000])
  })

  it('莊家和了、三麻也一樣', () => {
    expect(agariPayments({ winner: 0, dealer: 0, honba: 0, kyoutaku: 0, base: 8000, loser: null, players: 3, honbaPoints: 1000, pao: [{ seat: 1, base: 8000 }] })).toEqual([48000, -48000, 0])
  })

  it('沒有包牌時和原本一樣', () => {
    const a = agariPayments({ ...base, base: 2000, loser: null })
    const b = agariPayments({ ...base, base: 2000, loser: null, pao: [] })
    expect(a).toEqual(b)
    expect(a).toEqual([-4100, 8300, -2100, -2100])
  })
})

/**
 * 座位 1 已經碰了中、發，手上有兩張白；莊家（座位 0）手上有一張白。
 * draws：之後依序摸到的牌（座位 1 碰白之後由座位 2 開始摸）。
 */
function paoSetup(draws: string, rules: Partial<RiichiRules> = {}): RRoundState {
  const s = startRiichiRound({ seed: 3, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000], rules })
  s.players[0].hand = p('7z 1p 2p 3p 4p 5p 6p 7p 8p 9p 1s 2s 3s 4s')
  s.players[1].hand = p('7z 7z 2m 3m 9p 9p 1s')
  s.players[1].melds = [
    { type: 'pon', tiles: p('5z 5z 5z'), from: 0, called: p('5z')[0] },
    { type: 'pon', tiles: p('6z 6z 6z'), from: 3, called: p('6z')[0] },
  ]
  // 其他人的牌換成不會吃碰的
  s.players[2].hand = p('1z 1z 2z 3z 4z 9m 9m 8s 8s 6s 6s 1m 1m')
  s.players[3].hand = p('2z 2z 3z 4z 4z 9s 9s 8m 8m 7m 7m 5s 5s')
  s.live = [...p(draws), ...s.live]
  return s
}

/** 鳴牌階段：座位 1 能碰就碰，其他人都不喊。 */
function respond(s: RRoundState, want?: RAction['type']): RRoundState {
  while (s.phase === 'claim') {
    const seat = riichiSeatsToAct(s)[0]
    const legal = riichiLegalActions(s, seat)
    const a = (want && legal.find((x) => x.type === want && x.seat === 1)) || legal.find((x) => x.type === 'pass')!
    s = applyRiichiAction(s, a)
  }
  return s
}

const discard = (s: RRoundState, seat: number, tile: string) => applyRiichiAction(s, { type: 'discard', seat, tile: p(tile)[0] })

describe('包牌的判定', () => {
  it('碰了第三組三元牌：打出的人負責；別人放銃時兩人各付一半', () => {
    let s = paoSetup('4m')
    s = respond(discard(s, 0, '7z'), 'pon')
    expect(s.players[1].pao).toEqual([{ yaku: '大三元', seat: 0 }])
    s = respond(discard(s, 1, '1s'))
    // 座位 2 摸到 4m 打出，座位 1 榮和大三元
    s = discard(s, 2, '4m')
    s = applyRiichiAction(s, { type: 'ron', seat: 1 })
    while (s.phase === 'claim') s = applyRiichiAction(s, riichiLegalActions(s, riichiSeatsToAct(s)[0]).find((a) => a.type === 'pass' || a.type === 'ron')!)
    const r = s.result!
    expect(r.type).toBe('agari')
    if (r.type !== 'agari') return
    expect(r.wins[0].pao).toEqual([{ yaku: '大三元', seat: 0 }])
    expect(r.deltas).toEqual([-16000, 32000, -16000, 0])
  })

  it('包牌後自摸：負責的人全付', () => {
    let s = paoSetup('1z 9s 3z 4m')
    s = respond(discard(s, 0, '7z'), 'pon')
    s = respond(discard(s, 1, '1s'))
    s = respond(discard(s, 2, '1z'))
    s = respond(discard(s, 3, '9s'))
    s = respond(discard(s, 0, '3z'))
    s = applyRiichiAction(s, { type: 'tsumo', seat: 1 })
    const r = s.result!
    expect(r.type === 'agari' && r.deltas).toEqual([-32000, 32000, 0, 0])
  })

  it('規則關掉包牌：照平常付', () => {
    let s = paoSetup('1z 9s 3z 4m', { pao: false })
    s = respond(discard(s, 0, '7z'), 'pon')
    expect(s.players[1].pao).toEqual([])
    s = respond(discard(s, 1, '1s'))
    s = respond(discard(s, 2, '1z'))
    s = respond(discard(s, 3, '9s'))
    s = respond(discard(s, 0, '3z'))
    s = applyRiichiAction(s, { type: 'tsumo', seat: 1 })
    const r = s.result!
    expect(r.type === 'agari' && r.deltas).toEqual([-16000, 32000, -8000, -8000])
  })
})

describe('避免包牌', () => {
  it('打牌建議：同樣聽牌時不打白，也會提醒', () => {
    const v = getRiichiView(paoSetup(''), 0)
    const a = riichiAdvice(v)!
    const haku = a.options.find((o) => o.kind === k('7z'))!
    expect(haku.paoSeat).toBe(1)
    expect(a.recommended).not.toBe(k('7z'))
    expect(a.reason).toContain('包牌')
    // 硬打白：復盤記一條「打出會被包牌的牌」
    const g = gradeRiichiDiscard(a, { type: 'discard', seat: 0, tile: p('7z')[0] }, null, v)
    expect(g.issues.some((i) => i.code === 'pao-risk')).toBe(true)
  })

  it('普通、困難的機器人不打白', () => {
    const v = getRiichiView(paoSetup(''), 0)
    for (const level of ['normal', 'hard'] as const) {
      const a = riichiBot(level)(v, createRng(1))
      expect(a.type === 'discard' && kindOf(a.tile)).not.toBe(k('7z'))
    }
  })
})
