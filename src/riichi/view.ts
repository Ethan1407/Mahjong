/**
 * 某個座位看得到的局面（機器人、畫面、提示都用這個，不會看到別人的手牌和牌山）。
 */
import type { Tile } from '../engine'
import type { RiichiRules } from './rules'
import { doraIndicators, isFuriten, playerWaits, riichiLegalActions, seatWind, wallLeft, type RAction, type RPhase, type RRiverTile, type RRoundState, type Seat } from './round'
import type { RMeld } from './score'
import { availableKinds, kindOf } from './tiles'

export interface RSeatView {
  melds: RMeld[]
  river: RRiverTile[]
  handCount: number
  riichi: 0 | 1 | 2
  riichiIndex: number
  score: number
  wind: number
  /** 拔出來的北（三麻）。 */
  kita: Tile[]
}

export interface RView {
  seat: Seat
  hand: Tile[]
  /** 自己現在的聽牌（牌種；暗手 3n+1 張時才有）。 */
  waits: Tile[]
  furiten: boolean
  seats: RSeatView[]
  dealer: Seat
  roundWind: number
  honba: number
  kyoutaku: number
  doraIndicators: Tile[]
  wallLeft: number
  turn: Seat
  phase: RPhase
  drewThisTurn: boolean
  lastDrawn: Tile | null
  /** 等大家回應的那張牌。 */
  pendingTile: Tile | null
  pendingFrom: Seat | null
  pendingKind: 'discard' | 'kakan' | 'ankan' | 'kita' | null
  legal: RAction[]
  rules: RiichiRules
  /** 牌山裡有的牌種（三麻沒有 2–8 萬）；四麻是 undefined。 */
  avail: boolean[] | undefined
}

export function getRiichiView(s: RRoundState, seat: Seat): RView {
  const me = s.players[seat]
  return {
    seat,
    hand: [...me.hand],
    waits: me.hand.length % 3 === 1 ? playerWaits(me, s.rules.players) : [],
    furiten: me.hand.length % 3 === 1 ? isFuriten(me) : false,
    seats: s.players.map((p, i) => ({
      melds: p.melds,
      river: p.river,
      handCount: p.hand.length,
      riichi: p.riichi,
      riichiIndex: p.riichiIndex,
      score: s.scores[i],
      wind: seatWind(s, i),
      kita: p.kita,
    })),
    dealer: s.config.dealer,
    roundWind: s.config.roundWind,
    honba: s.config.honba,
    kyoutaku: s.kyoutaku,
    doraIndicators: doraIndicators(s),
    wallLeft: wallLeft(s),
    turn: s.turn,
    phase: s.phase,
    drewThisTurn: s.turn === seat && s.drewThisTurn,
    lastDrawn: s.turn === seat ? s.lastDrawn : null,
    pendingTile: s.pending?.tile ?? null,
    pendingFrom: s.pending?.from ?? null,
    pendingKind: s.pending?.kind ?? null,
    legal: riichiLegalActions(s, seat),
    rules: s.rules,
    avail: availableKinds(s.rules.players),
  }
}

/** 看得到的每種牌張數（自己的手牌、所有牌河、所有副露、拔北、寶牌指示牌）。三麻沒有的牌種算 4 張（摸不到）。 */
export function riichiVisibleCounts(v: RView): number[] {
  const c = new Array(34).fill(0)
  for (const t of v.hand) c[kindOf(t)]++
  for (const st of v.seats) {
    for (const r of st.river) if (!r.claimed) c[kindOf(r.tile)]++
    for (const m of st.melds) for (const t of m.tiles) c[kindOf(t)]++
    for (const t of st.kita) c[kindOf(t)]++
  }
  for (const t of v.doraIndicators) c[kindOf(t)]++
  return c.map((n, k) => (v.avail && !v.avail[k] ? 4 : Math.min(4, n)))
}
