import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, parseTiles, sortTiles } from '../../engine'
import { getView, startRound, type RoundState } from '../../game'
import { tile } from '../../game/__tests__/helpers'
import { simulateWinOdds } from '../winOdds'

/** 自己是座位 0，輪到自己打牌（17 張），牌牆照種子正常剩下。 */
function myTurn(hand: string, setup?: (s: RoundState) => void) {
  const s = startRound({ seed: 1, dealer: 0, dealerStreak: 0, roundWind: 0 })
  s.players[0].hand = sortTiles(parseTiles(hand))
  s.players[0].flowers = []
  s.turn = 0
  s.phase = 'discard'
  s.drewThisTurn = true
  setup?.(s)
  return getView(s, 0)
}

// 打九條聽 58 條（兩面）；打三條只聽八條（嵌張）；打一條會倒退一步
const HAND = '123m 456m 234m 345s 11s 67s 9s'
const odds = (hand: string, tiles: string[], trials = 1500) =>
  simulateWinOdds(myTurn(hand), DEFAULT_RULES, tiles.map(tile), { trials, seed: 7 })

describe('蒙地卡羅胡牌機率', () => {
  it('聽兩面比聽嵌張容易胡；向聽數倒退的打法最難胡', () => {
    const [ryanmen, kanchan, back] = odds(HAND, ['9s', '3s', '1s'])
    expect(ryanmen.winRate).toBeGreaterThan(kanchan.winRate + 0.1)
    expect(kanchan.winRate).toBeGreaterThan(back.winRate)
    expect(ryanmen.winRate).toBeGreaterThan(0.5) // 第一巡就聽兩面，胡牌機率很高
  })

  it('考慮別人先胡，胡牌機率比「別人都不胡」低', () => {
    const view = myTurn(HAND)
    const [real] = simulateWinOdds(view, DEFAULT_RULES, [tile('3s')], { trials: 1500, seed: 7 })
    const [dream] = simulateWinOdds(view, DEFAULT_RULES, [tile('3s')], { trials: 1500, seed: 7, othersWin: false })
    expect(dream.winRate).toBeGreaterThan(real.winRate + 0.1)
  })

  it('同樣的種子結果一樣', () => {
    expect(odds(HAND, ['9s'], 200)).toEqual(odds(HAND, ['9s'], 200))
  })

  it('累計機率逐巡增加，最後等於整體胡牌機率；自摸不會超過胡牌', () => {
    const [o] = odds(HAND, ['9s'], 500)
    for (let i = 1; i < o.byTurn.length; i++) expect(o.byTurn[i]).toBeGreaterThanOrEqual(o.byTurn[i - 1])
    expect(o.byTurn[o.byTurn.length - 1]).toBeCloseTo(o.winRate, 10)
    expect(o.tsumoRate).toBeLessThanOrEqual(o.winRate)
    expect(o.avgTurn).toBeGreaterThanOrEqual(1)
    expect(o.expectedTai).toBeCloseTo(o.winRate * o.avgTai!, 10)
  })

  it('清一色聽牌，胡了的平均台數比雜牌高', () => {
    const [pure] = odds('123m 456m 789m 234m 11m 68m 9m', ['9m'], 400)
    const [mixed] = odds(HAND, ['9s'], 400)
    expect(pure.avgTai!).toBeGreaterThan(mixed.avgTai! + 4)
  })

  it('牌牆沒牌了就不可能胡', () => {
    const view = { ...myTurn(HAND), wallDrawable: 0 }
    const [o] = simulateWinOdds(view, DEFAULT_RULES, [tile('9s')], { trials: 50 })
    expect(o.winRate).toBe(0)
    expect(o.avgTai).toBeNull()
  })

  it('只模擬到指定的巡數', () => {
    const [short] = odds(HAND, ['9s'], 400).map(() => simulateWinOdds(myTurn(HAND), DEFAULT_RULES, [tile('9s')], { trials: 400, seed: 7, maxTurns: 2 })[0])
    const [full] = odds(HAND, ['9s'], 400)
    expect(short.byTurn).toHaveLength(2)
    expect(short.winRate).toBeLessThan(full.winRate)
  })

  it('不能打手上沒有的牌', () => {
    expect(() => odds(HAND, ['9p'])).toThrow()
  })
})
