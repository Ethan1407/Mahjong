/**
 * 日麻的胡牌機率模擬（蒙地卡羅）：每一種打法，接下來和了的機率有多高、和了時平均拿幾點。
 *
 * 做法：打掉這張之後，把「你看不到的牌」隨機洗牌很多次，每次照下面的規則模擬到牌摸完：
 *   1. 先把對手的暗手從看不到的牌裡隨機分走，剩下的當作牌山。
 *   2. 每一巡：每家對手各摸一張、直接打掉，然後換你摸一張。
 *   3. 你摸到能讓向聽數下降的牌就留下，打掉讓向聽數最低的那張；沒用的牌直接打掉。
 *      門前聽牌就立直（之後摸什麼打什麼）；三麻摸到北就拔北、再補一張。
 *   4. 摸到或別人打出你聽的牌，而且有役（立直、門前自摸、役牌……）、不是振聽，就算和了，用日麻計分算點數。
 *   5. 每一巡開始時，有一定的機率被別人先和走（OTHERS_WIN，從機器人對局統計；有對手立直時比較高）。
 *
 * 這是估計，不是精確值：
 *   - 只用你看得到的資訊（RView），不偷看別人的牌和牌山。
 *   - 模擬裡只會碰役牌（碰了會變快才碰），不吃、不槓，也不會為了點數改變打法；赤寶牌只算你手上原本就有的。
 *   - 點數不算裏寶牌、一發、本場和立直棒；不考慮自己放銃（被別人和走的機率裡已經包含）。
 *   拿來比較不同打法的好壞，比看絕對數字更有意義。
 */
import { createRng, type Rng } from '../engine'
import { riichiShanten } from './hand'
import type { RiichiClaimAdvice } from './claimAdvice'
import type { RAction } from './round'
import { agariPayments, isOpenMeld, scoreAgari, type RMeld } from './score'
import { isRed, kindCounts, kindOf, NORTH, type Tile } from './tiles'
import { riichiVisibleCounts, type RView } from './view'

const KINDS = 34

export interface RiichiOdds {
  /** 打哪一種牌（牌種）。 */
  kind: Tile
  /** 打掉之後，到牌摸完前和了的機率。 */
  winRate: number
  /** 其中自摸的機率。 */
  tsumoRate: number
  /** 和了時平均拿幾點（不含本場、立直棒；都沒和時為 null）。 */
  avgPoints: number | null
  /** 期望點數 = 和了率 × 平均點數（同時考慮快和大）。 */
  expectedPoints: number
  /** byTurn[k]：在接下來 k + 1 巡內和了的機率（累計）。 */
  byTurn: number[]
  /** 和了時平均是接下來第幾巡（都沒和時為 null）。 */
  avgTurn: number | null
  trials: number
}

export type RiichiSimOdds = Omit<RiichiOdds, 'kind'>

export interface RiichiOddsOptions {
  /** 每種打法模擬幾次，預設 DEFAULT_RIICHI_TRIALS。 */
  trials?: number
  /** 亂數種子（同樣的種子結果一樣）。 */
  seed?: number
  /** 要不要考慮別人先和（預設要）。 */
  othersWin?: boolean
  /** 對手摸到你要的牌時，真的打出來的機率（預設 RIICHI_RON_FACTOR）。 */
  ronFactor?: number
}

export const DEFAULT_RIICHI_TRIALS = 400

/**
 * 別人在這一巡和了的機率（還沒結束的前提下），依「你已經打了幾張牌」排列（第 0 格不用）。
 * 數據來源：普通機器人對打（npm run calibrate:riichi -- hazard），稍微平滑過。超過表格用最後一個數字。
 * calm：當時沒有對手立直；riichi：有對手立直。
 */
export const OTHERS_WIN: Record<3 | 4, { calm: readonly number[]; riichi: readonly number[] }> = {
  4: {
    calm: [0, 0, 0.002, 0.003, 0.006, 0.01, 0.015, 0.02, 0.03, 0.038, 0.05, 0.065, 0.08, 0.085, 0.09],
    riichi: [0, 0.08, 0.09, 0.1, 0.12, 0.14, 0.14, 0.14, 0.15, 0.16, 0.17, 0.18, 0.19, 0.2, 0.21, 0.22, 0.23, 0.24],
  },
  3: {
    calm: [0, 0, 0.001, 0.002, 0.006, 0.009, 0.017, 0.025, 0.038, 0.045, 0.052, 0.058, 0.068, 0.078, 0.085],
    riichi: [0, 0.1, 0.1, 0.11, 0.115, 0.12, 0.13, 0.14, 0.17, 0.185, 0.195, 0.2, 0.21, 0.21, 0.22, 0.23, 0.24, 0.25],
  },
}

/** 對手摸到你要的牌時，真的打出來給你和的機率（有用的牌會留著、有人立直會防守）。用機器人對局校準。 */
export const RIICHI_RON_FACTOR = 0.7

/** 一手 3n+1 張（等摸牌）的資訊。 */
interface HandInfo {
  shanten: number
  /** 摸到哪些牌會讓向聽數下降。 */
  useful: boolean[]
  /** 聽哪些牌（形狀上）。 */
  waits: boolean[]
  waitList: Tile[]
}

const keyOf = (c: readonly number[], meldCount: number) => `${meldCount}:${c.join('')}`

class Simulator {
  private infoCache = new Map<string, HandInfo>()
  private discardCache = new Map<string, Tile>()
  private scoreCache = new Map<string, number>()

  info(c: number[], meldCount: number): HandInfo {
    const key = keyOf(c, meldCount)
    let hit = this.infoCache.get(key)
    if (hit) return hit
    const now = riichiShanten(c, meldCount)
    const useful = new Array(KINDS).fill(false)
    const waits = new Array(KINDS).fill(false)
    const waitList: Tile[] = []
    for (let t = 0; t < KINDS; t++) {
      if (c[t] >= 4) continue
      c[t]++
      const s = riichiShanten(c, meldCount)
      if (now === 0 && s === -1) {
        waits[t] = true
        waitList.push(t)
      }
      if (now > 0) useful[t] = s < now
      c[t]--
    }
    hit = { shanten: now, useful, waits, waitList }
    this.infoCache.set(key, hit)
    return hit
  }

  /** 3n+2 張時打哪張：向聽數最低；一樣低時打最孤立的那張。 */
  bestDiscard(c: number[], meldCount: number): Tile {
    const key = keyOf(c, meldCount)
    const hit = this.discardCache.get(key)
    if (hit !== undefined) return hit
    let best = -1
    let bestS = Infinity
    let bestIso = -1
    for (let t = 0; t < KINDS; t++) {
      if (c[t] === 0) continue
      c[t]--
      const s = riichiShanten(c, meldCount)
      c[t]++
      const iso = isolation(c, t)
      if (s < bestS || (s === bestS && iso > bestIso)) {
        best = t
        bestS = s
        bestIso = iso
      }
    }
    this.discardCache.set(key, best)
    return best
  }

  /** 和了拿幾點（沒有役是 0）。key 由呼叫的人組好，同樣的情況只算一次。 */
  points(key: string, compute: () => number): number {
    let v = this.scoreCache.get(key)
    if (v === undefined) {
      v = compute()
      this.scoreCache.set(key, v)
    }
    return v
  }
}

/** 一張牌有多孤立（越大越孤立）。 */
function isolation(c: readonly number[], t: Tile): number {
  if (c[t] >= 2) return 0
  if (t >= 27) return 10
  let near = 0
  const suit = Math.floor(t / 9)
  for (let d = -2; d <= 2; d++) {
    const u = t + d
    if (d !== 0 && u >= 0 && Math.floor(u / 9) === suit) near += c[u]
  }
  const edge = t % 9 === 0 || t % 9 === 8 ? 1 : 0
  return 5 - Math.min(5, near) + edge
}

function shuffleInPlace(a: Tile[], rng: Rng) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const x = a[i]
    a[i] = a[j]
    a[j] = x
  }
}

/**
 * 模擬的起點：暗手 3n+1 張（牌種計數，等著摸牌）、副露、手上的赤寶牌。
 * oppsFirst：你下一次摸牌之前，還有幾家對手要先摸打（打完牌之後是人數 − 1；槓了馬上補牌是 0）。
 * discarded：起點這一步打掉的牌種（算振聽用）。
 */
export interface RiichiSimStart {
  counts: readonly number[]
  melds: readonly RMeld[]
  oppsFirst: number
  reds: readonly Tile[]
  discarded: Tile | null
}

const ceilTurns = (n: number, players: number) => Math.floor(n / players)

/** 別人這一巡和了的機率。 */
export function othersWinAt(players: number, riichi: boolean, turn: number): number {
  const t = OTHERS_WIN[players === 3 ? 3 : 4][riichi ? 'riichi' : 'calm']
  return t[Math.min(turn, t.length - 1)]
}

/** 輪到你打牌時（暗手 3n+2 張），模擬每一種打法。kinds 省略就模擬所有可以打的牌種。 */
export function simulateRiichiOdds(view: RView, kinds?: Tile[], opts: RiichiOddsOptions = {}): RiichiOdds[] {
  const me = view.seats[view.seat]
  const counts = kindCounts(view.hand)
  const legal = view.legal.filter((a): a is Extract<RAction, { type: 'discard' }> => a.type === 'discard')
  const candidates = kinds ?? [...new Set(legal.map((a) => kindOf(a.tile)))]
  const n = view.seats.length
  const starts = candidates.map((k): RiichiSimStart => {
    if (counts[k] === 0) throw new Error(`手上沒有這種牌：${k}`)
    const c = [...counts]
    c[k]--
    // 同一種牌先打普通的，赤五留著
    const reds = view.hand.filter(isRed)
    const plain = view.hand.some((t) => kindOf(t) === k && !isRed(t))
    if (!plain) reds.splice(reds.findIndex((t) => kindOf(t) === k), 1)
    return { counts: c, melds: me.melds, oppsFirst: n - 1, reds, discarded: k }
  })
  return simulateRiichiStarts(view, starts, opts).map((o, i) => ({ kind: candidates[i], ...o }))
}

/**
 * 鳴牌階段（別人打出一張牌）：模擬每一種選擇（碰、吃、明槓、不喊）。回傳和 advice.options 同順序；
 * 榮和不用模擬（回傳 null）。碰吃之後打 advice 建議的那張；明槓馬上補牌（下一次摸牌前沒有人先摸）。
 */
export function simulateRiichiClaimOdds(view: RView, advice: RiichiClaimAdvice, opts: RiichiOddsOptions = {}): (RiichiSimOdds | null)[] {
  const me = view.seats[view.seat]
  const n = view.seats.length
  const tile = advice.tile
  const counts = kindCounts(view.hand)
  const handReds = view.hand.filter(isRed)
  const idx: number[] = []
  const starts: RiichiSimStart[] = []
  advice.options.forEach((o, i) => {
    const a = o.action
    if (a.type === 'pass') {
      // 打牌的人到你之間還有幾家要先摸打
      const gap = (view.seat - advice.from + n) % n
      starts.push({ counts, melds: me.melds, oppsFirst: gap - 1, reds: handReds, discarded: null })
      idx.push(i)
      return
    }
    if (a.type !== 'pon' && a.type !== 'chi' && a.type !== 'minkan') return
    const used = a.type === 'minkan' ? view.hand.filter((t) => kindOf(t) === kindOf(tile)) : a.tiles
    const c = [...counts]
    const reds = [...handReds]
    for (const t of used) {
      c[kindOf(t)]--
      const r = reds.indexOf(t)
      if (r >= 0) reds.splice(r, 1)
    }
    const meld: RMeld = { type: a.type, tiles: [...used, tile], from: advice.from, called: tile }
    if (a.type === 'minkan') {
      starts.push({ counts: c, melds: [...me.melds, meld], oppsFirst: 0, reds, discarded: null })
      idx.push(i)
      return
    }
    if (o.thenDiscard === null) return
    const d = o.thenDiscard
    c[kindOf(d)]--
    const r = reds.indexOf(d)
    if (r >= 0) reds.splice(r, 1)
    starts.push({ counts: c, melds: [...me.melds, meld], oppsFirst: n - 1, reds, discarded: kindOf(d) })
    idx.push(i)
  })
  const res = simulateRiichiStarts(view, starts, opts)
  const out: (RiichiSimOdds | null)[] = advice.options.map(() => null)
  idx.forEach((i, j) => (out[i] = res[j]))
  return out
}

/**
 * 從幾個不同的起點模擬到牌摸完（打牌、碰槓之後、不喊都用這個）。
 * 每個起點都用同一組亂數（common random numbers），比較起來才公平。
 */
export function simulateRiichiStarts(view: RView, starts: readonly RiichiSimStart[], opts: RiichiOddsOptions = {}): RiichiSimOdds[] {
  const trials = opts.trials ?? DEFAULT_RIICHI_TRIALS
  const n = view.seats.length
  const me = view.seats[view.seat]
  const rules = view.rules

  // 看不到的牌（三麻沒有的牌種在 riichiVisibleCounts 裡已經算成 4 張）
  const seen = riichiVisibleCounts(view)
  const unknown: Tile[] = []
  for (let t = 0; t < KINDS; t++) for (let k = seen[t]; k < 4; k++) unknown.push(t)
  const oppHandTiles = view.seats.reduce((a, s, i) => (i === view.seat ? a : a + s.handCount), 0)
  const wallSize = Math.max(0, Math.min(view.wallLeft, unknown.length - oppHandTiles))
  const turns = ceilTurns(wallSize, n)

  const sim = new Simulator()
  const othersWin = opts.othersWin ?? true
  const ronFactor = opts.ronFactor ?? RIICHI_RON_FACTOR
  const firstTurn = me.river.length + 1
  const threat = view.seats.some((s, i) => i !== view.seat && s.riichi > 0)
  const kitaRule = n === 3 && rules.kita
  const riverBase = new Set(me.river.map((r) => kindOf(r.tile)))
  const canAffordRiichi = me.score >= 1000
  /** 對你來說是役牌：三元牌、自風、場風。 */
  const isValue = (k: Tile) => k >= 31 || k === 27 + me.wind || k === 27 + view.roundWind

  return starts.map((start): RiichiSimOdds => {
    const seed = opts.seed ?? 1
    const shuffleRng = createRng((seed * 7919) >>> 0)
    const pool = [...unknown]
    const winsByTurn = new Array(Math.max(1, turns)).fill(0)
    let wins = 0
    let tsumo = 0
    let pointSum = 0
    let turnSum = 0
    const startKey = start.melds.map((m) => `${m.type}${m.tiles.map(kindOf).join('.')}`).join('/')

    /** 和了的點數（沒有役是 0）。melds／meldKey 是模擬到這時候的副露。 */
    const pointsOf = (c: number[], melds: readonly RMeld[], meldKey: string, win: Tile, isTsumo: boolean, riichi: boolean, kita: number, haitei: boolean): number => {
      const key = `${c.join('')}|${meldKey}|${win}|${isTsumo ? 1 : 0}|${riichi ? 1 : 0}|${kita}|${haitei ? 1 : 0}`
      return sim.points(key, () => {
        const hand: Tile[] = []
        c.forEach((cnt, t) => {
          for (let k = 0; k < cnt; k++) hand.push(t)
        })
        hand.push(win)
        // 手上原本的赤五還在的話換回赤五
        for (const r of start.reds) {
          const i = hand.indexOf(kindOf(r))
          if (i >= 0) hand[i] = r
        }
        const res = scoreAgari(
          {
            hand,
            melds: [...melds],
            winTile: win,
            tsumo: isTsumo,
            seatWind: me.wind,
            roundWind: view.roundWind,
            riichi: riichi ? 1 : 0,
            haitei: haitei && isTsumo,
            houtei: haitei && !isTsumo,
            doraIndicators: view.doraIndicators,
            players: n,
            kita: new Array(kita).fill(NORTH),
          },
          rules,
        )
        if (!res) return 0
        const loser = isTsumo ? null : (view.seat + 1) % n
        return agariPayments({ base: res.base, winner: view.seat, loser, dealer: view.dealer, honba: 0, kyoutaku: 0, players: n, tsumoLoss: rules.tsumoLoss, honbaPoints: rules.honbaPoints })[view.seat]
      })
    }

    for (let trial = 0; trial < trials; trial++) {
      shuffleInPlace(pool, shuffleRng)
      const rng = createRng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(trial + 1, 0x85ebca6b)) >>> 0)
      const c = [...start.counts]
      const melds: RMeld[] = [...start.melds]
      let meldKey = startKey
      let menzen = !melds.some(isOpenMeld)
      const river = new Set(riverBase)
      if (start.discarded !== null) river.add(start.discarded)
      let riichi = me.riichi > 0
      let kita = me.kita.length
      let pos = oppHandTiles
      let won: { points: number; tsumo: boolean; turn: number } | null = null
      let info = sim.info(c, melds.length)
      // 門前聽牌就立直
      const tryRiichi = (turnsLeft: number) => {
        if (!riichi && menzen && info.shanten === 0 && canAffordRiichi && turnsLeft >= 1) riichi = true
      }
      tryRiichi(turns)
      for (let turn = 0; turn < turns && !won; turn++) {
        if (othersWin && rng() < othersWinAt(n, threat, firstTurn + turn)) break
        const last = turn === turns - 1
        const furiten = info.shanten === 0 && info.waitList.some((w) => river.has(w))
        let called = false
        for (let k = turn === 0 ? n - 1 - start.oppsFirst : 0; k < n - 1 && !won && !called; k++) {
          const t = pool[pos++]
          if (rng() >= ronFactor) continue
          if (info.waits[t] && !furiten) {
            const p = pointsOf(c, melds, meldKey, t, false, riichi, kita, last)
            if (p > 0) won = { points: p, tsumo: false, turn }
            continue
          }
          // 役牌碰得到、碰了會變快就碰（碰了以後就有役）；碰完打一張，這一巡不摸牌
          if (!riichi && info.shanten > 0 && isValue(t) && c[t] >= 2) {
            c[t] -= 2
            if (riichiShanten(c, melds.length + 1) < info.shanten) {
              melds.push({ type: 'pon', tiles: [t, t, t] })
              meldKey += `/pon${t}`
              menzen = false
              const d = sim.bestDiscard(c, melds.length)
              c[d]--
              river.add(d)
              info = sim.info(c, melds.length)
              called = true
            } else c[t] += 2
          }
        }
        if (won) break
        if (called) continue
        // 換你摸（三麻摸到北就拔北，再補一張）
        let t = pool[pos++]
        while (kitaRule && t === NORTH && !info.waits[NORTH] && pos < pool.length) {
          kita++
          t = pool[pos++]
        }
        if (t === undefined) break
        if (info.waits[t]) {
          const p = pointsOf(c, melds, meldKey, t, true, riichi, kita, last)
          if (p > 0) {
            won = { points: p, tsumo: true, turn }
            break
          }
        }
        if (riichi) {
          river.add(t)
          continue
        }
        if (info.useful[t]) {
          c[t]++
          const d = sim.bestDiscard(c, melds.length)
          c[d]--
          river.add(d)
          info = sim.info(c, melds.length)
          tryRiichi(turns - turn - 1)
        } else river.add(t)
      }
      if (!won) continue
      wins++
      if (won.tsumo) tsumo++
      pointSum += won.points
      turnSum += won.turn + 1
      winsByTurn[won.turn]++
    }

    let acc = 0
    const byTurn = winsByTurn.map((x) => (acc += x) / trials)
    const avgPoints = wins > 0 ? pointSum / wins : null
    return {
      winRate: wins / trials,
      tsumoRate: tsumo / trials,
      avgPoints,
      expectedPoints: avgPoints === null ? 0 : (wins / trials) * avgPoints,
      byTurn: turns > 0 ? byTurn : [0],
      avgTurn: wins > 0 ? turnSum / wins : null,
      trials,
    }
  })
}
