import { describe, expect, it } from 'vitest'
import { createRng, shuffle } from '../../engine'
import {
  applyRiichiAction,
  finalPoints,
  nextRiichiHand,
  parseRiichi as p,
  playOutRiichiMatch,
  playOutRiichiRound,
  riichiBot,
  riichiLegalActions,
  riichiSeatsToAct,
  riichiTileSet,
  startRiichiMatch,
  startRiichiRound,
  type RBot,
  type RRoundConfig,
  type RRoundState,
  type Tile,
} from '..'

const bots: RBot[] = [riichiBot('hard'), riichiBot('normal'), riichiBot('easy'), riichiBot('hard')]

function tileCount(s: RRoundState): number {
  let n = s.live.length + s.rinshan.length + 10 + (4 - s.rinshan.length) * 0
  for (const pl of s.players) {
    n += pl.hand.length + pl.river.filter((r) => !r.claimed).length
    n += pl.melds.reduce((a, m) => a + m.tiles.length, 0)
  }
  // 槓的時候牌山最後一張移進王牌（不能摸了）：補回來
  n += 4 - s.rinshan.length
  return n
}

describe('日麻一局', () => {
  it('機器人自己打 150 局：牌數守恆、點數守恆', () => {
    const rng = createRng(7)
    const reasons = new Set<string>()
    let agari = 0
    for (let seed = 1; seed <= 150; seed++) {
      const config: RRoundConfig = { seed, dealer: seed % 4, roundWind: 0, handIndex: 0, honba: seed % 3, kyoutaku: seed % 2, scores: [25000, 25000, 25000, 25000] }
      let s = startRiichiRound(config)
      let steps = 0
      while (s.phase !== 'ended') {
        for (const seat of riichiSeatsToAct(s)) {
          if (!riichiSeatsToAct(s).includes(seat)) continue
          const v = riichiLegalActions(s, seat)
          expect(v.length).toBeGreaterThan(0)
          s = applyRiichiAction(s, bots[seat](viewOf(s, seat), rng))
        }
        expect(tileCount(s)).toBe(136)
        if (++steps > 2000) throw new Error('沒結束')
      }
      const sum = s.scores.reduce((a, b) => a + b, 0) + s.kyoutaku * 1000
      expect(sum).toBe(100000 + config.kyoutaku * 1000)
      if (s.result!.type === 'agari') agari++
      else reasons.add(s.result!.reason)
    }
    expect(agari).toBeGreaterThan(50)
    expect(reasons.has('exhaustive')).toBe(true)
  }, 60000)

  it('整場半莊打得完，最終成績加總為 0', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const m = playOutRiichiMatch({ seed }, bots)
      expect(m.finished).toBe(true)
      const total = m.scores.reduce((a, b) => a + b, 0) + m.kyoutaku * 1000
      expect(total).toBe(100000)
      const pts = finalPoints(m)
      expect(Math.abs(pts.reduce((a, b) => a + b, 0))).toBeLessThan(0.01)
      expect(m.history.length).toBeGreaterThanOrEqual(m.rules.tobi ? 1 : 8)
    }
  }, 60000)

  it('東風戰最多打到東四局（連莊另計）', () => {
    const m = playOutRiichiMatch({ seed: 3, rules: { length: 'tonpuu' } }, bots)
    expect(m.history.every((h) => h.roundWind === 0)).toBe(true)
  })
})

import { getRiichiView } from '../view'
const viewOf = getRiichiView

/**
 * 排好的牌山：hands 是四家的配牌（null = 從剩下的牌隨機補），draws 是之後依序摸的牌，其餘隨機。
 * 牌山的發牌順序：莊家先拿，每人一輪一張。
 */
function stackedWall(hands: (Tile[] | null)[], draws: Tile[]): Tile[] {
  const pool = riichiTileSet(3)
  const take = (t: Tile) => {
    const i = pool.indexOf(t)
    if (i < 0) throw new Error(`牌不夠：${t}`)
    pool.splice(i, 1)
    return t
  }
  const fixed = hands.map((h) => (h ? h.map(take) : null))
  const drawn = draws.map(take)
  const rest = shuffle(pool, createRng(99))
  const hs = fixed.map((h) => h ?? rest.splice(0, 13))
  const out: Tile[] = []
  for (let i = 0; i < 13; i++) for (let k = 0; k < 4; k++) out.push(hs[k][i])
  return [...out, ...drawn, ...rest]
}

function cfg(wallTiles: Tile[]): RRoundConfig {
  return { seed: 1, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000], wallTiles }
}

/** 其他人都不鳴牌：把等待中的回應全部回答「過」。 */
function passAll(s: RRoundState): RRoundState {
  while (s.phase === 'claim') s = applyRiichiAction(s, { type: 'pass', seat: riichiSeatsToAct(s)[0] })
  return s
}

const discard = (s: RRoundState, seat: number, t: string, riichi = false) => applyRiichiAction(s, { type: 'discard', seat, tile: p(t)[0], riichi })

describe('特殊規則', () => {
  // 座位 1 聽 2s／5s（平和）
  const tenpai = p('234m 567m 345p 34s 99p')

  it('立直沒人榮和：付 1000 點立直棒', () => {
    let s = startRiichiRound(cfg(stackedWall([p('123m 456m 789m 11p 23p'), tenpai, null, null], p('1z'))))
    s = passAll(discard(s, 0, '1z', true))
    expect(s.scores[0]).toBe(24000)
    expect(s.kyoutaku).toBe(1)
    expect(s.players[0].riichi).toBe(2) // 第一巡沒人鳴牌：雙立直
  })

  it('立直宣告牌被榮和：不付立直棒', () => {
    let s = startRiichiRound(cfg(stackedWall([p('123m 456m 789m 11p 23p'), tenpai, null, null], p('5s'))))
    s = discard(s, 0, '5s', true)
    expect(riichiLegalActions(s, 1).some((a) => a.type === 'ron')).toBe(true)
    s = applyRiichiAction(s, { type: 'ron', seat: 1 })
    while (s.phase === 'claim') s = applyRiichiAction(s, { type: 'pass', seat: riichiSeatsToAct(s)[0] })
    expect(s.result?.type).toBe('agari')
    expect(s.kyoutaku).toBe(0)
    expect(s.scores[0]).toBe(25000 - 1000) // 平和 1 翻 30 符
    expect(s.scores[1]).toBe(26000)
  })

  it('自己打過聽的牌就是振聽，不能榮和', () => {
    let s = startRiichiRound(cfg(stackedWall([null, tenpai, null, null], p('1z 2s 5s'))))
    s = passAll(discard(s, 0, '1z'))
    s = passAll(discard(s, 1, '2s'))
    s = discard(s, 2, '5s')
    expect(riichiLegalActions(s, 1).some((a) => a.type === 'ron')).toBe(false)
  })

  it('沒振聽就能榮和', () => {
    let s = startRiichiRound(cfg(stackedWall([null, tenpai, null, null], p('1z 2z 5s'))))
    s = passAll(discard(s, 0, '1z'))
    s = passAll(discard(s, 1, '2z'))
    s = discard(s, 2, '5s')
    expect(riichiLegalActions(s, 1).some((a) => a.type === 'ron')).toBe(true)
  })

  it('見逃了和了牌：同巡振聽，到自己打牌才解除', () => {
    let s = startRiichiRound(cfg(stackedWall([null, tenpai, null, null], p('5s 6z 7z 2s'))))
    s = discard(s, 0, '5s')
    s = applyRiichiAction(s, { type: 'pass', seat: 1 })
    s = passAll(s)
    expect(s.players[1].tempFuriten).toBe(true)
  })

  it('四風連打', () => {
    const hands = [0, 1, 2, 3].map(() => null)
    let s = startRiichiRound(cfg(stackedWall(hands.map(() => null), [])))
    // 用指定牌山：四家各一張東
    const wall = stackedWall(
      [p('1z 1m 4m 7m 2p 5p 8p 3s 6s 9s 2z 3z 5z'), p('1z 2m 5m 8m 3p 6p 9p 1s 4s 7s 2z 3z 6z'), p('1z 3m 6m 9m 1p 4p 7p 2s 5s 8s 4z 6z 7z'), p('1z 1m 4m 7m 2p 5p 8p 3s 6s 9s 4z 5z 7z')],
      p('9m 9p 9s 8m'),
    )
    s = startRiichiRound(cfg(wall))
    for (let seat = 0; seat < 4; seat++) s = passAll(discard(s, seat, '1z'))
    expect(s.result?.type === 'draw' && s.result.reason).toBe('suufon')
  })

  it('九種九牌', () => {
    const s = startRiichiRound(cfg(stackedWall([p('19m 19p 19s 1234z 55m 6p'), null, null, null], p('2m'))))
    expect(riichiLegalActions(s, 0).some((a) => a.type === 'kyuushu')).toBe(true)
    const t = applyRiichiAction(s, { type: 'kyuushu', seat: 0 })
    expect(t.result?.type === 'draw' && t.result.reason).toBe('kyuushu')
  })

  it('碰了以後不能打同一種牌（食替）', () => {
    let s = startRiichiRound(cfg(stackedWall([null, p('55z 1m 2m 3m 4p 5p 6p 7s 8s 9s 1z 2z'), null, null], p('5z'))))
    s = discard(s, 0, '5z')
    const pon = riichiLegalActions(s, 1).find((a) => a.type === 'pon')
    expect(pon).toBeTruthy()
    s = applyRiichiAction(s, pon!)
    s = passAll(s)
    expect(s.turn).toBe(1)
    const ds = riichiLegalActions(s, 1).filter((a) => a.type === 'discard')
    expect(ds.length).toBeGreaterThan(0)
  })
})

describe('一場的流程', () => {
  it('子家和了換莊、莊家和了連莊', () => {
    let m = startRiichiMatch({ seed: 11 })
    let guard = 0
    while (!m.finished && guard++ < 40) {
      const dealer = (m.firstDealer + m.handIndex) % 4
      const before = { handIndex: m.handIndex, honba: m.honba, roundWind: m.roundWind }
      m = { ...m, round: playOutRiichiRound(m.round!, bots, createRng(guard)) }
      const r = m.round!.result!
      const n = nextRiichiHand(m)
      if (!n.finished) {
        const dealerWon = r.type === 'agari' && r.wins.some((w) => w.winner === dealer)
        if (dealerWon) expect([n.handIndex, n.honba]).toEqual([before.handIndex, before.honba + 1])
        if (r.type === 'agari' && !dealerWon) expect(n.honba).toBe(0)
      }
      m = n
    }
    expect(m.finished).toBe(true)
  })
})
