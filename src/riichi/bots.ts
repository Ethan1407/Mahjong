/**
 * 日麻的機器人（三種難度）與共用的判斷：放銃危險度、副露後有沒有役。
 *
 *   簡單：只看牌效，聽牌就立直，只碰役牌，不防守。
 *   普通：會看有沒有役才吃碰；有人立直時，自己還差很多就打安全牌。
 *   困難：防守看向聽數與手牌價值決定押或棄；牌效相同時留寶牌、赤寶牌；吃碰更謹慎。
 * 三麻：三種難度都會拔北（北寶＋補一張），只有在做國士無雙時留著北。
 * 包牌：普通、困難不打會讓人確定大三元、大四喜的牌（有別的牌可以打時）。
 */
import type { Rng } from '../engine'
import { kokushiShanten, riichiDiscards, riichiShanten, type RiichiDiscardOption } from './hand'
import type { RBot } from './match'
import type { RAction } from './round'
import { doraFromIndicator, isRed, isYaochu, kindCounts, kindOf, NORTH } from './tiles'
import { riichiVisibleCounts, type RView } from './view'
import type { Tile } from '../engine'

export type RiichiBotLevel = 'easy' | 'normal' | 'hard'

export const isValueKind = (v: RView, k: Tile) => k >= 31 || k === 27 + v.seats[v.seat].wind || k === 27 + v.roundWind

// ─────────────────────────── 危險度 ───────────────────────────

/** 誰有威脅：立直，或副露 2 組以上（有役牌、或看起來在做染手）。 */
export function threatSeats(v: RView): number[] {
  return v.seats.map((_st, s) => s).filter((s) => {
    if (s === v.seat) return false
    const st = v.seats[s]
    if (st.riichi > 0) return true
    return st.melds.filter((m) => m.type !== 'ankan').length >= 3
  })
}

/** 對某一家打出這種牌的放銃危險度（0 = 現物，1 = 很危險）。 */
export function tileDanger(v: RView, target: number, k: Tile, visible: number[]): number {
  const st = v.seats[target]
  const riverKinds = new Set(st.river.map((r) => kindOf(r.tile)))
  if (riverKinds.has(k)) return 0
  // 立直後別人打過、他沒有榮和的牌也安全（同巡／立直振聽）
  if (st.riichi > 0) {
    const after = v.seats.some((o, s) => s !== target && o.river.some((r, i) => kindOf(r.tile) === k && afterRiichi(v, target, s, i)))
    if (after) return 0
  }
  const left = 4 - visible[k]
  if (k >= 27) return left <= 0 ? 0 : left === 1 ? 0.05 : left === 2 ? 0.2 : 0.35
  const r = k % 9
  // 筋：4 打過 → 1、7 比較安全；兩邊的筋都打過 → 中張也比較安全
  const has = (rr: number) => rr >= 0 && rr <= 8 && riverKinds.has(k - r + rr)
  const sujiLow = r - 3 < 0 || has(r - 3)
  const sujiHigh = r + 3 > 8 || has(r + 3)
  let d = r === 0 || r === 8 ? 0.45 : r === 1 || r === 7 ? 0.6 : 0.85
  if (sujiLow && sujiHigh) d *= 0.35
  else if ((r <= 2 && sujiHigh) || (r >= 6 && sujiLow)) d *= 0.35
  if (left <= 0) d *= 0.3
  return d
}

/** 牌河中 seat 的第 index 張是不是在 target 立直之後打的（粗略：依各家打牌數比較）。 */
function afterRiichi(v: RView, target: number, seat: number, index: number): boolean {
  const ri = v.seats[target].riichiIndex
  if (ri < 0) return false
  // 打牌輪流進行：seat 在 target 之後的位置打出的第 index 張，大約對應 target 的第 index（或 index−1）張
  const n = v.seats.length
  const offset = (seat - target + n) % n
  return offset > 0 ? index >= ri : index > ri
}

/**
 * 打出這種牌會不會讓人碰了以後確定大三元（已經副露兩組三元牌，這是最後一種）或大四喜（已經三組風牌）。
 * 回傳那個人的座位，沒有就是 null。他還要手上有兩張才碰得到，所以看得到 3 張以上時不算。
 */
export function paoRiskSeat(v: RView, k: Tile, visible = riichiVisibleCounts(v)): number | null {
  if (!v.rules.pao || k < 27 || visible[k] >= 3) return null
  const dragon = k >= 31
  for (let s = 0; s < v.seats.length; s++) {
    if (s === v.seat) continue
    const kinds = v.seats[s].melds.filter((m) => m.type !== 'chi').map((m) => kindOf(m.tiles[0]))
    const same = kinds.filter((x) => (dragon ? x >= 31 : x >= 27 && x <= 30))
    if (same.includes(k)) continue
    if (same.length === (dragon ? 2 : 3)) return s
  }
  return null
}

export function totalDanger(v: RView, k: Tile, visible = riichiVisibleCounts(v)): number {
  return threatSeats(v).reduce((a, s) => a + tileDanger(v, s, k, visible), 0)
}

// ─────────────────────────── 副露與役 ───────────────────────────

/** 副露（吃碰後）還有沒有役的可能：役牌、斷么九、染手、對對和。 */
export function callHasYaku(v: RView, handAfter: Tile[], meldsKinds: Tile[][]): boolean {
  return callYakuPaths(v, handAfter, meldsKinds).length > 0
}

/**
 * 副露後還能做的役（粗略判斷）：
 *   役牌：碰出役牌，或手上有役牌對子（之後碰或當刻子）
 *   斷么九：喰斷規則下，副露都沒有么九、手上么九牌不超過 2 張
 *   染手：副露都是同一種花色（或字牌），手上別的花色不超過 2 張
 *   對對和：副露都是碰，手上的對子夠多
 */
export function callYakuPaths(v: RView, handAfter: Tile[], meldsKinds: Tile[][]): string[] {
  const out: string[] = []
  const kinds = handAfter.map(kindOf)
  const counts = kindCounts(handAfter)
  const melds = meldsKinds.flat()
  if (meldsKinds.some((m) => m[0] === m[1] && isValueKind(v, m[0]))) out.push('役牌（已經碰出）')
  else if ([27, 28, 29, 30, 31, 32, 33].some((k) => isValueKind(v, k) && counts[k] >= 2)) out.push('役牌（手上有役牌對子）')
  const all = [...kinds, ...melds]
  if (v.rules.kuitan && melds.every((k) => !isYaochu(k)) && kinds.filter(isYaochu).length <= 2) out.push('斷么九')
  for (let suit = 0; suit < 3; suit++) {
    if (melds.every((k) => k >= 27 || Math.floor(k / 9) === suit) && all.filter((k) => k < 27 && Math.floor(k / 9) !== suit).length <= 2) {
      out.push(all.some((k) => k >= 27) ? '混一色' : '清一色')
      break
    }
  }
  if (meldsKinds.every((m) => m[0] === m[1]) && counts.filter((n) => n >= 2).length >= 4 - meldsKinds.length + 1) out.push('對對和')
  return out
}

// ─────────────────────────── 打牌 ───────────────────────────

export const legalDiscardTiles = (v: RView) => v.legal.filter((a): a is Extract<RAction, { type: 'discard' }> => a.type === 'discard')

/** 同一種牌選哪一張實體牌打：留著赤五。 */
export function physicalFor(v: RView, k: Tile): Tile {
  const opts = legalDiscardTiles(v).filter((a) => kindOf(a.tile) === k && !a.riichi)
  return (opts.find((a) => !isRed(a.tile)) ?? opts[0]).tile
}

export function doraValue(v: RView, k: Tile): number {
  return v.doraIndicators.filter((i) => doraFromIndicator(i, v.rules.players) === k).length
}

function chooseDiscard(v: RView, level: RiichiBotLevel, rng: Rng): RAction {
  const me = v.seats[v.seat]
  const discards = legalDiscardTiles(v)
  if (me.riichi > 0) return discards[0]
  const legalKinds = new Set(discards.map((a) => kindOf(a.tile)))
  const visible = riichiVisibleCounts(v)
  const options = riichiDiscards(kindCounts(v.hand), me.melds.length, visible, v.avail).filter((o) => legalKinds.has(o.kind))
  const best = options[0]
  const threats = threatSeats(v)
  let pick: RiichiDiscardOption = best
  if (level !== 'easy' && threats.length > 0) {
    const fold = level === 'normal' ? best.shanten >= 2 : best.shanten >= 2 || (best.shanten === 1 && handValueGuess(v) < 2)
    const danger = (o: RiichiDiscardOption) => totalDanger(v, o.kind, visible)
    if (fold) {
      pick = [...options].sort((a, b) => danger(a) - danger(b) || a.shanten - b.shanten || b.effectiveCount - a.effectiveCount)[0]
    } else if (level === 'hard') {
      // 押的時候，同向聽數裡挑危險度低、進張還不錯的
      const same = options.filter((o) => o.shanten === best.shanten && o.effectiveCount >= best.effectiveCount * 0.7)
      pick = same.sort((a, b) => danger(a) - danger(b))[0] ?? best
    }
  } else {
    const ties = options.filter((o) => o.shanten === best.shanten && o.effectiveCount === best.effectiveCount)
    if (level === 'hard') {
      // 牌效一樣時：先打字牌（非役牌）、不打寶牌
      ties.sort((a, b) => keepScore(v, a.kind) - keepScore(v, b.kind))
      pick = ties[0]
    } else pick = ties[Math.floor(rng() * ties.length)]
  }
  // 普通、困難：不打會被包牌的牌（同向聽數有別的牌可以打時）
  if (level !== 'easy' && paoRiskSeat(v, pick.kind, visible) !== null) {
    const alt = options.find((o) => o.shanten <= pick.shanten && paoRiskSeat(v, o.kind, visible) === null)
    if (alt) pick = alt
  }
  const tile = physicalFor(v, pick.kind)
  const riichi = discards.find((a) => a.tile === tile && a.riichi)
  if (riichi && shouldRiichi(v, level)) return riichi
  return { type: 'discard', seat: v.seat, tile }
}

/** 留牌的價值（越低越先打）。 */
function keepScore(v: RView, k: Tile): number {
  let s = doraValue(v, k) * 3
  if (k >= 27) s += isValueKind(v, k) ? 1 : -1
  else if (k % 9 === 0 || k % 9 === 8) s += 0
  else s += 1
  return s
}

/** 粗估手牌有幾翻（寶牌 + 赤寶牌 + 役牌刻子）。 */
export function handValueGuess(v: RView): number {
  const kinds = [...v.hand, ...v.seats[v.seat].melds.flatMap((m) => m.tiles)]
  let han = kinds.filter(isRed).length + v.seats[v.seat].kita.length
  for (const t of kinds) han += doraValue(v, kindOf(t))
  const counts = kindCounts(kinds)
  for (let k = 27; k < 34; k++) if (counts[k] >= 3 && isValueKind(v, k)) han++
  if (v.seats[v.seat].melds.every((m) => m.type === 'ankan')) han++
  return han
}

function shouldRiichi(v: RView, level: RiichiBotLevel): boolean {
  if (level !== 'hard') return true
  // 已經有人立直、自己的聽牌又很少時，困難的機器人改成默聽或繼續打
  return v.wallLeft >= 8 || threatSeats(v).length === 0
}

// ─────────────────────────── 鳴牌 ───────────────────────────

/** 機器人的鳴牌決定（吃碰建議也用困難機器人的判斷）。 */
export function chooseClaim(v: RView, level: RiichiBotLevel): RAction {
  const pass: RAction = { type: 'pass', seat: v.seat }
  const ron = v.legal.find((a) => a.type === 'ron')
  if (ron) return ron
  const calls = v.legal.filter((a): a is Extract<RAction, { type: 'pon' | 'chi' }> => a.type === 'pon' || a.type === 'chi')
  if (calls.length === 0) return pass
  const me = v.seats[v.seat]
  const tile = v.pendingTile!
  const k = kindOf(tile)
  if (level === 'easy') {
    const pon = calls.find((a) => a.type === 'pon')
    return pon && isValueKind(v, k) ? pon : pass
  }
  if (threatSeats(v).length > 0 && level === 'hard') return pass
  const counts = kindCounts(v.hand)
  const now = riichiShanten(counts, me.melds.length)
  // 門前好形就不鳴（役牌碰除外）
  const menzen = me.melds.every((m) => m.type === 'ankan')
  let best: { a: RAction; shanten: number } | null = null
  for (const a of calls) {
    const rest = [...v.hand]
    for (const t of a.tiles) rest.splice(rest.indexOf(t), 1)
    const meldKinds = [...me.melds.map((m) => m.tiles.map(kindOf)), [...a.tiles.map(kindOf), k]]
    if (!callHasYaku(v, rest, meldKinds)) continue
    const after = Math.min(...riichiDiscards(kindCounts(rest), me.melds.length + 1, undefined, v.avail).map((o) => o.shanten))
    if (after >= now) continue
    if (menzen && now <= 1 && !(a.type === 'pon' && isValueKind(v, k))) continue
    if (!best || after < best.shanten) best = { a, shanten: after }
  }
  return best?.a ?? pass
}

// ─────────────────────────── 機器人 ───────────────────────────

/** discard：換掉「打哪張」的判斷（自我對打學出來的機器人用），其他沿用這個難度。 */
export function riichiBot(level: RiichiBotLevel, discard: RBot = (v, rng) => chooseDiscard(v, level, rng)): RBot {
  return (v, rng) => {
    if (v.phase === 'claim') return chooseClaim(v, level)
    const tsumo = v.legal.find((a) => a.type === 'tsumo')
    if (tsumo) return tsumo
    const kyuushu = v.legal.find((a) => a.type === 'kyuushu')
    if (kyuushu && (level === 'easy' || kokushiShanten(kindCounts(v.hand)) > 3)) return kyuushu
    const me = v.seats[v.seat]
    const counts = kindCounts(v.hand)
    const kita = v.legal.find((a) => a.type === 'kita')
    if (kita && shouldKita(v)) return kita
    for (const a of v.legal) {
      if (a.type !== 'ankan' && a.type !== 'kakan') continue
      if (me.riichi > 0 && a.type === 'ankan') return a
      if (threatSeats(v).length > 0) continue
      const rest = v.hand.filter((t) => kindOf(t) !== a.kind)
      const restCounts = kindCounts(a.type === 'ankan' ? rest : v.hand.filter((_t, i) => i !== v.hand.findIndex((x) => kindOf(x) === a.kind)))
      const before = Math.min(...riichiDiscards(counts, me.melds.length).map((o) => o.shanten))
      const after = riichiShanten(restCounts, me.melds.length + (a.type === 'ankan' ? 1 : 0))
      if (after <= before) return a
    }
    return discard(v, rng)
  }
}

/** 要不要拔北：幾乎都要（多一翻又多摸一張），做國士無雙時留著。 */
export function shouldKita(v: RView): boolean {
  const counts = kindCounts(v.hand)
  return !(v.seats[v.seat].melds.length === 0 && kokushiShanten(counts) <= 3 && counts[NORTH] <= 1)
}

export const RIICHI_BOT_NAMES: Record<RiichiBotLevel, string> = { easy: '簡單', normal: '普通', hard: '困難' }
