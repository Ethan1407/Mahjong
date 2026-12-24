import { describe, expect, it } from 'vitest'
import { parseTiles } from '../engine'
import { riichiShanten, riichiWaits, isAgariShape } from '../riichi/hand'
import { scoreAgari, type RMeld } from '../riichi/score'
import { kindCounts } from '../riichi/tiles'
import { TUTORIALS, type ActionStep } from './index'

const lessons = TUTORIALS.riichi
const steps = lessons.flatMap((l) => l.steps.map((s) => ({ lesson: l.id, step: s }))).filter((x): x is { lesson: string; step: ActionStep } => x.step.kind === 'action')

/** 教學的副露：三張一樣是碰，否則是吃。 */
const meldOf = (text: string): RMeld => {
  const tiles = parseTiles(text)
  return { type: tiles[0] === tiles[1] ? 'pon' : 'chi', tiles, from: 3, called: tiles[0] }
}

describe('日麻教學劇本', () => {
  it('有課程，每一課都有步驟', () => {
    expect(lessons.length).toBeGreaterThanOrEqual(5)
    for (const l of lessons) expect(l.steps.length).toBeGreaterThan(0)
  })

  it.each(steps.map((x) => [`${x.lesson}：${x.step.title}`, x.step] as const))('%s', (_name, step) => {
    const hand = parseTiles(step.hand)
    const melds = (step.melds ?? []).map(meldOf)
    const tile = parseTiles(step.event.tile)[0]
    expect(hand.length).toBe(13 - melds.length * 3)
    const ctx = (tsumo: boolean, riichi: 0 | 1 = 0) => ({
      hand: [...hand, tile],
      melds,
      winTile: tile,
      tsumo,
      seatWind: 1,
      roundWind: 0,
      riichi,
      doraIndicators: parseTiles('9s'),
    })
    const after = kindCounts([...hand, tile])
    switch (step.expect) {
      case 'tsumo':
        expect(scoreAgari(ctx(true))).not.toBeNull()
        break
      case 'ron': {
        expect(scoreAgari(ctx(false))).not.toBeNull()
        const river = step.river ? parseTiles(step.river) : []
        const waits = riichiWaits(kindCounts(hand), melds.length)
        expect(waits.some((w) => river.includes(w))).toBe(false)
        break
      }
      case 'pass': {
        // 不能和的理由：沒有役，或振聽
        const river = step.river ? parseTiles(step.river) : []
        const waits = riichiWaits(kindCounts(hand), melds.length)
        const furiten = waits.some((w) => river.includes(w))
        expect(isAgariShape(after, melds.length)).toBe(true)
        expect(furiten || scoreAgari(ctx(false)) === null).toBe(true)
        break
      }
      case 'riichi': {
        const rest = [...hand, tile]
        rest.splice(rest.indexOf(parseTiles(step.discard!)[0]), 1)
        expect(melds.length).toBe(0)
        expect(riichiWaits(kindCounts(rest), 0).length).toBeGreaterThan(0)
        break
      }
      case 'discard': {
        const d = parseTiles(step.discard!)[0]
        expect([...hand, tile]).toContain(d)
        // 防守題：自己還差很遠（2 向聽以上），打的牌是現物或筋
        expect(riichiShanten(after, melds.length)).toBeGreaterThanOrEqual(2)
        const river = parseTiles(step.threat!.river)
        const isGenbutsu = river.includes(d)
        const isSuji = d < 27 && (river.includes(d + 3) || river.includes(d - 3)) && [0, 1, 2, 6, 7, 8].includes(d % 9)
        expect(isGenbutsu || isSuji).toBe(true)
        // 有現物時要打現物
        if (!isGenbutsu) expect([...hand, tile].some((t) => river.includes(t))).toBe(false)
        break
      }
      default:
        throw new Error(`沒有驗證 ${step.expect}`)
    }
  })
})
