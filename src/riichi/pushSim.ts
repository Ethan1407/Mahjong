/**
 * 押引模擬（困難機器人第五版）：從自己看得到的局面，抽樣看不到的牌（別家手牌、牌山、王牌），
 * 把同一個抽樣分別用「押」和「棄」打完這一局，比平均點數。
 *
 * 抽樣時有威脅的人（立直、副露很多）一定給一副聽牌的手（立直的人不振聽），其他人隨機。
 * 這裡只看得到 RView，不會偷看真正的手牌。
 */
import { shuffle, type Rng, type Tile } from '../engine'
import { riichiWaits } from './hand'
import { playOutRiichiRound, type RBot } from './match'
import { applyRiichiAction, type RAction, type RPlayer, type RRoundState } from './round'
import { kindCounts, kindOf, riichiTileSet } from './tiles'
import type { RView } from './view'

/** 看得到的實體牌（自己手牌、牌河、副露、拔北、寶牌指示牌）從整副牌拿掉，剩下的就是看不到的牌。 */
export function unseenTiles(v: RView): Tile[] | null {
  const pool = riichiTileSet(v.rules.akaDora, v.rules.players)
  const take = (t: Tile) => {
    let i = pool.indexOf(t)
    if (i < 0) i = pool.findIndex((x) => kindOf(x) === kindOf(t))
    if (i < 0) return false
    pool.splice(i, 1)
    return true
  }
  const seen: Tile[] = [...v.hand, ...v.doraIndicators]
  for (const st of v.seats) {
    for (const r of st.river) if (!r.claimed) seen.push(r.tile)
    for (const m of st.melds) seen.push(...m.tiles)
    seen.push(...st.kita)
  }
  for (const t of seen) if (!take(t)) return null
  return pool
}

/** 立直的人一定不是在等的牌：自己的牌河（現物），和立直之後別家打出、他沒有榮和的牌（粗略：依各家打牌數比較）。 */
function safeAgainstRiichi(v: RView, target: number): Set<Tile> {
  const out = new Set(v.seats[target].river.map((r) => kindOf(r.tile)))
  const ri = v.seats[target].riichiIndex
  const n = v.seats.length
  v.seats.forEach((st, seat) => {
    if (seat === target) return
    const offset = (seat - target + n) % n
    st.river.forEach((r, i) => {
      if (offset > 0 ? i >= ri : i > ri) out.add(kindOf(r.tile))
    })
  })
  return out
}

/** 從牌堆（牌種張數）湊一副聽牌：m 組面子＋雀頭，再拿掉一張。湊不出來回傳 null。 */
function tenpaiKinds(counts: number[], m: number, rng: Rng, avoid: Set<Tile>): Tile[] | null {
  for (let attempt = 0; attempt < 40; attempt++) {
    const c = [...counts]
    const hand: Tile[] = []
    let ok = true
    for (let g = 0; g < m && ok; g++) {
      ok = false
      for (let tries = 0; tries < 30; tries++) {
        const k = Math.floor(rng() * 34)
        const seq = k < 27 && k % 9 <= 6 && rng() < 0.7
        if (seq) {
          if (c[k] > 0 && c[k + 1] > 0 && c[k + 2] > 0) {
            c[k]--, c[k + 1]--, c[k + 2]--
            hand.push(k, k + 1, k + 2)
            ok = true
            break
          }
        } else if (c[k] >= 3) {
          c[k] -= 3
          hand.push(k, k, k)
          ok = true
          break
        }
      }
    }
    if (!ok) continue
    const pairs = [...c.keys()].filter((k) => c[k] >= 2)
    if (pairs.length === 0) continue
    const p = pairs[Math.floor(rng() * pairs.length)]
    hand.push(p, p)
    hand.splice(Math.floor(rng() * hand.length), 1)
    const waits = riichiWaits(kindCounts(hand), 4 - m)
    if (waits.length === 0 || waits.some((w) => avoid.has(w))) continue
    return hand
  }
  return null
}

/**
 * 抽樣一個和看得到的局面一致的完整局面（輪到自己打牌）。
 * threats：要給聽牌手的座位。抽不出來回傳 null。
 */
export function sampleRound(v: RView, threats: number[], rng: Rng): RRoundState | null {
  const unseen = unseenTiles(v)
  if (!unseen) return null
  const n = v.rules.players
  const handCounts = v.seats.map((st) => st.handCount)
  const hiddenIndicators = 5 - v.doraIndicators.length
  const need = handCounts.reduce((a, b, i) => (i === v.seat ? a : a + b), 0) + v.wallLeft + 4 + hiddenIndicators + 5
  if (need !== unseen.length) return null
  let pool = shuffle(unseen, rng)
  const hands: Tile[][] = new Array(n).fill(null).map(() => [])
  hands[v.seat] = [...v.hand]
  const takeKind = (k: Tile): Tile => {
    const i = pool.findIndex((t) => kindOf(t) === k)
    return pool.splice(i, 1)[0]
  }
  for (const s of threats) {
    if (s === v.seat || handCounts[s] % 3 !== 1) continue
    const m = (handCounts[s] - 1) / 3
    const counts = new Array(34).fill(0)
    for (const t of pool) counts[kindOf(t)]++
    const avoid = v.seats[s].riichi > 0 ? safeAgainstRiichi(v, s) : new Set<Tile>()
    const kinds = tenpaiKinds(counts, m, rng, avoid)
    if (!kinds) return null
    hands[s] = kinds.map(takeKind)
  }
  for (let s = 0; s < n; s++) if (s !== v.seat && hands[s].length === 0) hands[s] = pool.splice(0, handCounts[s])
  const live = pool.splice(0, v.wallLeft)
  const rinshan = pool.splice(0, 4)
  const indicators = [...v.doraIndicators, ...pool.splice(0, hiddenIndicators)]
  const ura = pool.splice(0, 5)
  pool = []
  const players: RPlayer[] = v.seats.map((st, i) => ({
    hand: hands[i],
    melds: st.melds.map((m) => ({ ...m, tiles: [...m.tiles] })),
    river: st.river.map((r) => ({ ...r })),
    riichi: st.riichi,
    riichiIndex: st.riichiIndex,
    ippatsu: false,
    tempFuriten: false,
    riichiFuriten: false,
    kuikae: [],
    discards: st.river.length,
    kita: [...st.kita],
    pao: [],
  }))
  const scores = v.seats.map((st) => st.score)
  return {
    config: { seed: 0, dealer: v.dealer, roundWind: v.roundWind, handIndex: 0, honba: v.honba, kyoutaku: v.kyoutaku, scores, rules: v.rules },
    rules: v.rules,
    live,
    rinshan,
    indicators,
    ura,
    doraCount: v.doraIndicators.length,
    pendingDora: 0,
    players,
    scores: [...scores],
    kyoutaku: v.kyoutaku,
    turn: v.seat,
    phase: 'discard',
    drewThisTurn: true,
    lastDrawn: v.lastDrawn,
    rinshanDraw: false,
    uninterrupted: false,
    riichiPending: null,
    kans: v.seats.map((st) => st.melds.filter((m) => m.type === 'minkan' || m.type === 'kakan' || m.type === 'ankan').length),
    pending: null,
    result: null,
    log: [],
    steps: [],
  }
}

/**
 * 每個候選動作（這一手打什麼）配上之後自己要用的機器人，用同一批抽樣打完，回傳每個候選的平均點數變化。
 * others：別家用的機器人。抽樣失敗的那一次就跳過；全部失敗回傳 null。
 */
export function simulateChoices(
  v: RView,
  choices: { action: RAction; self: RBot }[],
  others: RBot,
  threats: number[],
  samples: number,
  rng: Rng,
): number[] | null {
  const totals = choices.map(() => 0)
  let used = 0
  for (let i = 0; i < samples; i++) {
    const base = sampleRound(v, threats, rng)
    if (!base) continue
    const seed = Math.floor(rng() * 2 ** 31)
    let okAll = true
    const outs: number[] = []
    for (const c of choices) {
      const bots: RBot[] = v.seats.map((_, s) => (s === v.seat ? c.self : others))
      try {
        const start = applyRiichiAction(base, c.action)
        const end = playOutRiichiRound(start, bots, seededRng(seed))
        const r = end.result
        if (!r) {
          okAll = false
          break
        }
        outs.push(r.deltas[v.seat])
      } catch {
        okAll = false
        break
      }
    }
    if (!okAll) continue
    outs.forEach((d, j) => (totals[j] += d))
    used++
  }
  return used === 0 ? null : totals.map((t) => t / used)
}

function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
