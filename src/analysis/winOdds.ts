/**
 * 蒙地卡羅模擬：每一種打法，接下來胡牌的機率有多高、胡的時候平均幾台。
 *
 * 做法：打掉這張之後，把「你看不到的牌」隨機洗牌很多次，每次照下面的規則模擬到牌摸完：
 *   1. 先把三家對手的暗手從看不到的牌裡隨機分走，剩下的當作牌牆。
 *   2. 每一巡：三家對手各摸一張、直接打掉（你聽牌時可以胡），然後換你摸一張。
 *   3. 你摸到能讓向聽數下降的牌就留下，打掉讓向聽數最低的那張；摸到沒用的牌直接打掉。
 *      別人打出的牌，碰（或吃上家）能讓向聽數下降就喊。
 *   4. 摸到或別人打出你要的牌就算胡，用台數規則算台。
 *   5. 每一巡開始時，有一定的機率被別人先胡走（OTHERS_WIN_BY_TURN，從機器人對局統計出來的）。
 *
 * 這是估計，不是精確值：
 *   - 只用你看得到的資訊（PlayerView），不偷看別人的牌。
 *   - 吃碰之後不調整摸牌順序；不考慮補花、槓，也不會為了台數改變打法。
 *   - 對手被簡化成「摸什麼打什麼」，被別人胡走的機率只看巡數，不看對手實際的牌河。
 *   拿來比較不同打法的好壞，比看絕對數字更有意義。
 */
import {
  TILE_KINDS,
  allowsLiguLigu,
  createRng,
  isWinningHand,
  scoreHand,
  shanten,
  toCounts,
  type Meld,
  type RuleConfig,
  type Rng,
  type Tile,
} from '../engine'
import { visibleCounts, type PlayerView } from '../game'

export interface WinOdds {
  tile: Tile
  /** 打掉這張之後，到牌摸完前胡牌的機率。 */
  winRate: number
  /** 其中自摸的機率。 */
  tsumoRate: number
  /** 胡牌時的平均台數（模擬中都沒胡時為 null）。 */
  avgTai: number | null
  /** 期望台數 = 胡牌機率 × 平均台數（同時考慮快和大）。 */
  expectedTai: number
  /** byTurn[k]：在接下來 k + 1 巡內胡牌的機率（累計）。 */
  byTurn: number[]
  /** 胡牌時平均是接下來第幾巡胡的（都沒胡時為 null）。 */
  avgTurn: number | null
  trials: number
}

export interface WinOddsOptions {
  /** 每種打法模擬幾次，預設 DEFAULT_TRIALS。 */
  trials?: number
  /** 亂數種子（同樣的種子結果一樣，方便測試）。 */
  seed?: number
  /** 最多模擬幾巡；預設模擬到牌摸完。 */
  maxTurns?: number
  /** 要不要考慮別人先胡（預設要）。關掉就是「別人都不胡的話」的機率。 */
  othersWin?: boolean
  /** 對手摸到你要的牌時，真的打出來的機率（預設 RON_FACTOR）。 */
  ronFactor?: number
}

export const DEFAULT_TRIALS = 500

/**
 * 別人在這一巡胡牌的機率（還沒有人胡的前提下），依「你打第幾張牌」排列。
 * 數據來源：中等機器人四家對打 1,500 局統計，稍微平滑過；困難、簡單機器人的數字差不多。
 * 超過表格的巡數用最後一個數字。
 */
export const OTHERS_WIN_BY_TURN = [
  0, 0.001, 0.001, 0.005, 0.01, 0.015, 0.04, 0.07, 0.085, 0.115, 0.125, 0.14, 0.17, 0.18, 0.2,
] as const
/**
 * 對手摸到你要的牌時，真的打出來給你胡的機率。
 * 對手不是「摸什麼打什麼」：有用的牌會留著，看到有人快聽牌也會防守。用機器人對局校準。
 */
export const RON_FACTOR = 0.5

const othersWinAt = (turn: number) => OTHERS_WIN_BY_TURN[Math.min(turn, OTHERS_WIN_BY_TURN.length - 1)]

/** 一手 3n+1 張的牌（等待摸牌時）的資訊，同一手牌只算一次。 */
interface HandInfo {
  shanten: number
  /** 摸到哪些牌會讓向聽數下降。 */
  useful: boolean[]
  /** 聽牌時，胡哪些牌。 */
  wins: boolean[]
}

const keyOf = (c: readonly number[], meldCount: number) => `${meldCount}:${c.join('')}`

/** 同一手牌的計算結果都記下來，模擬幾千次時很多手牌會重複出現。 */
class Simulator {
  private infoCache = new Map<string, HandInfo>()
  private discardCache = new Map<string, Tile>()

  constructor(private allowLiguLigu: boolean) {}

  /** 一手 3n+1 張的牌：向聽數、哪些牌有用、聽哪些牌。 */
  info(c: number[], meldCount: number): HandInfo {
    const key = keyOf(c, meldCount)
    let hit = this.infoCache.get(key)
    if (hit) return hit
    const now = shanten(c, meldCount)
    const useful: boolean[] = new Array(TILE_KINDS).fill(false)
    const wins: boolean[] = new Array(TILE_KINDS).fill(false)
    for (let t = 0; t < TILE_KINDS; t++) {
      if (c[t] >= 4) continue
      c[t]++
      // 嚦咕嚦咕這種特殊牌型，向聽數不是 0 也可能胡，所以每張都要檢查能不能胡
      if (now <= 1)
        wins[t] = isWinningHand(c, meldCount, {
          allowLiguLigu: this.allowLiguLigu,
        })
      if (now > 0) useful[t] = shanten(c, meldCount) < now
      c[t]--
    }
    hit = { shanten: now, useful, wins }
    this.infoCache.set(key, hit)
    return hit
  }

  /** 3n+2 張時，打哪張讓向聽數最低；一樣低時打最孤立的那張。 */
  bestDiscard(c: number[], meldCount: number): Tile {
    const key = keyOf(c, meldCount)
    const hit = this.discardCache.get(key)
    if (hit !== undefined) return hit
    let best = -1
    let bestS = Infinity
    let bestIso = -1
    for (let t = 0; t < TILE_KINDS; t++) {
      if (c[t] === 0) continue
      c[t]--
      const s = shanten(c, meldCount)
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
}

/** 吃碰：拿走 taken（自己手上的牌），亮出一組。 */
interface Call {
  taken: Tile[]
  meld: Meld
}

/**
 * 別人打出 t 時，要不要碰或吃（吃只能吃上家）：喊了能讓向聽數下降才喊。
 * 3n+2 張的向聽數就等於「打掉最好那張之後」的向聽數，所以算一次就知道。
 */
function findCall(c: number[], meldCount: number, now: number, t: Tile, fromLeft: boolean, from: number): Call | null {
  const better = (taken: Tile[]) => {
    for (const x of taken) c[x]--
    const s = shanten(c, meldCount + 1)
    for (const x of taken) c[x]++
    return s < now
  }
  if (c[t] >= 2 && better([t, t]))
    return {
      taken: [t, t],
      meld: { type: 'pung', tiles: [t, t, t], fromSeat: from },
    }
  if (fromLeft && t < 27) {
    const r = t % 9
    for (const [a, b] of [
      [-2, -1],
      [-1, 1],
      [1, 2],
    ]) {
      if (r + a < 0 || r + b > 8 || c[t + a] === 0 || c[t + b] === 0) continue
      if (better([t + a, t + b])) {
        return {
          taken: [t + a, t + b],
          meld: {
            type: 'chow',
            tiles: [t + a, t, t + b].sort((x, y) => x - y),
            fromSeat: from,
          },
        }
      }
    }
  }
  return null
}

/** 一張牌有多孤立（越大越孤立）：字牌只看張數；數牌看前後兩格內有幾張。 */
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

/** 輪到你打牌時（暗手 3n+2 張），模擬每一種打法。tiles 省略就模擬所有可以打的牌。 */
export function simulateWinOdds(view: PlayerView, rules: RuleConfig, tiles?: Tile[], opts: WinOddsOptions = {}): WinOdds[] {
  const me = view.seats[view.seat]
  const hand = toCounts(view.hand)
  const candidates = tiles ?? [...new Set(view.hand)]
  const starts = candidates.map((discard): SimStart => {
    if (hand[discard] === 0) throw new Error(`手上沒有這張牌：${discard}`)
    const counts = [...hand]
    counts[discard]--
    return { counts, melds: me.melds, oppsFirst: 3 }
  })
  return simulateStarts(view, rules, starts, opts).map((o, i) => ({
    tile: candidates[i],
    ...o,
  }))
}

/**
 * 模擬的起點：暗手 3n+1 張（等著摸牌），加上副露。
 * oppsFirst：你下一次摸牌之前，還有幾家對手要先摸打。打完牌之後是 3；
 * 上家打的牌你不要，馬上就輪到你摸，是 0；槓了之後馬上補牌，也是 0。
 */
export interface SimStart {
  counts: readonly number[]
  melds: readonly Meld[]
  oppsFirst: 0 | 1 | 2 | 3
}

export type SimOdds = Omit<WinOdds, 'tile'>

/**
 * 從幾個不同的起點模擬到牌摸完（打牌、吃碰槓之後、不吃碰都用這個）。
 * 每個起點都用同一組亂數，比較起來才公平。看不到的牌用 view 算（正在等回應的那張牌已經在牌河裡算過）。
 */
export function simulateStarts(view: PlayerView, rules: RuleConfig, starts: readonly SimStart[], opts: WinOddsOptions = {}): SimOdds[] {
  const trials = opts.trials ?? DEFAULT_TRIALS
  const me = view.seats[view.seat]

  // 看不到的牌：每種 4 張減掉看得到的
  const seen = visibleCounts(view)
  const unknown: Tile[] = []
  for (let t = 0; t < TILE_KINDS; t++) for (let k = seen[t]; k < 4; k++) unknown.push(t)
  const oppHandTiles = view.seats.filter((s) => s.seat !== view.seat).reduce((n, s) => n + s.handCount, 0)
  // 每巡用掉 4 張（三家對手各一張、你一張）
  const wallSize = Math.max(0, Math.min(view.wallDrawable, unknown.length - oppHandTiles))
  const turns = Math.min(Math.floor(wallSize / 4), opts.maxTurns ?? Infinity)

  const sim = new Simulator(allowsLiguLigu(rules))
  const othersWin = opts.othersWin ?? true
  const ronFactor = opts.ronFactor ?? RON_FACTOR
  /** 打掉這張之後，接下來是你的第幾張牌那一巡（查 OTHERS_WIN_BY_TURN 用）。 */
  const firstTurn = me.river.length + 1
  /** 三家對手的座位，依打牌順序：下家、對家、上家（只能吃上家的牌）。 */
  const oppSeats = [1, 2, 3].map((d) => (view.seat + d) % 4)
  const baseCtx = {
    flowers: me.flowers,
    seatWind: me.seatWind,
    roundWind: view.roundWind,
  }

  return starts.map((startState): SimOdds => {
    // 每種打法都用同一組亂數（common random numbers）：第 k 次模擬，每種打法碰到的牌山、
    // 別人先胡的時機、對手會不會打出你要的牌都一樣，打法之間的差距才不會被隨機雜訊放大。
    // 洗牌和過程中的隨機事件分開，而且過程的亂數每次模擬重新開始，免得用掉的次數不同就對不齊。
    const seed = opts.seed ?? 1
    const shuffleRng = createRng((seed * 7919) >>> 0)
    const start = startState.counts
    const pool = [...unknown]
    const winsByTurn = new Array(Math.max(1, turns)).fill(0)
    let wins = 0
    let tsumo = 0
    let taiSum = 0
    let turnSum = 0

    for (let trial = 0; trial < trials; trial++) {
      shuffleInPlace(pool, shuffleRng)
      const rng = createRng((Math.imul(seed, 0x9e3779b1) ^ Math.imul(trial + 1, 0x85ebca6b)) >>> 0)
      const c = [...start]
      const melds: Meld[] = [...startState.melds]
      let pos = oppHandTiles // 前面的牌是對手的暗手
      let won: { tile: Tile; selfDrawn: boolean; turn: number } | null = null
      for (let turn = 0; turn < turns && !won; turn++) {
        // 這一巡被別人先胡走了
        if (othersWin && rng() < othersWinAt(firstTurn + turn)) break
        let info = sim.info(c, melds.length)
        // 三家對手摸一張打一張；對手不一定會打出你要的牌（ronFactor）
        let called = false
        // 第一巡只有還沒打牌的對手要打（例如上家打的牌你不要，下一個就輪到你摸）
        for (let k = turn === 0 ? 3 - startState.oppsFirst : 0; k < 3 && !won && !called; k++) {
          const t = pool[pos++]
          if (rng() >= ronFactor) continue
          if (info.wins[t]) {
            won = { tile: t, selfDrawn: false, turn }
            break
          }
          if (info.shanten === 0) continue
          const call = findCall(c, melds.length, info.shanten, t, k === 2, oppSeats[k])
          if (call) {
            // 吃碰之後直接打一張，這一巡不用摸牌
            for (const x of call.taken) c[x]--
            melds.push(call.meld)
            c[sim.bestDiscard(c, melds.length)]--
            called = true
          }
        }
        if (won || called) continue
        // 換你摸
        const t = pool[pos++]
        if (info.wins[t]) {
          won = { tile: t, selfDrawn: true, turn }
          break
        }
        if (info.useful[t]) {
          c[t]++
          c[sim.bestDiscard(c, melds.length)]--
          info = sim.info(c, melds.length)
        }
      }
      if (!won) continue
      c[won.tile]++
      const concealed: Tile[] = []
      c.forEach((n, t) => {
        for (let k = 0; k < n; k++) concealed.push(t)
      })
      const score = scoreHand({ ...baseCtx, melds, concealed, winningTile: won.tile, selfDrawn: won.selfDrawn, lastTile: won.turn === turns - 1 }, rules)
      wins++
      if (won.selfDrawn) tsumo++
      taiSum += score.tai
      turnSum += won.turn + 1
      winsByTurn[won.turn]++
    }

    let acc = 0
    const byTurn = winsByTurn.slice(0, Math.max(1, turns)).map((n) => (acc += n) / trials)
    const avgTai = wins > 0 ? taiSum / wins : null
    return {
      winRate: wins / trials,
      tsumoRate: tsumo / trials,
      avgTai,
      expectedTai: avgTai === null ? 0 : (wins / trials) * avgTai,
      byTurn: turns > 0 ? byTurn : [0],
      avgTurn: wins > 0 ? turnSum / wins : null,
      trials,
    }
  })
}
