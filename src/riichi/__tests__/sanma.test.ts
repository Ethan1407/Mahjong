import { describe, expect, it } from 'vitest'
import { createRng, shuffle } from '../../engine'
import {
  agariPayments,
  applyRiichiAction,
  decodeRiichiRecord,
  doraFromIndicator,
  finalPoints,
  getRiichiView,
  kindOf,
  parseRiichi as p,
  playOutRiichiMatch,
  pointsText,
  reviewRiichiRound,
  riichiAdvice,
  riichiBot,
  riichiFactsFromRecord,
  riichiLegalActions,
  riichiRecordOf,
  riichiSeatsToAct,
  riichiTileSet,
  SANMA_RULES,
  scoreAgari,
  startRiichiRound,
  type RBot,
  type RRoundConfig,
  type RRoundState,
  type Tile,
} from '..'

const bots: RBot[] = [riichiBot('hard'), riichiBot('normal'), riichiBot('easy')]
const NORTH = 30
const isRemoved = (k: Tile) => k >= 1 && k <= 7

function tileCount(s: RRoundState): number {
  let n = s.live.length + s.rinshan.length + 10
  for (const pl of s.players) {
    n += pl.hand.length + pl.river.filter((r) => !r.claimed).length + pl.kita.length
    n += pl.melds.reduce((a, m) => a + m.tiles.length, 0)
  }
  return n
}

describe('三麻的牌', () => {
  it('108 張：沒有 2–8 萬，赤寶牌是赤五筒、赤五條', () => {
    const set = riichiTileSet(2, 3)
    expect(set.length).toBe(108)
    expect(set.some((t) => isRemoved(kindOf(t)))).toBe(false)
    expect(set.filter((t) => t >= 34).sort()).toEqual([35, 36])
    expect(set.filter((t) => t === 0).length).toBe(4)
    expect(set.filter((t) => t === 8).length).toBe(4)
  })

  it('寶牌：1 萬指示 9 萬、9 萬指示 1 萬（四麻照舊）', () => {
    expect(doraFromIndicator(0, 3)).toBe(8)
    expect(doraFromIndicator(8, 3)).toBe(0)
    expect(doraFromIndicator(0, 4)).toBe(1)
    expect(doraFromIndicator(29, 3)).toBe(30)
  })
})

describe('三麻的計分', () => {
  const pay = (o: Partial<Parameters<typeof agariPayments>[0]>) =>
    agariPayments({ base: 2000, winner: 1, loser: null, dealer: 0, honba: 0, kyoutaku: 0, players: 3, honbaPoints: 1000, ...o })

  it('自摸折半：閒家滿貫自摸 3000／5000，合計和榮和一樣 8000', () => {
    expect(pay({})).toEqual([-5000, 8000, -3000])
    expect(pointsText(2000, false, true, 3)).toBe('3000／5000')
  })

  it('莊家滿貫自摸 6000 all', () => {
    expect(pay({ winner: 0 })).toEqual([12000, -6000, -6000])
    expect(pointsText(2000, true, true, 3)).toBe('6000 all')
  })

  it('有自摸損：缺席那家的份不付', () => {
    expect(pay({ tsumoLoss: true })).toEqual([-4000, 6000, -2000])
    expect(pointsText(2000, false, true, 3, true)).toBe('2000／4000')
  })

  it('小的手也進位到百：1 翻 30 符閒家自摸 400／600', () => {
    expect(pay({ base: 240 })).toEqual([-600, 1000, -400])
  })

  it('本場：榮和每本場 1000，自摸每家 500', () => {
    expect(pay({ loser: 2, honba: 2 })).toEqual([0, 10000, -10000])
    expect(pay({ honba: 1 })).toEqual([-5500, 9000, -3500])
  })

  it('北寶：每張 1 翻；西是指示牌時北也是寶牌', () => {
    const ctx = {
      hand: p('123p 456p 789s 234s 99p'),
      melds: [],
      winTile: p('9p')[0],
      tsumo: false,
      seatWind: 1,
      roundWind: 0,
      riichi: 1 as const,
      doraIndicators: p('3z'),
      players: 3,
      kita: [NORTH, NORTH],
    }
    const r = scoreAgari(ctx, SANMA_RULES)!
    expect(r.kita).toBe(2)
    expect(r.dora).toBe(2)
    expect(r.han).toBe(1 + 2 + 2)
  })

  it('北寶不是役：沒有役就算拔了北也不能和', () => {
    const r = scoreAgari(
      { hand: p('111p 456p 789s 99s 23s 1s'), melds: [], winTile: p('1s')[0], tsumo: false, seatWind: 1, roundWind: 0, riichi: 0, doraIndicators: p('3z'), players: 3, kita: [NORTH] },
      SANMA_RULES,
    )
    expect(r).toBeNull()
  })
})

/** 三麻的排好的牌山：三家的配牌（null = 隨機）、之後依序摸的牌，其餘隨機。 */
function stackedWall(hands: (Tile[] | null)[], draws: Tile[]): Tile[] {
  const pool = riichiTileSet(2, 3)
  const take = (t: Tile) => {
    const i = pool.indexOf(t)
    if (i < 0) throw new Error(`牌不夠：${t}`)
    pool.splice(i, 1)
    return t
  }
  const fixed = hands.map((h) => (h ? h.map(take) : null))
  const drawn = draws.map(take)
  const rest = shuffle(pool, createRng(5))
  const hs = fixed.map((h) => h ?? rest.splice(0, 13))
  const out: Tile[] = []
  for (let i = 0; i < 13; i++) for (let k = 0; k < 3; k++) out.push(hs[k][i])
  return [...out, ...drawn, ...rest]
}

const cfg = (wallTiles: Tile[]): RRoundConfig => ({ seed: 1, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [35000, 35000, 35000], rules: SANMA_RULES, wallTiles })

describe('三麻一局', () => {
  it('機器人自己打 150 局：牌數、點數守恆，沒有吃、沒有 2–8 萬，會拔北', () => {
    const rng = createRng(11)
    let kita = 0
    let agari = 0
    for (let seed = 1; seed <= 150; seed++) {
      const config: RRoundConfig = { seed, dealer: seed % 3, roundWind: 0, handIndex: 0, honba: seed % 3, kyoutaku: seed % 2, scores: [35000, 35000, 35000], rules: SANMA_RULES }
      let s = startRiichiRound(config)
      let steps = 0
      while (s.phase !== 'ended') {
        for (const seat of riichiSeatsToAct(s)) {
          if (!riichiSeatsToAct(s).includes(seat)) continue
          const legal = riichiLegalActions(s, seat)
          expect(legal.some((a) => a.type === 'chi')).toBe(false)
          const v = getRiichiView(s, seat)
          if (seat === 0 && s.phase === 'discard' && steps % 5 === 0) {
            const adv = riichiAdvice(v)
            for (const o of adv?.options ?? []) expect(o.effective.some(isRemoved)).toBe(false)
          }
          const a = bots[seat](v, rng)
          if (a.type === 'kita') kita++
          s = applyRiichiAction(s, a)
        }
        expect(tileCount(s)).toBe(108)
        if (++steps > 2000) throw new Error('沒結束')
      }
      const sum = s.scores.reduce((a, b) => a + b, 0) + s.kyoutaku * 1000
      expect(sum).toBe(105000 + config.kyoutaku * 1000)
      const r = s.result!
      if (r.type === 'agari') agari++
      else if (r.reason === 'exhaustive' && r.nagashi.length === 0) {
        const t = r.tenpai.filter(Boolean).length
        if (t === 1) expect(Math.max(...r.deltas)).toBe(2000)
        if (t === 2) expect(Math.min(...r.deltas)).toBe(-2000)
      }
      expect(s.players.every((pl) => pl.hand.every((x) => !isRemoved(kindOf(x))))).toBe(true)
    }
    expect(kita).toBeGreaterThan(50)
    expect(agari).toBeGreaterThan(50)
  }, 60000)

  it('拔北：北放到旁邊，從嶺上補一張，牌山少一張', () => {
    let s = startRiichiRound(cfg(stackedWall([p('123p 456p 789s 1s 23s 4z'), p('111p 456p 789p 11s 66z'), p('234p 567p 22s 345s 77z')], p('9s'))))
    expect(riichiLegalActions(s, 0).some((a) => a.type === 'kita')).toBe(true)
    const live = s.live.length
    s = applyRiichiAction(s, { type: 'kita', seat: 0 })
    expect(s.players[0].kita).toEqual([NORTH])
    expect(s.players[0].hand.length).toBe(14)
    expect(s.players[0].hand.some((t) => kindOf(t) === NORTH)).toBe(false)
    expect(s.rinshanDraw).toBe(true)
    expect(s.live.length).toBe(live - 1)
    expect(s.uninterrupted).toBe(true)
  })

  it('搶北：聽北的人可以榮和拔出來的北（不算搶槓）', () => {
    let s = startRiichiRound(cfg(stackedWall([p('123p 456p 789s 1s 23s 4z'), p('123p 456p 789p 111s 4z'), p('234p 567p 22s 345s 77z')], p('9s'))))
    s = applyRiichiAction(s, { type: 'kita', seat: 0 })
    expect(s.phase).toBe('claim')
    expect(riichiLegalActions(s, 1).some((a) => a.type === 'ron')).toBe(true)
    s = applyRiichiAction(s, { type: 'ron', seat: 1 })
    while (s.phase === 'claim') s = applyRiichiAction(s, { type: 'pass', seat: riichiSeatsToAct(s)[0] })
    const r = s.result!
    expect(r.type).toBe('agari')
    if (r.type !== 'agari') return
    expect(r.wins[0].winner).toBe(1)
    expect(r.wins[0].loser).toBe(0)
    expect(r.wins[0].result.yaku.some((y) => y.name === '搶槓')).toBe(false)
  })

  it('三麻不能吃：下家只有碰的選項', () => {
    let s = startRiichiRound(cfg(stackedWall([p('123p 456p 789s 1s 23s 5z'), p('23p 56p 789p 111s 66z 9s'), p('234p 567p 22s 345s 77z')], p('1p'))))
    s = applyRiichiAction(s, { type: 'discard', seat: 0, tile: p('1p')[0] })
    expect(riichiLegalActions(s, 1).some((a) => a.type === 'chi')).toBe(false)
  })
})

describe('三麻一場', () => {
  it('半莊打得完：每個場 3 局，最終成績加總為 0', () => {
    for (let seed = 1; seed <= 15; seed++) {
      const m = playOutRiichiMatch({ seed, firstDealer: seed % 3, rules: SANMA_RULES }, bots)
      expect(m.finished).toBe(true)
      expect(m.scores.length).toBe(3)
      expect(m.scores.reduce((a, b) => a + b, 0) + m.kyoutaku * 1000).toBe(105000)
      expect(m.history.every((h) => h.handIndex <= 2 && h.dealer <= 2)).toBe(true)
      const pts = finalPoints(m)
      expect(pts.length).toBe(3)
      expect(Math.abs(pts.reduce((a, b) => a + b, 0))).toBeLessThan(0.01)
    }
  }, 60000)

  it('牌譜：存起來再讀回、復盤、AI 解說的事實', () => {
    const m = playOutRiichiMatch({ seed: 4, rules: SANMA_RULES }, bots)
    const h = m.history[0]
    let s = startRiichiRound({ seed: h.seed, dealer: h.dealer, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [35000, 35000, 35000], rules: SANMA_RULES })
    for (const a of h.steps) s = applyRiichiAction(s, a)
    const record = decodeRiichiRecord(JSON.parse(JSON.stringify(riichiRecordOf(s))))
    const review = reviewRiichiRound(record, 0)
    expect(review.decisions.length).toBeGreaterThan(0)
    const d = review.decisions[0]
    const facts = riichiFactsFromRecord(record, d.stepIndex, 0)
    expect(facts.sanma).toBe(true)
    // 三麻的牌譜一定要 3 家的點數
    expect(() => decodeRiichiRecord({ ...record, config: { ...record.config, scores: [35000, 35000, 35000, 35000] } })).toThrow()
  })
})
