import { describe, expect, it } from 'vitest'
import { parseTiles } from '../../engine'
import { analyzeHand } from '../analyzeHand'
import { RecognizeError, TILE_CODES, checkHand, formatTiles, tryParseTiles, validateRecognized } from '../parse'

const codes = (s: string) => parseTiles(s).map((t) => TILE_CODES[t])

describe('截圖辨識結果的檢查', () => {
  it('牌的代號和簡寫互相對得起來', () => {
    expect(TILE_CODES).toHaveLength(42)
    const tiles = parseTiles('123m 456p 789s 1234567z 18f')
    expect(tryParseTiles(formatTiles(tiles))).toEqual(tiles)
  })

  it('整理合法的辨識結果', () => {
    const r = validateRecognized({ found: true, hand: codes('321m 456p 789s 11z 23z'), melds: [codes('555z')], flowers: codes('1f'), uncertain: [] })
    expect(r.hand).toEqual(parseTiles('123m 456p 789s 11z 23z'))
    expect(r.melds).toEqual([parseTiles('555z')])
    expect(r.flowers).toEqual(parseTiles('1f'))
    expect(r.warnings).toEqual([])
  })

  it('不合理的地方會提醒使用者確認，而不是直接相信', () => {
    const r = validateRecognized({
      found: true,
      hand: [...codes('11111m 23m'), '0m', '3f'],
      melds: [codes('12m')],
      flowers: [],
      uncertain: ['最右邊那張可能是六條'],
    })
    expect(r.warnings).toContain('最右邊那張可能是六條')
    expect(r.warnings.some((w) => w.includes('0m'))).toBe(true)
    expect(r.warnings.some((w) => w.includes('1m 有 5 張'))).toBe(true)
    expect(r.warnings.some((w) => w.includes('副露是 2 張'))).toBe(true)
    expect(r.flowers).toEqual(parseTiles('3f')) // 混在手牌裡的花移到花牌區
  })

  it('找不到手牌或格式錯誤時丟出錯誤', () => {
    expect(() => validateRecognized({ found: false, hand: [], melds: [], flowers: [], uncertain: [] })).toThrow(RecognizeError)
    expect(() => validateRecognized('hello')).toThrow(RecognizeError)
  })

  it('張數檢查', () => {
    expect(checkHand(parseTiles('123m 456p 789s 123m 456p 7s'), [])).toEqual([])
    expect(checkHand(parseTiles('123m'), [])[0]).toContain('共 3 張')
  })
})

describe('單手牌分析', () => {
  it('17 張：列出打法，最佳的排第一', () => {
    const a = analyzeHand(parseTiles('123m 456m 789m 123p 456p 7s 9z'.replace('9z', '7z')), [])
    expect(a.kind).toBe('discard')
    if (a.kind !== 'discard') return
    expect(a.options[0].shanten).toBe(0)
    expect(parseTiles('7s 7z')).toContain(a.options[0].tile)
    expect(a.options[0].waits.length).toBeGreaterThan(0)
  })

  it('16 張聽牌：列出聽的牌；胡牌、張數不對', () => {
    const w = analyzeHand(parseTiles('123m 456m 789m 123p 456p 7s'), [])
    expect(w).toMatchObject({ kind: 'wait', shanten: 0, waits: parseTiles('7s') })
    expect(analyzeHand(parseTiles('123m 456m 789m 123p 456p 77s'), []).kind).toBe('win')
    expect(analyzeHand(parseTiles('456m 789m 123p 456p 77s'), [parseTiles('123m')]).kind).toBe('win')
    expect(analyzeHand(parseTiles('123m'), []).kind).toBe('invalid')
  })
})
