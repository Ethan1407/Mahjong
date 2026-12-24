import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, taiTable } from '../../engine'
import { applyAction, getView, recordOf, type Action, type RoundState } from '../../game'
import { stackedRound, tile } from '../../game/__tests__/helpers'
import { analyzeClaim, claimLabel, claimValue, sameClaim, simulateClaimOdds, type ClaimAnalysis, type ClaimOdds } from '../claimAnalysis'
import { WIN_SAME, gradeClaim, reviewRound } from '../review'

const NAMES = ['你', '下家', '對家', '上家']
const seatName = (s: number) => NAMES[s]

// 座位 3 當莊（是你的上家），第一手就打出 discard；三家對手的牌不會干擾你
const OTHERS = ['111p 222p 333p 444p 5z 5z 6z 6z', '555p 666p 888p 3z 3z 4z 4z 7z 7z 2m']
const dealerHand = (discard: string) => `333m 666m 999m 222s 888s ${discard} 2z`

/** 你拿 hand，上家（莊）第一手打出 discard，停在你決定要不要吃的時候。 */
function claimSpot(hand: string, discard: string): RoundState {
  const s = stackedRound({
    hands: [hand, ...OTHERS, dealerHand(discard)],
    dealer: 3,
    front: '1z 1z 1z 1z',
  })
  return applyAction(s, { type: 'discard', seat: 3, tile: tile(discard) })
}

// 1 向聽；吃六條（用四五條）之後打東就聽牌（聽八筒）
const TO_TENPAI = '123m 456m 789m 11s 45s 7p 9p 1z'
// 已經聽牌（聽八筒）；吃三條（用四五條）之後還是聽八筒，而且失去門清
const NO_GAIN = '123m 456m 789m 11s 456s 7p 9p'

const chowWith = (a: string, b: string): Action => ({
  type: 'chow',
  seat: 0,
  tiles: [tile(a), tile(b)],
})
const PASS: Action = { type: 'pass', seat: 0 }

describe('吃碰建議：分析', () => {
  it('吃了能直接聽牌：建議吃，並列出吃完要打的牌', () => {
    const s = claimSpot(TO_TENPAI, '6s')
    const a = analyzeClaim(getView(s, 0), s.rules, seatName)!
    expect(a).not.toBeNull()
    expect(a.options.map((o) => o.kind)).toEqual(['chow', 'pass'])
    const chow = a.options[0]
    expect(chow).toMatchObject({
      shanten: 0,
      progress: 1,
      losesMenqing: true,
      discard: tile('1z'),
    })
    expect(claimLabel(chow, a.tile)).toBe('吃四條五條六條')
    expect(a.pass.shanten).toBe(1)
    expect(a.options[a.recommended].kind).toBe('chow')
    expect(a.reason).toContain('向聽數從 1 降到 0')
  })

  it('吃了沒有變快：建議不喊', () => {
    const s = claimSpot(NO_GAIN, '3s')
    const a = analyzeClaim(getView(s, 0), s.rules, seatName)!
    expect(a.options[0]).toMatchObject({
      kind: 'chow',
      shanten: 0,
      progress: 0,
    })
    expect(a.options[a.recommended].kind).toBe('pass')
    expect(a.menqingTai).toBe(taiTable(s.rules).menqing)
  })

  it('不能吃碰（或可以胡）時不分析', () => {
    const s = stackedRound({
      hands: [TO_TENPAI, ...OTHERS, dealerHand('6s')],
      dealer: 3,
      front: '1z 1z 1z 1z',
    })
    expect(analyzeClaim(getView(s, 0), s.rules, seatName)).toBeNull()
  })

  it('模擬：吃了直接聽牌的胡牌機率比不喊高', () => {
    const s = claimSpot(TO_TENPAI, '6s')
    const view = getView(s, 0)
    const a = analyzeClaim(view, s.rules, seatName)!
    const odds = simulateClaimOdds(view, s.rules, a, { trials: 400, seed: 3 })
    expect(odds).toHaveLength(2)
    expect(odds[0].winRate).toBeGreaterThan(odds[1].winRate)
    for (const o of odds) expect(o.value).toBeCloseTo(claimValue(o, s.rules))
  })
})

describe('吃碰建議：復盤分級', () => {
  it('照建議吃：沒問題', () => {
    const s = applyAction(claimSpot(TO_TENPAI, '6s'), chowWith('4s', '5s'))
    const d = reviewRound(recordOf(s), 0).decisions[0]
    expect(d).toMatchObject({ kind: 'claim', severity: 'none', issues: [] })
    expect(d.claim).toBeDefined()
  })

  it('吃了能直接聽牌卻不喊：中失誤、錯過好的吃碰', () => {
    const s = applyAction(claimSpot(TO_TENPAI, '6s'), PASS)
    const d = reviewRound(recordOf(s), 0).decisions[0]
    expect(d).toMatchObject({
      kind: 'claim',
      severity: 'medium',
      categories: ['missed-call'],
    })
    expect(d.issues[0].code).toBe('missed-call')
    expect(d.issues[0].text).toContain('直接聽牌')
  })

  it('吃了沒有變快還失去門清：中失誤、不划算的吃碰', () => {
    const s = applyAction(claimSpot(NO_GAIN, '3s'), chowWith('4s', '5s'))
    const d = reviewRound(recordOf(s), 0).decisions[0]
    expect(d).toMatchObject({
      kind: 'claim',
      severity: 'medium',
      categories: ['bad-call'],
    })
    expect(d.issues[0].text).toContain('失去門清')
  })

  it('可以胡卻改成吃：大失誤（該胡沒胡）', () => {
    // 聽三六條；上家打六條，可以胡也可以吃
    const s0 = stackedRound({
      hands: ['123m 456m 789m 11s 45s 789p', ...OTHERS, dealerHand('6s')],
      dealer: 3,
      front: '1z 1z 1z 1z',
    })
    const s1 = applyAction(s0, { type: 'discard', seat: 3, tile: tile('6s') })
    const legal = getView(s1, 0).legal.map((a) => a.type)
    expect(legal).toContain('ron')
    expect(legal).toContain('chow')
    const s = applyAction(s1, chowWith('4s', '5s'))
    const d = reviewRound(recordOf(s), 0).decisions[0]
    expect(d).toMatchObject({
      kind: 'pass-win',
      severity: 'major',
      categories: ['missed-win'],
    })
    expect(d.issues[0].text).toContain('卻選擇吃')
  })

  it('復盤也會分級吃碰之後的那一手打牌', () => {
    let s = applyAction(claimSpot(TO_TENPAI, '6s'), chowWith('4s', '5s'))
    s = applyAction(s, { type: 'discard', seat: 0, tile: tile('1z') })
    const kinds = reviewRound(recordOf(s), 0).decisions.map((d) => d.kind)
    expect(kinds).toEqual(['claim', 'discard'])
  })
})

describe('吃碰建議：胡牌機率調整分級', () => {
  /** 用真的分析，只換掉模擬結果。 */
  function spot(): ClaimAnalysis {
    const s = claimSpot(NO_GAIN, '3s')
    return analyzeClaim(getView(s, 0), s.rules, seatName)!
  }
  const odds = (winRate: number, avgTai: number): ClaimOdds => ({
    winRate,
    tsumoRate: 0,
    avgTai,
    expectedTai: winRate * avgTai,
    byTurn: [winRate],
    avgTurn: 5,
    trials: 1000,
    value: claimValue(
      {
        winRate,
        tsumoRate: 0,
        avgTai,
        expectedTai: 0,
        byTurn: [],
        avgTurn: 5,
        trials: 1000,
      },
      DEFAULT_RULES,
    ),
  })

  it('考慮台數後胡牌機率差不多：降成小失誤', () => {
    const a = spot()
    const chow = a.options.find((o) => o.kind === 'chow')!
    const g = gradeClaim(a, chow.action, [odds(0.42, 2), odds(0.37, 3)])
    expect(Math.abs(odds(0.42, 2).value - odds(0.37, 3).value)).toBeLessThan(WIN_SAME)
    expect(g.severity).toBe('minor')
    expect(g.issues[0].text).toContain('影響不大')
  })

  it('胡牌機率明顯比較低：另外記一條', () => {
    const a = spot()
    const chow = a.options.find((o) => o.kind === 'chow')!
    const g = gradeClaim(a, chow.action, [odds(0.2, 2), odds(0.45, 3)])
    expect(g.issues.map((i) => i.code)).toEqual(['bad-call', 'lower-win-rate'])
    expect(g.severity).toBe('major')
  })

  it('照建議選：就算模擬說另一種比較好，也不算失誤', () => {
    const a = spot()
    expect(gradeClaim(a, PASS, [odds(0.5, 2), odds(0.3, 3)]).severity).toBe('none')
  })

  it('sameClaim 會比較用哪兩張吃', () => {
    expect(sameClaim(chowWith('4s', '5s'), chowWith('4s', '5s'))).toBe(true)
    expect(sameClaim(chowWith('4s', '5s'), chowWith('5s', '7s'))).toBe(false)
    expect(sameClaim(PASS, { type: 'pass', seat: 1 })).toBe(true)
  })
})
