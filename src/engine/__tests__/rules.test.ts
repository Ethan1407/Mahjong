import { describe, expect, it } from 'vitest'
import { isWinningHand } from '../hand'
import { DEFAULT_TAI, RULE_PRESETS, TAI_INFO, diffTai, matchPreset, resolveTai } from '../rules'
import { computePayments, scoreHand, taiTable, winOptionsOf, type RuleConfig, type WinContext } from '../scoring'
import { parseTiles, toCounts } from '../tiles'

const t = (s: string) => parseTiles(s)[0]
const ctx = (concealed: string, win: string, extra: Partial<WinContext> = {}): WinContext => ({
  melds: [],
  selfDrawn: false,
  flowers: [],
  seatWind: 0,
  roundWind: 0,
  ...extra,
  concealed: parseTiles(concealed),
  winningTile: t(win),
})
const rules = (tai: RuleConfig['tai']): RuleConfig => ({ base: 100, perTai: 20, tai })
const names = (r: ReturnType<typeof scoreHand>) => r.items.map((i) => i.name)

describe('台數設定', () => {
  it('每個台型都有預設值與名稱', () => {
    expect(TAI_INFO.map((i) => i.key).sort()).toEqual(Object.keys(DEFAULT_TAI).sort())
  })

  it('修正不合法的數字', () => {
    const r = resolveTai({ menqing: -3, pinghu: 2.6, straight: 1000, allPungs: Number.NaN })
    expect(r.menqing).toBe(0)
    expect(r.pinghu).toBe(3)
    expect(r.straight).toBe(99)
    expect(r.allPungs).toBe(DEFAULT_TAI.allPungs)
  })

  it('只記下和預設不同的台型，並認得家規', () => {
    expect(diffTai({ ...DEFAULT_TAI, straight: 0 })).toEqual({ straight: 0 })
    expect(matchPreset({})?.id).toBe('default')
    expect(matchPreset({ straight: 0 })?.id).toBe('classic')
    expect(matchPreset({ straight: 3 })).toBeNull()
    for (const p of RULE_PRESETS) expect(matchPreset(p.tai)?.id).toBe(p.id)
  })

  it('改台數會改變計分', () => {
    const hand = ctx('123m 456m 678p 234p 678s 55p', '8s')
    expect(scoreHand(hand).tai).toBe(3) // 平胡 2 + 門清 1
    expect(scoreHand(hand, rules({ pinghu: 5 })).tai).toBe(6)
    const off = scoreHand(hand, rules({ pinghu: 0 }))
    expect(names(off)).toEqual(['門清'])
  })

  it('門清自摸設 0：改算門清＋自摸', () => {
    const hand = ctx('123m 456m 678p 234p 678s 55p', '8s', { selfDrawn: true })
    expect(names(scoreHand(hand, rules({ menqingTsumo: 0 }))).sort()).toEqual(['自摸', '門清'].sort())
  })

  it('大的台型設 0 時改算小的', () => {
    const dragons = ctx('555z 666z 777z 123m 456m 99p', '9p')
    expect(names(scoreHand(dragons))).toContain('大三元')
    const fallback = names(scoreHand(dragons, rules({ bigDragons: 0 })))
    expect(fallback).not.toContain('大三元')
    expect(fallback.filter((n) => n.startsWith('三元刻'))).toHaveLength(3)

    const concealed = ctx('111m 222p 333s 444m 789p 55s', '5s', { selfDrawn: true })
    expect(names(scoreHand(concealed))).toContain('四暗刻')
    expect(names(scoreHand(concealed, rules({ fourConcealed: 0 })))).toContain('三暗刻')
  })

  it('嚦咕嚦咕設 0：不承認這個牌型', () => {
    const counts = toCounts(parseTiles('1122m 3344p 5566s 77z 111z'))
    const off = rules({ liguligu: 0 })
    expect(isWinningHand(counts, 0, winOptionsOf(off))).toBe(false)
    expect(scoreHand(ctx('1122m 3344p 5566s 77z 111z', '7z'), off).valid).toBe(false)
  })

  it('舊版設定（allowLiguLigu、straightTai）照樣認得', () => {
    expect(taiTable({ base: 100, perTai: 20, allowLiguLigu: false }).liguligu).toBe(0)
    expect(taiTable({ base: 100, perTai: 20, straightTai: 0 }).straight).toBe(0)
  })

  it('莊家與連莊台數可調', () => {
    const input = { winner: 1, discarder: 0, dealer: 0, dealerStreak: 2, handTai: 3 }
    expect(computePayments(input).payments[0].dealerTai).toBe(1 + 2 * 2)
    const r = computePayments(input, rules({ dealer: 2, streak: 1 }))
    expect(r.payments[0].dealerTai).toBe(2 + 1 * 2)
    expect(r.payments[0].amount).toBe(100 + (3 + 4) * 20)
  })
})
