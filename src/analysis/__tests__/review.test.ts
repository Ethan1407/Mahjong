import { describe, expect, it } from 'vitest'
import { applyAction, recordOf } from '../../game'
import { stackedRound, tile } from '../../game/__tests__/helpers'
import type { DangerLevel } from '../../ai'
import type { DiscardAnalysis } from '../discardAnalysis'
import { WIN_SAME, categorize, gradeDiscard, reviewRound, type Issue } from '../review'
import type { WinOdds } from '../winOdds'
import { parseTiles } from '../../engine'

// 三家對手只拿筒子和字牌，不會干擾自己的萬子、條子
const OTHERS = ['111p 222p 333p 444p 5z 5z 6z 6z', '555p 666p 777p 888p 7z 7z 2z 2z', '999p 999s 333z 444z 22z 1z 5z']

/** 自己（座位 0、莊家）拿 hand，第一手打 discard，回傳復盤結果。 */
function reviewFirstDiscard(hand: string, discard: string) {
  const s = stackedRound({ hands: [hand, ...OTHERS], front: '1z 1z' })
  const after = applyAction(s, { type: 'discard', seat: 0, tile: tile(discard) })
  return reviewRound(recordOf(after), 0)
}

// 打九條聽 58 條（11 張）；打一條會倒退一步；打三條只聽八條
const HAND = '123m 456m 234m 345s 11s 67s 9s'

describe('復盤：失誤分級', () => {
  it('打牌效最好（也是建議）的牌：沒問題', () => {
    const r = reviewFirstDiscard(HAND, '9s')
    expect(r.decisions).toHaveLength(1)
    expect(r.decisions[0]).toMatchObject({ kind: 'discard', turn: 1, severity: 'none', issues: [], categories: [] })
    expect(r.counts.none).toBe(1)
  })

  it('向聽數倒退：大失誤', () => {
    const d = reviewFirstDiscard(HAND, '1s').decisions[0]
    expect(d.severity).toBe('major')
    expect(d.issues.map((i) => i.code)).toEqual(['shanten-back'])
    expect(d.played!.shantenLoss).toBe(1)
  })

  it('一樣聽牌但有效進張少很多：中失誤', () => {
    const d = reviewFirstDiscard(HAND, '3s').decisions[0]
    expect(d.severity).toBe('medium')
    expect(d.issues[0]).toMatchObject({ code: 'fewer-tiles' })
    expect(d.issues[0].text).toContain('少了 7 張')
  })

  it('已經自摸卻打牌：大失誤', () => {
    const d = reviewFirstDiscard('123m 456m 789m 123s 456s 77s', '7s').decisions[0]
    expect(d.severity).toBe('major')
    expect(d.issues[0].code).toBe('missed-win')
    expect(d.categories).toEqual(['missed-win'])
  })

  it('可以胡別人的牌卻選擇不胡：大失誤', () => {
    // 座位 1 當莊打七條，自己（座位 0）聽七條
    const hands = ['123m 456m 789m 123s 456s 7s', '111p 222p 333p 444p 5z 5z 6z 6z 7s', OTHERS[1], OTHERS[2]]
    let s = stackedRound({ hands, dealer: 1, front: '1z 1z' })
    s = applyAction(s, { type: 'discard', seat: 1, tile: tile('7s') })
    s = applyAction(s, { type: 'pass', seat: 0 })
    const r = reviewRound(recordOf(s), 0)
    expect(r.decisions).toHaveLength(1)
    expect(r.decisions[0]).toMatchObject({ kind: 'pass-win', severity: 'major', categories: ['missed-win'] })
    expect(r.counts.major).toBe(1)
  })

  it('只檢查指定座位的決定', () => {
    const s = stackedRound({ hands: [HAND, ...OTHERS], front: '1z 1z' })
    const after = applyAction(s, { type: 'discard', seat: 0, tile: tile('9s') })
    expect(reviewRound(recordOf(after), 1).decisions).toEqual([])
  })
})

/** 自訂的分析結果：只填分級會用到的欄位。 */
function fakeAnalysis(
  reports: { tile: string; shantenLoss?: number; effectiveLoss?: number; level?: DangerLevel; chance?: number }[],
  opts: { recommend?: string; enoughInfo?: boolean } = {},
): DiscardAnalysis {
  const full = reports.map((r) => ({
    tile: tile(r.tile),
    shanten: 1 + (r.shantenLoss ?? 0),
    effectiveCount: 20 - (r.effectiveLoss ?? 0),
    shantenLoss: r.shantenLoss ?? 0,
    effectiveLoss: r.effectiveLoss ?? 0,
    danger: { level: r.level ?? 'low', chance: r.chance ?? 0.02 },
  }))
  return {
    reports: full,
    best: full[0],
    recommendation: { tile: tile(opts.recommend ?? reports[0].tile) },
    enoughInfo: opts.enoughInfo ?? true,
  } as unknown as DiscardAnalysis
}

describe('gradeDiscard', () => {
  it('有效進張少 1 到 3 張：小失誤；4 張以上：中失誤', () => {
    const a = fakeAnalysis([{ tile: '1m' }, { tile: '2m', effectiveLoss: 3 }, { tile: '3m', effectiveLoss: 4 }])
    expect(gradeDiscard(a, tile('2m')).severity).toBe('minor')
    expect(gradeDiscard(a, tile('3m')).severity).toBe('medium')
  })

  it('和綜合建議一樣就不算失誤，即使牌效不是最好', () => {
    const a = fakeAnalysis([{ tile: '1m' }, { tile: '2m', shantenLoss: 1 }], { recommend: '2m' })
    expect(gradeDiscard(a, tile('2m'))).toEqual({ severity: 'none', issues: [], defensive: false })
  })

  it('明明有一樣快的安全牌卻打危險牌：大失誤', () => {
    const a = fakeAnalysis([
      { tile: '1m', level: 'safe', chance: 0.005 },
      { tile: '2m', level: 'high', chance: 0.12 },
    ])
    const g = gradeDiscard(a, tile('2m'))
    expect(g.severity).toBe('major')
    expect(g.issues.map((i) => i.code)).toEqual(['avoidable-danger'])
    expect(g.issues[0].text).toContain('打一萬')
  })

  it('危險牌但沒有一樣快的安全牌可打：不算放槍失誤', () => {
    const a = fakeAnalysis([
      { tile: '1m', level: 'high', chance: 0.1 },
      { tile: '2m', level: 'high', chance: 0.12 },
      { tile: '3m', shantenLoss: 1, level: 'safe', chance: 0.005 },
    ])
    expect(gradeDiscard(a, tile('2m')).issues).toEqual([])
  })

  it('對手有威脅時改打安全牌：算防守，不算牌效失誤', () => {
    const a = fakeAnalysis([
      { tile: '1m', level: 'high', chance: 0.1 },
      { tile: '2m', shantenLoss: 1, level: 'safe', chance: 0.005 },
    ])
    expect(gradeDiscard(a, tile('2m'))).toEqual({ severity: 'none', issues: [], defensive: true })
  })

  it('對手資訊不足時，危險度不能當防守的理由', () => {
    const a = fakeAnalysis(
      [
        { tile: '1m', level: 'mid', chance: 0.04 },
        { tile: '2m', shantenLoss: 1, level: 'low', chance: 0.02 },
      ],
      { enoughInfo: false },
    )
    const g = gradeDiscard(a, tile('2m'))
    expect(g.defensive).toBe(false)
    expect(g.severity).toBe('major')
  })
})

describe('錯誤類型', () => {
  const eff: Issue = { code: 'fewer-tiles', severity: 'minor', text: '' }
  const hand = parseTiles('123m 45m 79m 11s 357s 9p 1z 5z')

  it('最好打孤張字牌卻打數字牌：太晚放棄字牌', () => {
    expect(categorize(hand, tile('4m'), tile('1z'), [eff])).toEqual(['kept-honor'])
  })

  it('拆掉連在一起的牌、最好打的是孤張數字牌：太早拆搭子', () => {
    expect(categorize(hand, tile('1s'), tile('9p'), [eff])).toEqual(['broke-partial'])
  })

  it('兩張都連著別的牌：搭子選擇不佳', () => {
    expect(categorize(hand, tile('7m'), tile('3s'), [eff])).toEqual(['inefficient'])
  })

  it('同時犯好幾種錯就都列出；沒有問題就是空的', () => {
    const danger: Issue = { code: 'avoidable-danger', severity: 'major', text: '' }
    expect(categorize(hand, tile('4m'), tile('1z'), [eff, danger])).toEqual(['dangerous-discard', 'kept-honor'])
    expect(categorize(hand, tile('4m'), tile('1z'), [])).toEqual([])
  })
})

/** 自訂的胡牌機率：只填分級會用到的欄位。 */
const fakeOdds = (rates: Record<string, number>) =>
  Object.entries(rates).map(([t, winRate]) => ({ tile: tile(t), winRate }) as WinOdds)

describe('用胡牌機率分級', () => {
  it('胡牌機率明顯下降：中失誤；下降很多：大失誤', () => {
    const a = fakeAnalysis([{ tile: '1m' }, { tile: '2m' }, { tile: '3m' }])
    const odds = fakeOdds({ '1m': 0.3, '2m': 0.22, '3m': 0.15 })
    const mid = gradeDiscard(a, tile('2m'), odds)
    expect(mid.severity).toBe('medium')
    expect(mid.issues[0]).toMatchObject({ code: 'lower-win-rate' })
    expect(mid.issues[0].text).toContain('少了 8 個百分點')
    expect(gradeDiscard(a, tile('3m'), odds).severity).toBe('major')
  })

  it('差距在雜訊範圍內（不到 6 個百分點，或相對差不到 25%）不算失誤', () => {
    const a = fakeAnalysis([{ tile: '1m' }, { tile: '2m' }])
    expect(gradeDiscard(a, tile('2m'), fakeOdds({ '1m': 0.3, '2m': 0.25 })).issues).toEqual([])
    // 少 6 個百分點，但相對只少 15%
    expect(gradeDiscard(a, tile('2m'), fakeOdds({ '1m': 0.4, '2m': 0.34 })).issues).toEqual([])
  })

  it('牌效上的失誤，如果胡牌機率其實差不多，降成小失誤並註明', () => {
    const a = fakeAnalysis([{ tile: '1m' }, { tile: '2m', shantenLoss: 1 }])
    const g = gradeDiscard(a, tile('2m'), fakeOdds({ '1m': 0.2, '2m': 0.2 - WIN_SAME / 2 }))
    expect(g.severity).toBe('minor')
    expect(g.issues[0].code).toBe('shanten-back')
    expect(g.issues[0].text).toContain('影響不大')
    // 沒有模擬結果時維持大失誤
    expect(gradeDiscard(a, tile('2m')).severity).toBe('major')
  })

  it('防守和照綜合建議打時不比較胡牌機率', () => {
    const def = fakeAnalysis([
      { tile: '1m', level: 'high', chance: 0.1 },
      { tile: '2m', shantenLoss: 1, level: 'safe', chance: 0.005 },
    ])
    expect(gradeDiscard(def, tile('2m'), fakeOdds({ '1m': 0.4, '2m': 0.1 }))).toMatchObject({ severity: 'none', defensive: true })
    const rec = fakeAnalysis([{ tile: '1m' }, { tile: '2m' }], { recommend: '2m' })
    expect(gradeDiscard(rec, tile('2m'), fakeOdds({ '1m': 0.4, '2m': 0.1 })).severity).toBe('none')
  })

  it('完整復盤時每一手都附上胡牌機率，只模擬指定的步驟也可以', () => {
    const s = stackedRound({ hands: [HAND, ...OTHERS], front: '1z 1z' })
    const record = recordOf(applyAction(s, { type: 'discard', seat: 0, tile: tile('3s') }))
    const full = reviewRound(record, 0, undefined, { odds: 'all' })
    expect(full.decisions[0].odds?.length).toBe(full.decisions[0].analysis!.reports.length)
    expect(reviewRound(record, 0).decisions[0].odds).toBeNull()
    // 同一手、同樣的種子：只模擬這一步和全部模擬的結果一樣（畫面和伺服器才會一致）
    expect(reviewRound(record, 0, undefined, { odds: [0] }).decisions[0].odds).toEqual(full.decisions[0].odds)
  })
})
