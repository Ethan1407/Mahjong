import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { HARD_TWEAKS, riichiHardBot } from '../bots'
import { riichiWaits } from '../hand'
import { sampleRound, simulateChoices, unseenTiles } from '../pushSim'
import { applyRiichiAction, riichiSeatsToAct, startRiichiRound, type RRoundState } from '../round'
import { kindCounts, kindOf } from '../tiles'
import { getRiichiView } from '../view'

/** 打到有人立直、輪到另一家打牌為止。 */
function findRiichiSpot(players: number): { s: RRoundState; seat: number; riichiSeat: number } {
  const bot = riichiHardBot(HARD_TWEAKS)
  const rng = createRng(7)
  for (let seed = 1; seed < 200; seed++) {
    let s = startRiichiRound({ seed, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: new Array(players).fill(25000), rules: { players: players as 3 | 4 } })
    for (let step = 0; step < 3000 && !s.result; step++) {
      for (const seat of riichiSeatsToAct(s)) {
        if (!riichiSeatsToAct(s).includes(seat)) continue
        const r = s.players.findIndex((p) => p.riichi > 0)
        if (s.phase === 'discard' && r >= 0 && r !== seat && s.players[seat].riichi === 0) return { s, seat, riichiSeat: r }
        s = applyRiichiAction(s, bot(getRiichiView(s, seat), rng))
      }
    }
  }
  throw new Error('找不到有人立直的局面')
}

describe('押引模擬', () => {
  for (const players of [4, 3]) {
    it(`${players} 人：抽樣的局面和看得到的一致，立直的人聽牌又不振聽`, () => {
      const { s, seat, riichiSeat } = findRiichiSpot(players)
      const v = getRiichiView(s, seat)
      const unseen = unseenTiles(v)!
      expect(unseen).not.toBeNull()
      const rng = createRng(3)
      for (let i = 0; i < 20; i++) {
        const r = sampleRound(v, [riichiSeat], rng)!
        expect(r).not.toBeNull()
        expect(r.players[seat].hand).toEqual(s.players[seat].hand)
        expect(r.live.length).toBe(s.live.length)
        r.players.forEach((p, i) => expect(p.hand.length).toBe(s.players[i].hand.length))
        const all = [...r.live, ...r.rinshan, ...r.indicators, ...r.ura, ...r.players.flatMap((p) => [...p.hand, ...p.melds.flatMap((m) => m.tiles), ...p.river.filter((x) => !x.claimed).map((x) => x.tile), ...p.kita])]
        expect(all.length).toBe(players === 3 ? 108 : 136)
        const rp = r.players[riichiSeat]
        const waits = riichiWaits(kindCounts(rp.hand), rp.melds.length)
        expect(waits.length).toBeGreaterThan(0)
        const river = new Set(rp.river.map((x) => kindOf(x.tile)))
        expect(waits.some((w) => river.has(w))).toBe(false)
      }
    })
  }

  it('押和棄都能在抽樣的局面打完一局', () => {
    const { s, seat, riichiSeat } = findRiichiSpot(4)
    const v = getRiichiView(s, seat)
    const discards = v.legal.filter((a) => a.type === 'discard' && !a.riichi)
    const bot = riichiHardBot(HARD_TWEAKS)
    const out = simulateChoices(
      v,
      discards.slice(0, 2).map((action) => ({ action, self: bot })),
      bot,
      [riichiSeat],
      4,
      createRng(5),
    )
    expect(out).not.toBeNull()
    expect(out!.length).toBe(2)
    for (const x of out!) expect(Number.isFinite(x)).toBe(true)
  })
})
