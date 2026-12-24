import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import {
  buildRiichiFacts,
  getRiichiView,
  parseRiichi as p,
  playOutRiichiRound,
  replayRiichiRound,
  reviewRiichiRound,
  riichiBot,
  riichiFactsFromRecord,
  riichiRecordOf,
  riichiTileSet,
  simulateRiichiClaimOdds,
  simulateRiichiOdds,
  startRiichiRound,
  SANMA_RULES,
  type RRoundState,
  type Tile,
} from '..'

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

const k = (s: string) => p(s)[0]

describe('日麻和了率模擬', () => {
  it('同樣的種子結果一樣；聽牌的打法比打完 1 向聽的高', () => {
    const v = getRiichiView(roundWith('123m 456m 789p 23s 99s', '1z'), 0)
    const a = simulateRiichiOdds(v, [k('1z'), k('9p')], { trials: 300, seed: 7 })
    const b = simulateRiichiOdds(v, [k('1z'), k('9p')], { trials: 300, seed: 7 })
    expect(a).toEqual(b)
    const [tenpai, back] = a
    expect(tenpai.kind).toBe(k('1z'))
    expect(tenpai.winRate).toBeGreaterThan(back.winRate + 0.1)
    expect(tenpai.tsumoRate).toBeLessThanOrEqual(tenpai.winRate)
    expect(tenpai.avgPoints).toBeGreaterThanOrEqual(1000)
    expect(tenpai.expectedPoints).toBeCloseTo(tenpai.winRate * tenpai.avgPoints!, 6)
    // 累計和了率最後一格就是和了率
    expect(tenpai.byTurn[tenpai.byTurn.length - 1]).toBeCloseTo(tenpai.winRate, 6)
  })

  it('副露了又沒有役的聽牌：幾乎和不了（只剩海底、河底）', () => {
    const s0 = roundWith('123m 456p 789s 34s 99p', '5z')
    // 把 123m 改成吃來的（副露），手上剩 11 張
    const hand = [...s0.players[0].hand]
    for (const t of p('1m 2m 3m')) hand.splice(hand.indexOf(t), 1)
    const s: RRoundState = { ...s0, players: s0.players.map((pl, i) => (i === 0 ? { ...pl, hand, melds: [{ type: 'chi', tiles: p('1m 2m 3m'), from: 3, called: k('1m') }] } : pl)) }
    const v = getRiichiView(s, 0)
    // 打白聽 2s5s，可是沒有役（有 1m、9p、9s，不是斷么九；不是門前）
    const [open] = simulateRiichiOdds(v, [k('5z')], { trials: 300, seed: 3 })
    const [menzen] = simulateRiichiOdds(getRiichiView(roundWith('123m 456p 789s 34s 99p', '5z'), 0), [k('5z')], { trials: 300, seed: 3 })
    expect(open.winRate).toBeLessThan(0.05)
    expect(menzen.winRate).toBeGreaterThan(open.winRate + 0.15)
  })

  it('別人先和的機率會讓和了率變低', () => {
    const v = getRiichiView(roundWith('123m 456m 789p 23s 99s', '1z'), 0)
    const [withOthers] = simulateRiichiOdds(v, [k('1z')], { trials: 300, seed: 2 })
    const [alone] = simulateRiichiOdds(v, [k('1z')], { trials: 300, seed: 2, othersWin: false })
    expect(alone.winRate).toBeGreaterThan(withOthers.winRate)
  })

  it('三麻也能模擬（牌山沒有 2–8 萬）', () => {
    const s = startRiichiRound({ seed: 11, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [35000, 35000, 35000], rules: SANMA_RULES })
    const v = getRiichiView(s, 0)
    const odds = simulateRiichiOdds(v, undefined, { trials: 100, seed: 1 })
    expect(odds.length).toBeGreaterThan(0)
    for (const o of odds) {
      expect(o.winRate).toBeGreaterThanOrEqual(0)
      expect(o.winRate).toBeLessThanOrEqual(1)
      expect(o.byTurn.length).toBeLessThanOrEqual(Math.floor(v.wallLeft / 3))
    }
  })

  it('鳴牌的模擬：和選項同順序，每種都有結果', () => {
    // 找一局有人能鳴牌的局面
    for (let seed = 1; seed < 200; seed++) {
      const s = playOutRiichiRound(startRiichiRound({ seed, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000] }), [0, 1, 2, 3].map(() => riichiBot('normal')), createRng(seed))
      const record = riichiRecordOf(s)
      const review = reviewRiichiRound(record, 0)
      const d = review.decisions.find((x) => x.kind === 'claim' && x.claim && !x.claim.options.some((o) => o.action.type === 'ron'))
      if (!d) continue
      const states = replayRiichiRound(record)
      const odds = simulateRiichiClaimOdds(getRiichiView(states[d.stepIndex], 0), d.claim!, { trials: 100, seed: 1 })
      expect(odds.length).toBe(d.claim!.options.length)
      odds.forEach((o) => expect(o).not.toBeNull())
      return
    }
    throw new Error('找不到能鳴牌的局面')
  })

  it('含和了率的復盤：每一手打牌都有模擬，解說事實帶上和了率', () => {
    const s = playOutRiichiRound(startRiichiRound({ seed: 21, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000] }), [0, 1, 2, 3].map(() => riichiBot('normal')), createRng(21))
    const record = riichiRecordOf(s)
    const full = reviewRiichiRound(record, 0, { odds: 'all' })
    const discards = full.decisions.filter((d) => d.kind === 'discard' && d.advice)
    expect(discards.length).toBeGreaterThan(0)
    for (const d of discards) expect(d.odds?.length).toBe(d.advice!.options.length)
    // 伺服器只算那一手，種子一樣，結果和畫面一樣
    const d = discards[0]
    const facts = riichiFactsFromRecord(record, d.stepIndex, 0)
    const states = replayRiichiRound(record)
    expect(facts).toEqual(buildRiichiFacts(d, states[d.stepIndex], 0))
    expect(facts.options.find((o) => o.played)?.winPct).not.toBeNull()
  })
})
