import { describe, expect, it } from 'vitest'
import { agariPayments, basePoints, pointsText, scoreAgari, type AgariContext, type RMeld } from '../score'
import { parseRiichi as p, kindCounts, doraFromIndicator } from '../tiles'
import { MAJSOUL_RULES } from '../rules'
import { chiitoiShanten, kokushiShanten, riichiShanten, riichiWaits, isAgariShape } from '../hand'

/** 建一個和了局面：hand 不含和了牌，win 是和了牌。預設子家（南）、東場、沒有寶牌（指示牌 9s → 寶牌 1s）。 */
function ctx(hand: string, win: string, over: Partial<AgariContext> = {}): AgariContext {
  const w = p(win)[0]
  return {
    hand: [...p(hand), w],
    melds: [],
    winTile: w,
    tsumo: false,
    seatWind: 1,
    roundWind: 0,
    riichi: 0,
    doraIndicators: p('9s'),
    ...over,
  }
}

const pon = (t: string, from = 0): RMeld => ({ type: 'pon', tiles: p(t), from, called: p(t)[0] })
const names = (r: ReturnType<typeof scoreAgari>) => r!.yaku.map((y) => y.name).sort()

describe('役與點數', () => {
  it('平和自摸：2 翻 20 符，子家 400／700', () => {
    const r = scoreAgari(ctx('123m 567m 345p 67s 22p', '8s', { tsumo: true }))!
    expect(names(r)).toEqual(['平和', '門前清自摸和'].sort())
    expect([r.han, r.fu]).toEqual([2, 20])
    expect(pointsText(r.base, false, true)).toBe('400／700')
  })

  it('喰斷榮和：1 翻 30 符，子家 1000、莊家 1500', () => {
    const r = scoreAgari(ctx('234m 678m 34s 88p', '5s', { melds: [pon('555p')], hand: [...p('234m 678m 34s 88p 5s')] }))!
    expect(names(r)).toEqual(['斷么九'])
    expect([r.han, r.fu]).toEqual([1, 30])
    expect(pointsText(r.base, false, false)).toBe('1000')
    expect(pointsText(r.base, true, false)).toBe('1500')
  })

  it('沒有役不能和', () => {
    const r = scoreAgari(ctx('123m 678m 34s 88p', '5s', { melds: [pon('555p')], hand: [...p('123m 678m 34s 88p 5s')] }))
    expect(r).toBeNull()
  })

  it('七對子：2 翻 25 符，1600／莊家 2400', () => {
    const r = scoreAgari(ctx('11m 44m 77p 22s 55s 88s 3z', '3z'))!
    expect(names(r)).toEqual(['七對子'])
    expect([r.han, r.fu]).toEqual([2, 25])
    expect(pointsText(r.base, false, false)).toBe('1600')
    expect(pointsText(r.base, true, false)).toBe('2400')
  })

  it('立直平和斷么一盃口 4 翻 30 符 = 7700（切上滿貫時 8000）', () => {
    const c = ctx('234m 234m 567p 67s 55s', '8s', { riichi: 1 })
    const r = scoreAgari(c)!
    expect(names(r)).toEqual(['一盃口', '平和', '斷么九', '立直'].sort())
    expect([r.han, r.fu]).toEqual([4, 30])
    expect(pointsText(r.base, false, false)).toBe('7700')
    const k = scoreAgari(c, { ...MAJSOUL_RULES, kiriage: true })!
    expect(k.limit).toBe('滿貫')
    expect(pointsText(k.base, false, false)).toBe('8000')
  })

  it('雙碰榮和的刻子算明刻；自摸才是三暗刻', () => {
    const ron = scoreAgari(ctx('222m 444p 345m 66s 88s', '8s'))!
    expect(names(ron)).not.toContain('三暗刻')
    const tsumo = scoreAgari(ctx('222m 444p 345m 66s 88s', '8s', { tsumo: true }))!
    expect(names(tsumo)).toContain('三暗刻')
  })

  it('役牌明刻：中', () => {
    const r = scoreAgari(ctx('123m 456p 789s 1s', '1s', { melds: [pon('555z')], hand: [...p('123m 456p 789s 1s 1s')] }))!
    expect(names(r)).toEqual(['役牌：中'])
    // 20 + 明刻么九 4 + 單騎 2 = 26 → 30
    expect(r.fu).toBe(30)
  })

  it('連風雀頭：雀魂 4 符、天鳳 2 符', () => {
    // 東家、東場，雀頭東，嵌張自摸
    const c = ctx('123m 456p 789s 13m 11z', '2m', { seatWind: 0, roundWind: 0, riichi: 1, tsumo: true })
    const a = scoreAgari(c)!
    expect(a.fuItems.find((f) => f.name === '役牌雀頭')!.fu).toBe(4)
    expect(a.fu).toBe(30) // 20 + 自摸 2 + 雀頭 4 + 嵌張 2 = 28 → 30
    const b = scoreAgari(c, { ...MAJSOUL_RULES, doubleWindPair4: false })!
    expect(b.fuItems.find((f) => f.name === '役牌雀頭')!.fu).toBe(2)
  })

  it('寶牌、赤寶牌、裏寶牌', () => {
    // 指示牌 4m → 寶牌 5m；手上一張赤五萬（也算寶牌）
    const c = ctx('340m 567p 678s 22p 34s', '5s', { riichi: 1, doraIndicators: p('4m'), uraIndicators: p('1p') })
    const r = scoreAgari(c)!
    expect(r.dora).toBe(1)
    expect(r.aka).toBe(1)
    expect(r.ura).toBe(2) // 裏指示 1p → 2p，雀頭 22p
    // 沒立直就不算裏寶牌
    const n = scoreAgari({ ...c, riichi: 0, melds: [], hand: c.hand })!
    expect(n.ura).toBe(0)
  })

  it('清一色一氣通貫一盃口是倍滿', () => {
    const s = scoreAgari(ctx('123456789m 1255m', '3m'))!
    expect(names(s)).toEqual(expect.arrayContaining(['清一色', '一氣通貫', '一盃口']))
    expect(s.han).toBe(9)
    expect(s.limit).toBe('倍滿')
  })

  it('國士無雙 32000，十三面雙倍役滿 64000', () => {
    const single = scoreAgari(ctx('19m 19p 19s 1234566z', '7z'))!
    expect(single.yakuman).toBe(1)
    expect(pointsText(single.base, false, false)).toBe('32000')
    expect(pointsText(single.base, true, false)).toBe('48000')
    const thirteen = scoreAgari(ctx('19m 19p 19s 1234567z', '1m'))!
    expect(thirteen.yaku[0].name).toBe('國士無雙十三面')
    expect(pointsText(thirteen.base, false, false)).toBe('64000')
    const tenhouRules = scoreAgari(ctx('19m 19p 19s 1234567z', '1m'), { ...MAJSOUL_RULES, doubleYakuman: false })!
    expect(tenhouRules.yakuman).toBe(1)
  })

  it('四暗刻單騎、純正九蓮寶燈', () => {
    const r = scoreAgari(ctx('111m 333p 555s 777s 9p', '9p', { tsumo: true }))!
    expect(r.yaku[0].name).toBe('四暗刻單騎')
    expect(r.yakuman).toBe(2)
    const c = scoreAgari(ctx('1112345678999p', '5p'))!
    expect(c.yaku[0].name).toBe('純正九蓮寶燈')
  })

  it('四暗刻：雙碰榮和只是對對三暗刻', () => {
    const r = scoreAgari(ctx('111m 333p 555s 77s 99p', '9p'))!
    expect(r.yakuman).toBe(0)
    expect(names(r)).toEqual(expect.arrayContaining(['對對和', '三暗刻']))
    const t = scoreAgari(ctx('111m 333p 555s 77s 99p', '9p', { tsumo: true }))!
    expect(t.yaku[0].name).toBe('四暗刻')
  })

  it('累計役滿：13 翻以上', () => {
    expect(basePoints(13, 30, 0).limit).toBe('累計役滿')
    expect(basePoints(13, 30, 0, { ...MAJSOUL_RULES, kazoeYakuman: false }).limit).toBe('三倍滿')
    expect(basePoints(3, 70, 0).base).toBe(2000)
    expect(basePoints(3, 60, 0).base).toBe(1920)
  })

  it('一個拆法有多種看法時取點數最高的', () => {
    // 2344m 和 4m：看成兩面（平和）4 翻 30 符，比看成單騎 3 翻 40 符高
    const r = scoreAgari(ctx('123p 456p 789p 2344m', '4m', { riichi: 1 }))!
    expect(names(r)).toEqual(['一氣通貫', '平和', '立直'].sort())
    expect([r.han, r.fu]).toEqual([4, 30])
  })
})

describe('付款', () => {
  it('子家榮和 + 本場 + 供託', () => {
    const d = agariPayments({ base: 2000, winner: 1, loser: 2, dealer: 0, honba: 2, kyoutaku: 1 })
    expect(d).toEqual([0, 8000 + 600 + 1000, -8600, 0])
  })
  it('莊家自摸', () => {
    const d = agariPayments({ base: 320, winner: 0, loser: null, dealer: 0, honba: 1, kyoutaku: 0 })
    expect(d).toEqual([2400, -800, -800, -800])
  })
  it('子家自摸', () => {
    const d = agariPayments({ base: 320, winner: 2, loser: null, dealer: 0, honba: 0, kyoutaku: 0 })
    expect(d).toEqual([-700, -400, 1500, -400])
  })
})

describe('手牌分析', () => {
  it('寶牌指示牌', () => {
    expect(doraFromIndicator(p('9m')[0])).toBe(p('1m')[0])
    expect(doraFromIndicator(p('4z')[0])).toBe(p('1z')[0])
    expect(doraFromIndicator(p('7z')[0])).toBe(p('6z')[0]) // 白 → 發
    expect(doraFromIndicator(p('6z')[0])).toBe(p('5z')[0]) // 發 → 中
    expect(doraFromIndicator(p('5z')[0])).toBe(p('7z')[0]) // 中 → 白
    expect(doraFromIndicator(p('0p')[0])).toBe(p('6p')[0])
  })
  it('七對子與國士的向聽數', () => {
    expect(chiitoiShanten(kindCounts(p('11m 22m 33p 44p 55s 66s 7z')))).toBe(0)
    expect(kokushiShanten(kindCounts(p('19m 19p 19s 123456z 5m')))).toBe(1)
    expect(riichiShanten(kindCounts(p('19m 19p 19s 1234567z')), 0)).toBe(0)
    expect(riichiWaits(kindCounts(p('19m 19p 19s 1234567z')), 0)).toHaveLength(13)
  })
  it('4 張同一種不算兩對', () => {
    expect(isAgariShape(kindCounts(p('1111m 22m 33p 44p 55s 66s')), 0)).toBe(false)
  })
})
