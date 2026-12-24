/**
 * 日麻的一場（東風戰或半莊戰）：局的輪替、連莊、本場、立直棒、結束條件與最終成績。
 *
 * 結束條件：
 *   - 打完最後一局（東風戰：東四局；半莊戰：南四局；三麻每個場只有 3 局）。不延長（沒有西入）。
 *   - 擊飛：有人點數低於 0（規則 tobi）。
 *   - 和了止め：最後一局莊家和了或聽牌、而且是第一名（規則 agariYame）。
 * 結束時桌上的立直棒給第一名。同分時依起家順序（離起家近的排前面）。
 */
import { createRng, randomSeed, type Rng } from '../engine'
import { DEFAULT_RIICHI_RULES, type RiichiRules } from './rules'
import {
  applyRiichiAction,
  dealerKeeps,
  riichiSeatsToAct,
  startRiichiRound,
  type RAction,
  type RRoundState,
  type Seat,
} from './round'
import { getRiichiView, type RView } from './view'

export interface RMatchConfig {
  seed: number
  /** 起家（第一局的莊家）。 */
  firstDealer?: Seat
  rules?: Partial<RiichiRules>
}

export interface RHandRecord {
  roundWind: number
  handIndex: number
  honba: number
  dealer: Seat
  seed: number
  result: NonNullable<RRoundState['result']>
  scoresAfter: number[]
  steps: RAction[]
}

export interface RMatchState {
  config: RMatchConfig
  rules: RiichiRules
  firstDealer: Seat
  /** 場風 0 東、1 南。 */
  roundWind: number
  /** 這個場的第幾局（0 到人數 − 1）。 */
  handIndex: number
  honba: number
  kyoutaku: number
  scores: number[]
  handNumber: number
  round: RRoundState | null
  history: RHandRecord[]
  finished: boolean
}

export const dealerOf = (m: Pick<RMatchState, 'firstDealer' | 'handIndex' | 'rules'>) => (m.firstDealer + m.handIndex) % m.rules.players

const WIND_CHARS = ['東', '南', '西', '北']
const NUMS = ['一', '二', '三', '四']
/** 「東一局 1 本場」 */
export const handTitle = (roundWind: number, handIndex: number, honba: number) =>
  `${WIND_CHARS[roundWind]}${NUMS[handIndex]}局${honba > 0 ? ` ${honba} 本場` : ''}`

const handSeed = (seed: number, n: number) => (seed * 31 + n * 7919) >>> 0

function newRound(m: RMatchState): RRoundState {
  return startRiichiRound({
    seed: handSeed(m.config.seed, m.handNumber),
    dealer: dealerOf(m),
    roundWind: m.roundWind,
    handIndex: m.handIndex,
    honba: m.honba,
    kyoutaku: m.kyoutaku,
    scores: m.scores,
    rules: m.rules,
  })
}

export function startRiichiMatch(config: RMatchConfig): RMatchState {
  const rules = { ...DEFAULT_RIICHI_RULES, ...config.rules }
  const m: RMatchState = {
    config,
    rules,
    firstDealer: config.firstDealer ?? 0,
    roundWind: 0,
    handIndex: 0,
    honba: 0,
    kyoutaku: 0,
    scores: new Array(rules.players).fill(rules.startPoints),
    handNumber: 0,
    round: null,
    history: [],
    finished: false,
  }
  return { ...m, round: newRound(m) }
}

/** 最後一局是哪個場的第幾局。 */
const lastWind = (rules: RiichiRules) => (rules.length === 'tonpuu' ? 0 : 1)

export const isAllLast = (m: Pick<RMatchState, 'rules' | 'roundWind' | 'handIndex'>) => m.roundWind === lastWind(m.rules) && m.handIndex === m.rules.players - 1

/** 名次（0 = 第一名）：點數高的在前，同分時離起家近的在前。 */
export function ranking(scores: number[], firstDealer: Seat): Seat[] {
  const n = scores.length
  return [...Array(n).keys()].sort((a, b) => scores[b] - scores[a] || (a - firstDealer + n) % n - (b - firstDealer + n) % n)
}

/** 一局打完後進下一局（或結束）。 */
export function nextRiichiHand(m: RMatchState): RMatchState {
  const r = m.round
  if (!r || r.phase !== 'ended') throw new Error('這一局還沒結束')
  const result = r.result!
  const record: RHandRecord = {
    roundWind: m.roundWind,
    handIndex: m.handIndex,
    honba: m.honba,
    dealer: dealerOf(m),
    seed: r.config.seed,
    result,
    scoresAfter: [...r.scores],
    steps: r.steps,
  }
  const keep = dealerKeeps(r)
  const isDraw = result.type === 'draw'
  let { roundWind, handIndex } = m
  const honba = keep || isDraw ? m.honba + 1 : 0
  const scores = [...r.scores]
  let kyoutaku = r.kyoutaku
  let finished = false
  if (m.rules.tobi && scores.some((x) => x < 0)) finished = true
  if (isAllLast(m)) {
    if (!keep) finished = true
    else if (m.rules.agariYame && ranking(scores, m.firstDealer)[0] === dealerOf(m) && (result.type === 'agari' || result.reason === 'exhaustive')) finished = true
  }
  if (!keep && !finished) {
    handIndex++
    if (handIndex === m.rules.players) {
      handIndex = 0
      roundWind++
    }
  }
  if (finished && kyoutaku > 0) {
    scores[ranking(scores, m.firstDealer)[0]] += kyoutaku * 1000
    kyoutaku = 0
  }
  const next: RMatchState = {
    ...m,
    roundWind,
    handIndex,
    honba,
    kyoutaku,
    scores,
    handNumber: m.handNumber + 1,
    history: [...m.history, record],
    finished,
    round: null,
  }
  return { ...next, round: finished ? null : newRound(next) }
}

/** 最終成績（千點為單位，含返點、順位馬與頭名的 oka）。 */
export function finalPoints(m: RMatchState): number[] {
  const order = ranking(m.scores, m.firstDealer)
  const n = m.rules.players
  const oka = ((m.rules.returnPoints - m.rules.startPoints) * n) / 1000
  const out = new Array(n).fill(0)
  order.forEach((seat, place) => {
    out[seat] = Math.round(((m.scores[seat] - m.rules.returnPoints) / 1000 + (m.rules.uma[place] ?? 0) + (place === 0 ? oka : 0)) * 10) / 10
  })
  return out
}

export type RBot = (view: RView, rng: Rng) => RAction

/** 讓機器人把這一局打完（模擬與測試用）。 */
export function playOutRiichiRound(round: RRoundState, bots: RBot[], rng: Rng, maxSteps = 5000): RRoundState {
  let s = round
  for (let step = 0; step < maxSteps; step++) {
    const seats = riichiSeatsToAct(s)
    if (seats.length === 0) return s
    for (const seat of seats) {
      if (!riichiSeatsToAct(s).includes(seat)) continue
      s = applyRiichiAction(s, bots[seat](getRiichiView(s, seat), rng))
    }
  }
  throw new Error('對局沒有在預期步數內結束')
}

export function playOutRiichiMatch(config: RMatchConfig, bots: RBot[], rng: Rng = createRng(config.seed)): RMatchState {
  let m = startRiichiMatch(config)
  while (!m.finished) {
    m = { ...m, round: playOutRiichiRound(m.round!, bots, rng) }
    m = nextRiichiHand(m)
  }
  return m
}

export const newRiichiSeed = randomSeed
