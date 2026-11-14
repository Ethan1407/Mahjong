import { describe, expect, it } from 'vitest'
import { DEFAULT_RULES, parseTiles, sortTiles } from '../../engine'
import { getView, startRound, type RoundState } from '../../game'
import { analyzeTenpai, tenpaiAfter } from '../tenpaiAnalysis'
import { explainTai, taiTier } from '../taiGlossary'

/** 自己是座位 0，輪到自己打牌（17 張）。 */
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

describe('聽牌提示', () => {
  it('打一張就聽時列出聽法，最有機會的排第一', () => {
    // 打 9s 聽 3m6m（兩面）
    const view = myTurn('123m45m789p123s456s11z9s')
    const a = analyzeTenpai(view, DEFAULT_RULES)
    expect(a).not.toBeNull()
    expect(a!.options.length).toBeGreaterThan(0)
    const nine = a!.options.find((o) => o.discard === parseTiles('9s')[0])
    expect(nine).toBeDefined()
    expect(nine!.waits.map((w) => w.tile).sort()).toEqual(parseTiles('3m6m'))
    // 機會由高到低
    for (let i = 1; i < a!.options.length; i++) expect(a!.options[i - 1].chance).toBeGreaterThanOrEqual(a!.options[i].chance)
  })

  it('不能聽牌時回傳 null', () => {
    const view = myTurn('159m159p159s1234567z2m')
    expect(analyzeTenpai(view, DEFAULT_RULES)).toBeNull()
  })

  it('聽的牌全部看得到時機會是 0', () => {
    // 單吊 7z，另外三張都在別人的牌河
    const view = myTurn('123m456m789m123p456p 7z 1s', (s) => {
      s.players[1].river = parseTiles('7z7z7z').map((t) => ({ tile: t, claimed: false }))
    })
    const o = tenpaiAfter(view, parseTiles('1s')[0], DEFAULT_RULES)
    expect(o).not.toBeNull()
    expect(o!.left).toBe(0)
    expect(o!.chance).toBe(0)
  })

  it('有算出胡牌台數', () => {
    // 清一色：打 9p 聽萬子
    const view = myTurn('111m234m567m789m22m34m9p')
    const o = tenpaiAfter(view, parseTiles('9p')[0], DEFAULT_RULES)
    expect(o).not.toBeNull()
    expect(o!.maxTai).toBeGreaterThanOrEqual(8)
  })
})

describe('台型說明', () => {
  it('認得帶括號的台型名稱', () => {
    expect(explainTai('正花（春）')).toContain('正花（春）')
    expect(explainTai('碰碰胡')).toContain('刻子')
    expect(explainTai('不存在')).toBeUndefined()
  })
  it('依台數分金銀銅', () => {
    expect(taiTier(8)).toBe('gold')
    expect(taiTier(16)).toBe('gold')
    expect(taiTier(4)).toBe('silver')
    expect(taiTier(3)).toBe('silver')
    expect(taiTier(2)).toBe('bronze')
    expect(taiTier(0)).toBe('bronze')
  })
})
