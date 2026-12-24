import { describe, expect, it } from 'vitest'
import { parseTiles } from '../engine'
import { isAgariShape, riichiWaits } from '../riichi/hand'
import { SANMA_RULES } from '../riichi/rules'
import { scoreAgari, type RMeld } from '../riichi/score'
import { availableKinds, kindCounts, NORTH } from '../riichi/tiles'
import { TUTORIALS, type ActionStep } from './index'

const lessons = TUTORIALS.sanma
const steps = lessons.flatMap((l) => l.steps.map((s) => ({ lesson: l.id, step: s }))).filter((x): x is { lesson: string; step: ActionStep } => x.step.kind === 'action')
const avail = availableKinds(3)!

const meldOf = (text: string): RMeld => {
  const tiles = parseTiles(text)
  return { type: 'pon', tiles, from: 2, called: tiles[0] }
}

describe('三麻教學劇本', () => {
  it('有課程，每一課都有步驟；牌裡沒有 2–8 萬，也沒有對家', () => {
    expect(lessons.length).toBeGreaterThanOrEqual(3)
    for (const l of lessons) {
      expect(l.steps.length).toBeGreaterThan(0)
      for (const s of l.steps) {
        const texts = s.kind === 'info' ? [s.tiles ?? ''] : [s.hand, s.event.tile, ...(s.melds ?? [])]
        for (const t of texts.flatMap((x) => parseTiles(x.replace(/\|/g, ' ')))) expect(avail[t]).toBe(true)
        if (s.kind === 'action' && s.event.type !== 'draw') expect(s.event.from).not.toBe('opposite')
      }
    }
  })

  it.each(steps.map((x) => [`${x.lesson}：${x.step.title}`, x.step] as const))('%s', (_name, step) => {
    const hand = parseTiles(step.hand)
    const melds = (step.melds ?? []).map(meldOf)
    const tile = parseTiles(step.event.tile)[0]
    expect(hand.length).toBe(13 - melds.length * 3)
    const counts = kindCounts(hand)
    const ctx = (tsumo: boolean) => ({ hand: [...hand, tile], melds, winTile: tile, tsumo, seatWind: 1, roundWind: 0, riichi: 0 as const, doraIndicators: parseTiles('9s'), players: 3 })
    switch (step.expect) {
      case 'kita':
        expect(tile).toBe(NORTH)
        expect(step.event.type).toBe('draw')
        break
      case 'tsumo':
        expect(scoreAgari(ctx(true), SANMA_RULES)).not.toBeNull()
        break
      case 'pung':
        expect(counts[tile]).toBeGreaterThanOrEqual(2)
        // 碰的是役牌（三元牌），碰了就有役
        expect(tile).toBeGreaterThanOrEqual(31)
        break
      case 'pass':
        // 能吃（四麻）但三麻不能吃：不能碰、不能和
        expect(counts[tile]).toBeLessThan(2)
        expect(isAgariShape(kindCounts([...hand, tile]), melds.length)).toBe(false)
        expect(riichiWaits(counts, melds.length, avail)).not.toContain(tile)
        break
      default:
        throw new Error(`沒有驗證 ${step.expect}`)
    }
  })
})
