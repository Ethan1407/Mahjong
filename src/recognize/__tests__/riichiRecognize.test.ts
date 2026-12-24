import { describe, expect, it } from 'vitest'
import { kindOf, parseRiichi as p, sortHand } from '../../riichi'
import { analyzeRiichiHand } from '../riichiHand'
import {
  RIICHI_TILE_CODES,
  RiichiRecognizeError,
  checkRiichiHand,
  formatRiichiMelds,
  formatRiichiTiles,
  meldFromTiles,
  tryParseRiichi,
  tryParseRiichiMelds,
  validateRiichiRecognized,
} from '../riichiParse'

const codes = (s: string) => p(s).map((t) => RIICHI_TILE_CODES[t])
const base = { found: true, melds: [], kita: [], doraIndicators: [], seatWind: '東', roundWind: '東', uncertain: [] }

describe('日麻截圖辨識結果的檢查', () => {
  it('牌的代號和簡寫互相對得起來（含赤五）', () => {
    expect(RIICHI_TILE_CODES).toHaveLength(37)
    const tiles = p('123m 0m 406p 789s 0s 1234567z')
    expect(tryParseRiichi(formatRiichiTiles(tiles))).toEqual(sortHand(tiles))
    expect(formatRiichiTiles(tiles)).toBe('1230m 406p 0789s 1234567z')
    expect(formatRiichiTiles(p('5m0m'))).toBe('50m')
  })

  it('整理合法的辨識結果：副露分成吃碰槓、暗槓、寶牌指示牌、自風場風', () => {
    const r = validateRiichiRecognized({
      ...base,
      hand: codes('321m 406p 78s'),
      melds: [
        { tiles: codes('555z'), concealed: false },
        { tiles: codes('9999s'), concealed: true },
      ],
      doraIndicators: codes('3p'),
      seatWind: '南',
      roundWind: '東',
    })
    expect(r.hand).toEqual(p('123m 406p 78s').sort((a, b) => kindOf(a) - kindOf(b) || a - b))
    expect(r.melds.map((m) => m.type)).toEqual(['pon', 'ankan'])
    expect(r.doraIndicators).toEqual(p('3p'))
    expect(r.seatWind).toBe(1)
    expect(r.roundWind).toBe(0)
    expect(r.warnings).toEqual([])
    expect(formatRiichiMelds(r.melds)).toBe('555z，暗9999s')
  })

  it('不合理的地方會提醒使用者確認', () => {
    const r = validateRiichiRecognized({
      ...base,
      hand: [...codes('11111m 23m'), 'xx'],
      melds: [{ tiles: codes('13m'), concealed: false }],
      seatWind: '不明',
      uncertain: ['最右邊那張可能是六條'],
    })
    const text = r.warnings.join('\n')
    expect(text).toContain('六條')
    expect(text).toContain('看不懂的牌')
    expect(text).toContain('不成組')
    expect(text).toContain('1m 有 5 張')
    expect(text).toContain('自風')
    expect(r.seatWind).toBeNull()
  })

  it('三麻：看到二到八萬、拔北的牌會提醒', () => {
    const r = validateRiichiRecognized({ ...base, hand: codes('19m 19p 19s 1234567z 5m'), kita: codes('4z') }, 3)
    expect(r.kita).toEqual(p('4z'))
    expect(r.warnings.join()).toContain('三人麻將沒有二到八萬')
  })

  it('找不到手牌時直接回報錯誤', () => {
    expect(() => validateRiichiRecognized({ ...base, found: false, hand: [] })).toThrow(RiichiRecognizeError)
  })

  it('副露的種類和輸入框格式', () => {
    expect(meldFromTiles(p('345p'))?.type).toBe('chi')
    expect(meldFromTiles(p('8m9m1p'))).toBeNull()
    expect(meldFromTiles(p('7777z'))?.type).toBe('minkan')
    expect(tryParseRiichiMelds('555z，暗1111m')!.map((m) => m.type)).toEqual(['pon', 'ankan'])
    expect(tryParseRiichiMelds('12m')).toBeNull()
    expect(checkRiichiHand(p('123m 456p 789s 11z 22z'), [], 4)).toEqual([])
    expect(checkRiichiHand(p('0p0p0p 123m'), [], 4).join()).toContain('赤五')
  })
})

describe('單獨一手日麻的分析', () => {
  const input = (hand: string, extra: Partial<Parameters<typeof analyzeRiichiHand>[0]> = {}) =>
    analyzeRiichiHand({ hand: p(hand), melds: [], doraIndicators: [], kita: [], seatWind: 2, roundWind: 0, players: 4, ...extra })

  it('14 張：用牌桌的出牌建議，聽牌時列出役和點數', () => {
    const a = input('123m 456m 789p 23s 99s 1z')
    expect(a.kind).toBe('discard')
    if (a.kind !== 'discard') return
    expect(a.advice.recommended).toBe(p('1z')[0])
    const rec = a.advice.options[0]
    expect(rec.shanten).toBe(0)
    expect(rec.canRiichi).toBe(true)
    expect(rec.waits.every((w) => w.damaYaku)).toBe(true) // 平和
  })

  it('寶牌指示牌會影響建議（不打寶牌）與點數', () => {
    const plain = input('123m 456m 789p 23s 99s 1z')
    const dora = input('123m 456m 789p 23s 99s 1z', { doraIndicators: p('8s') })
    if (plain.kind !== 'discard' || dora.kind !== 'discard') throw new Error('應該是打牌')
    const pts = (x: typeof plain) => (x.kind === 'discard' ? x.advice.options[0].waits[0].damaPoints : null)
    expect(Number(pts(dora))).toBeGreaterThan(Number(pts(plain)))
  })

  it('13 張：聽牌時每一種聽牌的役，沒聽牌時的有效進張', () => {
    const w = input('123m 456m 789p 23s 99s')
    expect(w.kind === 'wait' && w.shanten).toBe(0)
    if (w.kind === 'wait') expect(w.waits.map((x) => x.kind).sort((a, b) => a - b)).toEqual(p('1s 4s'))
    const far = input('159m 159p 159s 1234z')
    expect(far.kind === 'wait' && far.shanten).toBeGreaterThan(0)
  })

  it('已經和牌：算出役（自摸）；沒有役會說明', () => {
    const win = input('123m 456m 789p 234s 99s')
    expect(win.kind).toBe('win')
    if (win.kind === 'win') expect(win.result?.yaku.map((y) => y.name)).toContain('門前清自摸和')
    const open = analyzeRiichiHand({ hand: p('456m 789p 234s 99s'), melds: [meldFromTiles(p('123m'))!], doraIndicators: [], kita: [], seatWind: 2, roundWind: 0, players: 4 })
    expect(open.kind === 'win' && open.result).toBeNull()
  })

  it('張數不對、牌太多時不分析', () => {
    expect(input('123m').kind).toBe('invalid')
    expect(input('11111m 456m 789p 2s').kind).toBe('invalid')
  })

  it('三麻：拔北的建議', () => {
    const a = analyzeRiichiHand({ hand: p('19m 123p 456p 789s 11z 4z'), melds: [], doraIndicators: [], kita: [], seatWind: 0, roundWind: 0, players: 3 })
    expect(a.kind === 'discard' && a.advice.kita).toBe(true)
  })
})
