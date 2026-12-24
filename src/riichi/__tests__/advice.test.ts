import { describe, expect, it } from 'vitest'
import { standaloneRiichiView } from '../../recognize/riichiHand'
import { getRiichiView, parseRiichi as p, riichiAdvice, riichiTileSet, startRiichiRound, type RRoundState, type Tile } from '..'

/** 莊家（座位 0）配牌 13 張 + 第一張摸 draw，其他人隨便。 */
function roundWith(hand: string, draw: string): RRoundState {
  const pool = riichiTileSet(3)
  const take = (t: Tile) => pool.splice(pool.indexOf(t), 1)[0]
  const mine = p(hand).map(take)
  const d = take(p(draw)[0])
  const others = [pool.splice(0, 13), pool.splice(0, 13), pool.splice(0, 13)]
  const wall: Tile[] = []
  for (let i = 0; i < 13; i++) wall.push(mine[i], others[0][i], others[1][i], others[2][i])
  wall.push(d, ...pool)
  return startRiichiRound({ seed: 1, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000], wallTiles: wall })
}

describe('日麻出牌建議', () => {
  it('打了就聽牌：列出聽的牌、有沒有役、點數', () => {
    const s = roundWith('123m 456m 789p 23s 99s', '1z')
    const a = riichiAdvice(getRiichiView(s, 0))!
    expect(a.recommended).toBe(p('1z')[0])
    const opt = a.options[0]
    expect(opt.shanten).toBe(0)
    expect(opt.canRiichi).toBe(true)
    expect(opt.waits.map((w) => w.kind).sort((x, y) => x - y)).toEqual(p('1s 4s'))
    // 平和：默聽也有役；莊家立直平和榮和 2 翻 30 符 = 2900
    expect(opt.waits.every((w) => w.damaYaku)).toBe(true)
    expect(opt.waits[0].riichiPoints).toBe('2900')
  })

  it('有人立直、自己差很遠：建議打現物', () => {
    const s0 = roundWith('1m 4m 7m 1p 5p 8p 2s 6s 9s 2z 3z 6z 8p', '3p')
    const s: RRoundState = { ...s0, players: s0.players.map((pl) => ({ ...pl })) }
    s.players[2] = { ...s.players[2], riichi: 1, riichiIndex: 4, river: p('1z 9m 2p 7s 4m').map((tile) => ({ tile, claimed: false, riichi: false, tsumogiri: false })) }
    const a = riichiAdvice(getRiichiView(s, 0))!
    expect(a.folding).toBe(true)
    expect(a.recommended).toBe(p('4m')[0])
    expect(a.options.find((o) => o.kind === p('4m')[0])!.danger).toBe(0)
  })

  it('一向聽：進張少一點但之後容易變好形時，建議那張並說明', () => {
    const v = standaloneRiichiView({ hand: p('235677889m 35p 345s'), melds: [], doraIndicators: [], kita: [], seatWind: 1, roundWind: 0, players: 4 })
    const a = riichiAdvice(v)!
    expect(a.options[0].kind).toBe(p('5m')[0])
    expect(a.recommended).toBe(p('3p')[0])
    expect(a.reason).toContain('好形')
  })

  it('聽牌：張數最多的打法會振聽時，建議不振聽的打法', () => {
    const v = standaloneRiichiView({ hand: p('123m 456m 789p 11z 346s'), melds: [], doraIndicators: [], kita: [], seatWind: 1, roundWind: 0, players: 4 })
    expect(riichiAdvice(v)!.recommended).toBe(p('6s')[0])
    v.seats[0] = { ...v.seats[0], river: [{ tile: p('2s')[0], claimed: false, riichi: false, tsumogiri: false }] }
    const a = riichiAdvice(v)!
    expect(a.recommended).toBe(p('3s')[0])
    expect(a.reason).toContain('振聽')
  })
})
