/**
 * 日麻的一局（規則見 docs/RULES_RIICHI.md）。
 *
 * 狀態機和台麻的 game/round.ts 一樣：applyAction 收一個動作，回傳新的狀態（不改舊的）；
 * 摸牌、嶺上牌、翻寶牌都由牌山自動處理，所以有了種子和動作紀錄（steps）就能重播一局。
 *
 * 牌山：136 張洗好後，每家發 13 張，最後 14 張是王牌（4 張嶺上牌 + 5 組寶牌／裏寶牌指示牌）。
 * 槓了以後從嶺上補一張，牌山最後一張移進王牌，所以能摸的牌少一張。
 *
 * 三人麻將（rules.players = 3）：108 張（沒有 2–8 萬）、不能吃、沒有四風連打和四家立直；
 * 拔北（rules.kita）：把北拿出來放旁邊當北寶，和槓一樣從嶺上補一張，別人可以搶北榮和（不算搶槓）。
 */
import { createRng, shuffle, type Tile } from '../engine'
import { isAgariShape, riichiWaits, YAOCHU } from './hand'
import { DEFAULT_RIICHI_RULES, type RiichiRules } from './rules'
import { agariPayments, isOpenMeld, scoreAgari, type AgariContext, type AgariResult, type RMeld } from './score'
import { availableKinds, isRed, kindCounts, kindOf, NORTH, riichiTileSet, sortHand, isYaochu } from './tiles'

export type Seat = number

export type RAction =
  /** riichi：打這張牌宣告立直。 */
  | { type: 'discard'; seat: Seat; tile: Tile; riichi?: boolean }
  | { type: 'tsumo'; seat: Seat }
  | { type: 'ankan'; seat: Seat; kind: Tile }
  | { type: 'kakan'; seat: Seat; kind: Tile }
  /** 拔北（三麻）。 */
  | { type: 'kita'; seat: Seat }
  /** 九種九牌（途中流局）。 */
  | { type: 'kyuushu'; seat: Seat }
  | { type: 'ron'; seat: Seat }
  | { type: 'pon'; seat: Seat; tiles: [Tile, Tile] }
  | { type: 'minkan'; seat: Seat }
  | { type: 'chi'; seat: Seat; tiles: [Tile, Tile] }
  | { type: 'pass'; seat: Seat }

export type RActionType = RAction['type']

export interface RRiverTile {
  tile: Tile
  /** 被別人吃碰槓榮和走了。 */
  claimed: boolean
  /** 宣告立直的那張（橫放）。 */
  riichi: boolean
  /** 摸切（摸到就打）。 */
  tsumogiri: boolean
}

export interface RPlayer {
  hand: Tile[]
  melds: RMeld[]
  river: RRiverTile[]
  /** 0 沒立直、1 立直、2 雙立直。 */
  riichi: 0 | 1 | 2
  /** 立直那張在牌河的位置。 */
  riichiIndex: number
  ippatsu: boolean
  /** 同巡振聽（見逃了和了牌，到自己下次打牌前不能榮和）。 */
  tempFuriten: boolean
  /** 立直後見逃了和了牌：之後都不能榮和。 */
  riichiFuriten: boolean
  /** 吃碰後不能打的牌種（食替）。 */
  kuikae: Tile[]
  /** 打牌次數。 */
  discards: number
  /** 拔出來的北（三麻）。 */
  kita: Tile[]
  /** 包牌：哪個役滿由誰負責（碰、明槓讓役滿確定的那一張是誰打的）。 */
  pao: RPao[]
}

export type PaoYaku = '大三元' | '大四喜' | '四槓子'

export interface RPao {
  yaku: PaoYaku
  /** 要負責的人。 */
  seat: Seat
}

export type RPhase = 'discard' | 'claim' | 'ended'

export interface RPending {
  tile: Tile
  from: Seat
  /** discard：等大家回應打出的牌；kakan／ankan：等大家決定要不要搶槓；kita：要不要搶北。 */
  kind: 'discard' | 'kakan' | 'ankan' | 'kita'
  options: RAction[][]
  responses: (RAction | null)[]
}

export interface RWin {
  winner: Seat
  /** 放銃者；自摸為 null。 */
  loser: Seat | null
  tile: Tile
  result: AgariResult
  /** 這一家和了的點數變化。 */
  deltas: number[]
  /** 包牌：這次和了裡由別人負責的役滿。 */
  pao?: RPao[]
}

export type DrawReason = 'exhaustive' | 'kyuushu' | 'suufon' | 'suukan' | 'suucha' | 'sanchahou'

export const DRAW_NAMES: Record<DrawReason, string> = {
  exhaustive: '荒牌流局',
  kyuushu: '九種九牌',
  suufon: '四風連打',
  suukan: '四槓散了',
  suucha: '四家立直',
  sanchahou: '三家和了',
}

export type RRoundResult =
  | { type: 'agari'; wins: RWin[]; deltas: number[]; uraIndicators: Tile[] }
  | {
      type: 'draw'
      reason: DrawReason
      /** 荒牌流局時誰聽牌。 */
      tenpai: boolean[]
      /** 流局滿貫的人。 */
      nagashi: Seat[]
      deltas: number[]
    }

export interface RRoundConfig {
  seed: number
  dealer: Seat
  /** 場風：0 東、1 南。 */
  roundWind: number
  /** 第幾局（0 起算，東一局 = 0）。顯示用。 */
  handIndex: number
  honba: number
  /** 桌上的立直棒。 */
  kyoutaku: number
  scores: number[]
  rules?: Partial<RiichiRules>
  /** 測試用：指定牌山順序（發牌從頭開始，最後 14 張是王牌）。四麻 136 張、三麻 108 張。 */
  wallTiles?: Tile[]
}

export type RGameEvent =
  | { type: 'draw'; seat: Seat; tile: Tile; rinshan: boolean }
  | { type: 'discard'; seat: Seat; tile: Tile; riichi: boolean }
  | { type: 'call'; seat: Seat; meld: RMeld }
  | { type: 'dora'; indicator: Tile }
  | { type: 'riichi'; seat: Seat }
  | { type: 'kita'; seat: Seat; tile: Tile }
  | { type: 'end' }

export interface RRoundState {
  config: RRoundConfig
  rules: RiichiRules
  live: Tile[]
  rinshan: Tile[]
  /** 5 張寶牌指示牌（只有前 doraCount 張翻開）、5 張裏寶牌指示牌。 */
  indicators: Tile[]
  ura: Tile[]
  doraCount: number
  /** 明槓、加槓後要等打牌才翻的寶牌。 */
  pendingDora: number
  players: RPlayer[]
  scores: number[]
  kyoutaku: number
  turn: Seat
  phase: RPhase
  drewThisTurn: boolean
  lastDrawn: Tile | null
  /** 剛摸進來的是嶺上牌。 */
  rinshanDraw: boolean
  /** 到目前為止沒有人吃碰槓（第一巡：雙立直、天和地和、九種九牌、四風連打用）。 */
  uninterrupted: boolean
  /** 宣告立直、還沒確定（那張牌沒人榮和才付立直棒）。 */
  riichiPending: Seat | null
  /** 每一家槓的次數。 */
  kans: number[]
  pending: RPending | null
  result: RRoundResult | null
  log: RGameEvent[]
  steps: RAction[]
}

/** 人數。 */
export const playerCount = (s: RRoundState) => s.rules.players
export const nextSeat = (s: Seat, players = 4) => (s + 1) % players
export const seatWind = (s: RRoundState, seat: Seat) => (seat - s.config.dealer + s.rules.players) % s.rules.players
/** 0 … n−1。 */
const seatsOf = (s: RRoundState) => [...Array(s.rules.players).keys()]

const removeTile = (hand: Tile[], t: Tile) => {
  const i = hand.indexOf(t)
  if (i < 0) throw new Error(`手上沒有 ${t}`)
  hand.splice(i, 1)
}

/** 移除一張牌種是 k 的牌（優先移除普通的，留著赤五）。 */
const removeKind = (hand: Tile[], k: Tile): Tile => {
  let i = hand.findIndex((t) => t === k)
  if (i < 0) i = hand.findIndex((t) => kindOf(t) === k)
  if (i < 0) throw new Error(`手上沒有牌種 ${k}`)
  return hand.splice(i, 1)[0]
}

export function cloneRiichiRound(s: RRoundState): RRoundState {
  return {
    ...s,
    live: [...s.live],
    rinshan: [...s.rinshan],
    players: s.players.map((p) => ({ ...p, hand: [...p.hand], melds: p.melds.map((m) => ({ ...m, tiles: [...m.tiles] })), river: p.river.map((r) => ({ ...r })), kuikae: [...p.kuikae], kita: [...p.kita] })),
    scores: [...s.scores],
    kans: [...s.kans],
    pending: s.pending ? { ...s.pending, options: s.pending.options.map((o) => [...o]), responses: [...s.pending.responses] } : null,
    log: [...s.log],
    steps: [...s.steps],
  }
}

export function startRiichiRound(config: RRoundConfig): RRoundState {
  const rules = { ...DEFAULT_RIICHI_RULES, ...config.rules }
  const n = rules.players
  const tiles = config.wallTiles ? [...config.wallTiles] : shuffle(riichiTileSet(rules.akaDora, n), createRng(config.seed))
  const size = n === 3 ? 108 : 136
  if (tiles.length !== size) throw new Error(`牌山要 ${size} 張`)
  if (config.scores.length !== n) throw new Error(`點數要有 ${n} 家`)
  const dead = tiles.splice(tiles.length - 14, 14)
  const players: RPlayer[] = [...Array(n).keys()].map(() => ({
    hand: [],
    melds: [],
    river: [],
    riichi: 0,
    riichiIndex: -1,
    ippatsu: false,
    tempFuriten: false,
    riichiFuriten: false,
    kuikae: [],
    discards: 0,
    kita: [],
    pao: [],
  }))
  for (let i = 0; i < 13; i++) for (let k = 0; k < n; k++) players[(config.dealer + k) % n].hand.push(tiles.shift()!)
  for (const p of players) p.hand = sortHand(p.hand)
  const s: RRoundState = {
    config,
    rules,
    live: tiles,
    rinshan: dead.slice(0, 4),
    indicators: [4, 6, 8, 10, 12].map((i) => dead[i]),
    ura: [5, 7, 9, 11, 13].map((i) => dead[i]),
    doraCount: 1,
    pendingDora: 0,
    players,
    scores: [...config.scores],
    kyoutaku: config.kyoutaku,
    turn: config.dealer,
    phase: 'discard',
    drewThisTurn: false,
    lastDrawn: null,
    rinshanDraw: false,
    uninterrupted: true,
    riichiPending: null,
    kans: new Array(n).fill(0),
    pending: null,
    result: null,
    log: [{ type: 'dora', indicator: dead[4] }],
    steps: [],
  }
  drawFor(s, config.dealer, false)
  return s
}

function drawFor(s: RRoundState, seat: Seat, rinshan: boolean) {
  const tile = rinshan ? s.rinshan.shift()! : s.live.shift()!
  // 補了嶺上牌後，牌山最後一張移進王牌（補到嶺上牌的最後面）
  if (rinshan) s.rinshan.push(s.live.pop()!)
  const p = s.players[seat]
  p.hand = sortHand([...p.hand, tile])
  s.turn = seat
  s.phase = 'discard'
  s.drewThisTurn = true
  s.lastDrawn = tile
  s.rinshanDraw = rinshan
  s.log.push({ type: 'draw', seat, tile, rinshan })
}

export const doraIndicators = (s: RRoundState) => s.indicators.slice(0, s.doraCount)
const totalKans = (s: RRoundState) => s.kans.reduce((a, b) => a + b, 0)

/** 這家牌河裡的牌種（振聽用）。 */
const riverKinds = (p: RPlayer) => new Set(p.river.map((r) => kindOf(r.tile)))

const isMenzen = (p: RPlayer) => !p.melds.some(isOpenMeld)

/** 暗手 3n+1 張時的聽牌（牌種）。 */
export const playerWaits = (p: RPlayer, players = 4) => riichiWaits(kindCounts(p.hand), p.melds.length, availableKinds(players))

export function isFuriten(p: RPlayer): boolean {
  if (p.tempFuriten || p.riichiFuriten) return true
  const river = riverKinds(p)
  return playerWaits(p).some((w) => river.has(w))
}

function agariContext(s: RRoundState, seat: Seat, winTile: Tile, tsumo: boolean, extra: Partial<AgariContext> = {}): AgariContext {
  const p = s.players[seat]
  const firstDraw = tsumo && s.uninterrupted && p.discards === 0 && !s.rinshanDraw
  return {
    hand: tsumo ? [...p.hand] : [...p.hand, winTile],
    melds: p.melds,
    winTile,
    tsumo,
    seatWind: seatWind(s, seat),
    roundWind: s.config.roundWind,
    riichi: p.riichi,
    ippatsu: p.ippatsu,
    rinshan: tsumo && s.rinshanDraw,
    haitei: tsumo && !s.rinshanDraw && s.live.length === 0,
    houtei: !tsumo && !extra.chankan && s.live.length === 0,
    tenhou: firstDraw && seat === s.config.dealer,
    chiihou: firstDraw && seat !== s.config.dealer,
    doraIndicators: doraIndicators(s),
    uraIndicators: s.ura.slice(0, s.doraCount),
    players: s.rules.players,
    kita: p.kita,
    ...extra,
  }
}

/** 榮和這張牌的結果（不能和就是 null）。 */
function ronResult(s: RRoundState, seat: Seat, tile: Tile, kind: RPending['kind']): AgariResult | null {
  const p = s.players[seat]
  const counts = kindCounts([...p.hand, tile])
  if (!isAgariShape(counts, p.melds.length)) return null
  if (isFuriten(p)) return null
  // 搶北不算搶槓
  const r = scoreAgari(agariContext(s, seat, tile, false, { chankan: kind === 'kakan' || kind === 'ankan' }), s.rules)
  // 搶暗槓只有國士無雙可以
  if (r && kind === 'ankan' && !r.yaku.some((y) => y.name.startsWith('國士無雙'))) return null
  return r
}

function tsumoResult(s: RRoundState, seat: Seat): AgariResult | null {
  const p = s.players[seat]
  if (!isAgariShape(kindCounts(p.hand), p.melds.length)) return null
  return scoreAgari(agariContext(s, seat, s.lastDrawn!, true), s.rules)
}

// ─────────────────────────── 合法動作 ───────────────────────────

/** 打牌時可以宣告立直的牌（打掉以後聽牌）。 */
function riichiDiscards(s: RRoundState, seat: Seat): Tile[] {
  const p = s.players[seat]
  // 要留至少一巡可以摸的牌（四麻 4 張、三麻 3 張）
  if (p.riichi > 0 || !isMenzen(p) || s.scores[seat] < 1000 || s.live.length < s.rules.players) return []
  const out: Tile[] = []
  for (const t of new Set(p.hand)) {
    const rest = [...p.hand]
    removeTile(rest, t)
    if (riichiWaits(kindCounts(rest), p.melds.length, availableKinds(s.rules.players)).length > 0) out.push(t)
  }
  return out
}

/** 立直後的暗槓：不能改變聽牌（簡化：槓之前和之後聽的牌一樣，而且槓的是剛摸進來的牌）。 */
function riichiAnkanOk(p: RPlayer, kind: Tile, drawn: Tile): boolean {
  if (kindOf(drawn) !== kind) return false
  const before = [...p.hand]
  removeTile(before, drawn)
  const after = before.filter((t) => kindOf(t) !== kind)
  const w1 = riichiWaits(kindCounts(before), p.melds.length)
  const w2 = riichiWaits(kindCounts(after), p.melds.length + 1)
  return w1.length > 0 && w1.join() === w2.join()
}

function turnActions(s: RRoundState, seat: Seat): RAction[] {
  const p = s.players[seat]
  const out: RAction[] = []
  if (s.drewThisTurn && tsumoResult(s, seat)) out.push({ type: 'tsumo', seat })
  if (s.drewThisTurn && s.uninterrupted && p.discards === 0 && new Set(p.hand.map(kindOf).filter(isYaochu)).size >= 9 && s.rules.abortiveDraws) {
    out.push({ type: 'kyuushu', seat })
  }
  // 拔北：手上有北就可以拔（立直後只能拔剛摸到的北，聽牌不會變）
  if (canKita(s) && s.drewThisTurn && s.live.length > 0 && (p.riichi === 0 ? p.hand.some((t) => kindOf(t) === NORTH) : kindOf(s.lastDrawn!) === NORTH)) {
    out.push({ type: 'kita', seat })
  }
  const canKan = s.drewThisTurn && s.live.length > 0 && totalKans(s) < 4
  if (canKan) {
    const counts = kindCounts(p.hand)
    for (let k = 0; k < 34; k++) {
      if (counts[k] === 4 && (p.riichi === 0 || riichiAnkanOk(p, k, s.lastDrawn!))) out.push({ type: 'ankan', seat, kind: k })
    }
    if (p.riichi === 0) {
      for (const m of p.melds) if (m.type === 'pon' && counts[kindOf(m.tiles[0])] > 0) out.push({ type: 'kakan', seat, kind: kindOf(m.tiles[0]) })
    }
  }
  if (p.riichi > 0 && s.drewThisTurn) {
    out.push({ type: 'discard', seat, tile: s.lastDrawn! })
    return out
  }
  const riichiOk = new Set(riichiDiscards(s, seat))
  for (const t of new Set(p.hand)) {
    if (p.kuikae.includes(kindOf(t))) continue
    out.push({ type: 'discard', seat, tile: t })
    if (riichiOk.has(t)) out.push({ type: 'discard', seat, tile: t, riichi: true })
  }
  return out
}

/** 打牌後 tiles 以外還有可以打的牌（食替限制）。 */
function hasLegalDiscardAfterCall(hand: Tile[], used: Tile[], banned: Tile[]): boolean {
  const rest = [...hand]
  for (const t of used) removeTile(rest, t)
  return rest.some((t) => !banned.includes(kindOf(t)))
}

/** 吃碰用哪兩張的所有組合（赤五不同算不同組合）。 */
function pairsOf(hand: Tile[], a: Tile, b: Tile): [Tile, Tile][] {
  const physA = [...new Set(hand.filter((t) => kindOf(t) === a))]
  const out: [Tile, Tile][] = []
  for (const x of physA) {
    const rest = [...hand]
    removeTile(rest, x)
    for (const y of new Set(rest.filter((t) => kindOf(t) === b))) {
      if (a === b && out.some(([p, q]) => (p === y && q === x) || (p === x && q === y))) continue
      out.push([x, y])
    }
  }
  return out
}

/** 吃碰之後不能打的牌種。 */
function kuikaeBan(type: 'chi' | 'pon', claimed: Tile, used: [Tile, Tile]): Tile[] {
  const k = kindOf(claimed)
  if (type === 'pon') return [k]
  const [a, b] = used.map(kindOf).sort((x, y) => x - y)
  const ban = [k]
  // 兩面吃：另一頭的牌也不能打（例如用 45 吃 3，不能打 6）
  if (b === a + 1) {
    if (k === a - 1 && b % 9 !== 8) ban.push(b + 1)
    if (k === b + 1 && a % 9 !== 0) ban.push(a - 1)
  }
  return ban
}

function claimOptions(s: RRoundState, seat: Seat, tile: Tile, from: Seat, kind: RPending['kind']): RAction[] {
  if (seat === from) return []
  const p = s.players[seat]
  const out: RAction[] = []
  if (ronResult(s, seat, tile, kind)) out.push({ type: 'ron', seat })
  if (kind !== 'discard' || p.riichi > 0 || s.live.length === 0) return out
  const k = kindOf(tile)
  const counts = kindCounts(p.hand)
  if (counts[k] >= 2) {
    for (const pair of pairsOf(p.hand, k, k)) {
      if (hasLegalDiscardAfterCall(p.hand, pair, kuikaeBan('pon', tile, pair))) out.push({ type: 'pon', seat, tiles: pair })
    }
  }
  if (counts[k] === 3 && totalKans(s) < 4) out.push({ type: 'minkan', seat })
  // 三麻不能吃
  if (s.rules.players === 4 && seat === nextSeat(from) && k < 27) {
    const r = k % 9
    const combos: [number, number][] = []
    if (r >= 2) combos.push([k - 2, k - 1])
    if (r >= 1 && r <= 7) combos.push([k - 1, k + 1])
    if (r <= 6) combos.push([k + 1, k + 2])
    for (const [a, b] of combos) {
      if (counts[a] === 0 || counts[b] === 0) continue
      for (const pair of pairsOf(p.hand, a, b)) {
        if (hasLegalDiscardAfterCall(p.hand, pair, kuikaeBan('chi', tile, pair))) out.push({ type: 'chi', seat, tiles: pair })
      }
    }
  }
  return out
}

export function riichiLegalActions(s: RRoundState, seat: Seat): RAction[] {
  if (s.phase === 'ended') return []
  if (s.phase === 'discard') return s.turn === seat ? turnActions(s, seat) : []
  const pend = s.pending!
  if (pend.responses[seat] !== null || pend.options[seat].length === 0) return []
  return [...pend.options[seat], { type: 'pass', seat }]
}

export function sameRAction(a: RAction, b: RAction): boolean {
  if (a.type !== b.type || a.seat !== b.seat) return false
  if (a.type === 'discard' && b.type === 'discard') return a.tile === b.tile && !!a.riichi === !!b.riichi
  if ((a.type === 'ankan' || a.type === 'kakan') && (b.type === 'ankan' || b.type === 'kakan')) return a.kind === b.kind
  if ((a.type === 'chi' || a.type === 'pon') && (b.type === 'chi' || b.type === 'pon')) return a.tiles.join() === b.tiles.join()
  return true
}

/** 現在要等哪些座位做決定。 */
export function riichiSeatsToAct(s: RRoundState): Seat[] {
  if (s.phase === 'ended') return []
  if (s.phase === 'discard') return [s.turn]
  return seatsOf(s).filter((seat) => s.pending!.responses[seat] === null && s.pending!.options[seat].length > 0)
}

// ─────────────────────────── 執行動作 ───────────────────────────

export function applyRiichiAction(state: RRoundState, action: RAction): RRoundState {
  if (!riichiLegalActions(state, action.seat).some((a) => sameRAction(a, action))) {
    throw new Error(`不合法的動作：${JSON.stringify(action)}`)
  }
  const s = cloneRiichiRound(state)
  s.steps.push(action)
  if (s.phase === 'claim') {
    s.pending!.responses[action.seat] = action
    if (riichiSeatsToAct(s).length === 0) resolveClaims(s)
    return s
  }
  const p = s.players[action.seat]
  switch (action.type) {
    case 'tsumo': {
      const result = tsumoResult(s, action.seat)!
      finishAgari(s, [{ winner: action.seat, loser: null, tile: s.lastDrawn!, result }])
      break
    }
    case 'kyuushu':
      finishDraw(s, 'kyuushu')
      break
    case 'discard':
      discard(s, action.seat, action.tile, !!action.riichi)
      break
    case 'ankan': {
      const tiles = p.hand.filter((t) => kindOf(t) === action.kind)
      p.hand = p.hand.filter((t) => kindOf(t) !== action.kind)
      p.melds.push({ type: 'ankan', tiles })
      s.kans[action.seat]++
      breakFirstGo(s)
      s.log.push({ type: 'call', seat: action.seat, meld: p.melds[p.melds.length - 1] })
      revealDora(s, 1)
      // 國士無雙可以搶暗槓
      openRobbing(s, action.seat, tiles[0], 'ankan')
      break
    }
    case 'kakan': {
      const tile = removeKind(p.hand, action.kind)
      const m = p.melds.find((x) => x.type === 'pon' && kindOf(x.tiles[0]) === action.kind)!
      m.type = 'kakan'
      m.tiles = [...m.tiles, tile]
      s.kans[action.seat]++
      breakFirstGo(s)
      s.log.push({ type: 'call', seat: action.seat, meld: m })
      s.pendingDora++
      openRobbing(s, action.seat, tile, 'kakan')
      break
    }
    case 'kita': {
      // 立直中拔的是剛摸的那張；不然先拔普通的北
      const tile = p.riichi > 0 ? s.lastDrawn! : removeKind(p.hand, NORTH)
      if (p.riichi > 0) removeTile(p.hand, tile)
      p.kita.push(tile)
      s.log.push({ type: 'kita', seat: action.seat, tile })
      // 拔北不是鳴牌：不破門前，也不會讓一發、第一巡消失
      openRobbing(s, action.seat, tile, 'kita')
      break
    }
  }
  return s
}

export const applyRiichiIfLegal = (s: RRoundState, a: RAction) => (riichiLegalActions(s, a.seat).some((x) => sameRAction(x, a)) ? applyRiichiAction(s, a) : s)

function revealDora(s: RRoundState, n: number) {
  for (let i = 0; i < n && s.doraCount < 5; i++) {
    s.log.push({ type: 'dora', indicator: s.indicators[s.doraCount] })
    s.doraCount++
  }
}

function breakFirstGo(s: RRoundState) {
  s.uninterrupted = false
  for (const p of s.players) p.ippatsu = false
}

/** 加槓、暗槓時問大家要不要搶槓；沒人能搶就直接補嶺上牌。 */
function openRobbing(s: RRoundState, seat: Seat, tile: Tile, kind: 'kakan' | 'ankan' | 'kita') {
  const options = seatsOf(s).map((x) => claimOptions(s, x, tile, seat, kind))
  if (options.every((o) => o.length === 0)) {
    afterKan(s, seat)
    return
  }
  s.phase = 'claim'
  s.drewThisTurn = false
  s.pending = { tile, from: seat, kind, options, responses: options.map(() => null) }
}

function afterKan(s: RRoundState, seat: Seat) {
  s.pending = null
  drawFor(s, seat, true)
}

function discard(s: RRoundState, seat: Seat, tile: Tile, riichi: boolean) {
  const p = s.players[seat]
  const tsumogiri = s.drewThisTurn && tile === s.lastDrawn
  removeTile(p.hand, tile)
  p.hand = sortHand(p.hand)
  p.river.push({ tile, claimed: false, riichi, tsumogiri })
  p.kuikae = []
  p.tempFuriten = false
  p.ippatsu = false
  if (riichi) {
    p.riichi = s.uninterrupted && p.discards === 0 ? 2 : 1
    p.riichiIndex = p.river.length - 1
    p.ippatsu = true
    s.riichiPending = seat
  }
  p.discards++
  s.log.push({ type: 'discard', seat, tile, riichi })
  if (s.pendingDora > 0) {
    revealDora(s, s.pendingDora)
    s.pendingDora = 0
  }
  s.drewThisTurn = false
  s.lastDrawn = null
  s.rinshanDraw = false
  const options = seatsOf(s).map((x) => claimOptions(s, x, tile, seat, 'discard'))
  s.pending = { tile, from: seat, kind: 'discard', options, responses: options.map(() => null) }
  s.phase = 'claim'
  if (options.every((o) => o.length === 0)) resolveClaims(s)
}

/** 見逃了和了牌（包括沒有役的情況）：同巡振聽；立直中就是永久振聽。 */
function markMissedWins(s: RRoundState, tile: Tile, from: Seat, ronners: Seat[]) {
  const k = kindOf(tile)
  s.players.forEach((p, seat) => {
    if (seat === from || ronners.includes(seat)) return
    if (!playerWaits(p).includes(k)) return
    p.tempFuriten = true
    if (p.riichi > 0) p.riichiFuriten = true
  })
}

function resolveClaims(s: RRoundState) {
  const pend = s.pending!
  const responses = pend.responses
  // 榮和：從放銃者的下家開始依序
  const n = s.rules.players
  const order = [...Array(n - 1).keys()].map((d) => (pend.from + d + 1) % n)
  let ronners = order.filter((seat) => responses[seat]?.type === 'ron')
  markMissedWins(s, pend.tile, pend.from, ronners)
  if (ronners.length === 3 && s.rules.tripleRonDraw) {
    finishDraw(s, 'sanchahou')
    return
  }
  if (ronners.length > 1 && !s.rules.doubleRon) ronners = ronners.slice(0, 1)
  if (ronners.length > 0) {
    const wins = ronners.map((seat) => ({ winner: seat, loser: pend.from, tile: pend.tile, result: ronResult(s, seat, pend.tile, pend.kind)! }))
    finishAgari(s, wins)
    return
  }
  // 沒人榮和：立直成立
  if (s.riichiPending !== null) {
    const seat = s.riichiPending
    s.scores[seat] -= 1000
    s.kyoutaku++
    s.riichiPending = null
    s.log.push({ type: 'riichi', seat })
    if (s.rules.abortiveDraws && n === 4 && s.players.every((p) => p.riichi > 0)) {
      finishDraw(s, 'suucha')
      return
    }
  }
  if (pend.kind !== 'discard') {
    afterKan(s, pend.from)
    return
  }
  const call = order.map((seat) => responses[seat]).find((r) => r && (r.type === 'pon' || r.type === 'minkan')) ?? order.map((seat) => responses[seat]).find((r) => r?.type === 'chi')
  if (call) {
    claimTile(s, call, pend.tile, pend.from)
    return
  }
  s.pending = null
  // 四風連打：第一巡四家都打同一種風牌
  if (s.rules.abortiveDraws && n === 4 && s.uninterrupted && s.players.every((p) => p.discards === 1)) {
    const first = s.players.map((p) => kindOf(p.river[0].tile))
    if (first[0] >= 27 && first[0] <= 30 && first.every((k) => k === first[0])) {
      finishDraw(s, 'suufon')
      return
    }
  }
  // 四槓散了：不同的人合計槓了 4 次
  if (s.rules.abortiveDraws && totalKans(s) === 4 && !s.kans.includes(4)) {
    finishDraw(s, 'suukan')
    return
  }
  if (s.live.length === 0) {
    finishDraw(s, 'exhaustive')
    return
  }
  drawFor(s, nextSeat(pend.from, n), false)
}

function claimTile(s: RRoundState, call: RAction, tile: Tile, from: Seat) {
  const seat = call.seat
  const p = s.players[seat]
  const fromRiver = s.players[from].river
  fromRiver[fromRiver.length - 1].claimed = true
  breakFirstGo(s)
  s.pending = null
  let meld: RMeld
  if (call.type === 'minkan') {
    const own = p.hand.filter((t) => kindOf(t) === kindOf(tile))
    p.hand = p.hand.filter((t) => kindOf(t) !== kindOf(tile))
    meld = { type: 'minkan', tiles: [...own, tile], from, called: tile }
    s.kans[seat]++
    s.pendingDora++
  } else if (call.type === 'pon' || call.type === 'chi') {
    for (const t of call.tiles) removeTile(p.hand, t)
    meld = { type: call.type, tiles: sortHand([...call.tiles, tile]), from, called: tile }
    p.kuikae = kuikaeBan(call.type, tile, call.tiles)
  } else throw new Error('不是吃碰槓')
  p.melds.push(meld)
  notePao(s, seat, meld, from)
  s.log.push({ type: 'call', seat, meld })
  if (call.type === 'minkan') {
    drawFor(s, seat, true)
    return
  }
  s.turn = seat
  s.phase = 'discard'
  s.drewThisTurn = false
  s.lastDrawn = null
  s.rinshanDraw = false
}

/**
 * 碰、明槓別人的牌之後，看看是不是讓包牌的役滿確定了：
 * 這是第三組三元牌（大三元）、第四組風牌（大四喜），或（規則有開時）第四個槓（四槓子）。
 */
function notePao(s: RRoundState, seat: Seat, meld: RMeld, from: Seat) {
  if (!s.rules.pao || meld.type === 'chi') return
  const p = s.players[seat]
  const k = kindOf(meld.tiles[0])
  const sets = p.melds.filter((m) => m.type !== 'chi')
  const add = (yaku: PaoYaku) => {
    if (!p.pao.some((x) => x.yaku === yaku)) p.pao.push({ yaku, seat: from })
  }
  if (k >= 31 && sets.filter((m) => kindOf(m.tiles[0]) >= 31).length === 3) add('大三元')
  if (k >= 27 && k <= 30 && sets.filter((m) => kindOf(m.tiles[0]) >= 27 && kindOf(m.tiles[0]) <= 30).length === 4) add('大四喜')
  if (s.rules.paoSuukantsu && meld.type === 'minkan' && p.melds.filter((m) => m.type === 'minkan' || m.type === 'kakan' || m.type === 'ankan').length === 4) add('四槓子')
}

/** 和了的役裡有包牌的役滿：每一個由誰負責、基本點多少。 */
function paoSharesOf(s: RRoundState, w: Omit<RWin, 'deltas'>): { pao: RPao[]; shares: { seat: number; base: number }[] } {
  const pao = (s.players[w.winner].pao ?? []).filter((x) => x.seat !== w.winner && w.result.yaku.some((y) => y.name === x.yaku && (y.yakuman ?? 0) > 0))
  const shares = pao.map((x) => ({ seat: x.seat, base: 8000 * w.result.yaku.find((y) => y.name === x.yaku)!.yakuman! }))
  return { pao, shares }
}

/** 付款共用的規則參數。 */
const payRules = (s: RRoundState) => ({ players: s.rules.players, tsumoLoss: s.rules.tsumoLoss, honbaPoints: s.rules.honbaPoints })

function finishAgari(s: RRoundState, wins: Omit<RWin, 'deltas'>[]) {
  const n = s.rules.players
  const total = new Array(n).fill(0)
  const out: RWin[] = []
  wins.forEach((w, i) => {
    const { pao, shares } = paoSharesOf(s, w)
    const deltas = agariPayments({
      base: w.result.base,
      winner: w.winner,
      loser: w.loser,
      dealer: s.config.dealer,
      honba: s.config.honba,
      // 供託給離放銃者最近的那一家
      kyoutaku: i === 0 ? s.kyoutaku : 0,
      ...payRules(s),
      pao: shares,
    })
    deltas.forEach((d, k) => (total[k] += d))
    out.push({ ...w, deltas, ...(pao.length > 0 ? { pao } : {}) })
  })
  s.kyoutaku = 0
  for (let k = 0; k < n; k++) s.scores[k] += total[k]
  const anyRiichiWin = wins.some((w) => s.players[w.winner].riichi > 0)
  s.result = { type: 'agari', wins: out, deltas: total, uraIndicators: anyRiichiWin ? s.ura.slice(0, s.doraCount) : [] }
  endRound(s)
}

/** 流局滿貫：牌河全是么九牌、而且沒有被別人拿走。 */
const isNagashi = (p: RPlayer) => p.river.length > 0 && p.river.every((r) => !r.claimed && isYaochu(kindOf(r.tile)))

function finishDraw(s: RRoundState, reason: DrawReason) {
  const n = s.rules.players
  const deltas = new Array(n).fill(0)
  const tenpai = new Array(n).fill(false)
  const nagashi: Seat[] = []
  if (reason === 'exhaustive') {
    s.players.forEach((p, seat) => (tenpai[seat] = playerWaits(p).length > 0))
    if (s.rules.nagashiMangan) s.players.forEach((p, seat) => isNagashi(p) && nagashi.push(seat))
    if (nagashi.length > 0) {
      for (const seat of nagashi) {
        const d = agariPayments({ base: 2000, winner: seat, loser: null, dealer: s.config.dealer, honba: 0, kyoutaku: 0, ...payRules(s) })
        d.forEach((x, k) => (deltas[k] += x))
      }
    } else {
      const t = tenpai.filter(Boolean).length
      const pen = s.rules.notenPenalty
      if (t > 0 && t < n) tenpai.forEach((x, k) => (deltas[k] += x ? pen / t : -pen / (n - t)))
    }
  }
  for (let k = 0; k < n; k++) s.scores[k] += deltas[k]
  s.result = { type: 'draw', reason, tenpai, nagashi, deltas }
  endRound(s)
}

function endRound(s: RRoundState) {
  s.phase = 'ended'
  s.pending = null
  s.riichiPending = null
  s.log.push({ type: 'end' })
}

/** 莊家要不要連莊：莊家和了、或荒牌流局時莊家聽牌、或途中流局。 */
export function dealerKeeps(s: RRoundState): boolean {
  const r = s.result!
  if (r.type === 'agari') return r.wins.some((w) => w.winner === s.config.dealer)
  if (r.reason !== 'exhaustive') return true
  return r.tenpai[s.config.dealer]
}

/** 牌山還剩幾張可以摸。 */
export const wallLeft = (s: RRoundState) => s.live.length

/** 這一手（3n+2 張）打哪些牌會聽牌，以及聽什麼（提示用）。 */
export function tenpaiDiscards(hand: Tile[], meldCount: number, avail?: readonly boolean[]): Map<Tile, Tile[]> {
  const out = new Map<Tile, Tile[]>()
  for (const t of new Set(hand)) {
    const rest = [...hand]
    removeTile(rest, t)
    const w = riichiWaits(kindCounts(rest), meldCount, avail)
    if (w.length > 0) out.set(t, w)
  }
  return out
}

/** 這一局可以拔北（三麻、規則有開）。 */
function canKita(s: RRoundState): boolean {
  return s.rules.players === 3 && s.rules.kita
}

export { isRed, YAOCHU }
