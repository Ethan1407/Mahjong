/**
 * 日麻的機器人（三種難度）與共用的判斷：放銃危險度、副露後有沒有役。
 *
 *   簡單：只看牌效，聽牌就立直，只碰役牌，不防守。
 *   普通：會看有沒有役才吃碰；有人立直時，自己還差很多就打安全牌。
 *   困難：防守看向聽數與手牌價值決定押或棄；牌效相同時留寶牌、赤寶牌；吃碰更謹慎。
 *         第二版（HARD_TWEAKS）：一向聽看會不會變好形、聽牌看點數與振聽、有人威脅時鳴了能聽牌還是鳴、
 *         副露三組的人有打點才當成威脅。
 * 三麻：三種難度都會拔北（北寶＋補一張），只有在做國士無雙時留著北。
 * 包牌：普通、困難不打會讓人確定大三元、大四喜的牌（有別的牌可以打時）。
 */
import type { Rng } from '../engine'
import { kokushiShanten, riichiDiscards, riichiShanten, riichiWaits, type RiichiDiscardOption } from './hand'
import type { RBot } from './match'
import type { RAction } from './round'
import { doraFromIndicator, isRed, isYaochu, kindCounts, kindOf, NORTH } from './tiles'
import { riichiVisibleCounts, type RView } from './view'
import { scoreAgari } from './score'
import { simulateChoices } from './pushSim'
import type { Tile } from '../engine'

export type RiichiBotLevel = 'easy' | 'normal' | 'hard'

/**
 * 困難機器人（第二版）的改進，每一項都可以單獨開關，用 npm run compare:riichi 量每一項的貢獻
 * （配對比較，16000 局；數字是每局點數差，對第一版、其他家也是第一版）：
 *   開著：shapeLook（約 +25）、waitChoice（+27 ±17）、callAttack（+12 ±21）、openThreat（+7 ±10）；
 *         四項一起：四麻 +93 ±29、三麻 +115 ±48。
 *   第三版再開：pushWait（+21 ±14）、callCare（四麻 +168 ±43、三麻 +138 ±45：門前兩向聽為了便宜的役鳴牌，和了點數掉很多）。
 *   第四版再開：riichiAlways（四麻 +12 ±5、三麻 +15 ±6）。
 *   第四版試過、都沒有變強（沒留下）：一向聽押的門檻 1 翻（−13 ±25）或 3 翻（−49 ±27）、一向聽也棄（−74 ±36）、
 *         不加槓（−6 ±5）、沒立直不槓（−12 ±12）、不喊九種九牌（−2 ±2）、門前三向聽以上不碰役牌（−36 ±19）、
 *         門前一向聽不碰役牌（−16 ±14）。
 *   試過沒有變強、預設關：pushFold（約 −40，棄太多、和了率掉）、callTenpai（−135，失去門前立直）、
 *         readDanger（−8 ±19）、valueKeep（−38 ±57）；沒有留下的：滿貫以上默聽（−20 ±12）、
 *         兩向聽往前看一步（−0 ±24，又慢 50%）。
 *   第五版試過、預設關：pushSim（押引模擬）。每次抽 24 次樣本時四麻 +28 ±17，但最慢一步要 1.2 秒；
 *         依牌山張數減少樣本、把思考時間壓到 0.3 秒以內後，四麻 +5 ±23、三麻 +27 ±44（在誤差範圍內）。
 * 全部關掉就是第一版的困難機器人（HARD_V1_TWEAKS）。
 */
export interface HardTweaks {
  /** 讀牌：壁（no chance）、one chance、副露的人只算有聽牌的機率、染手的人其他花色比較安全。 */
  readDanger: boolean
  /** 押引表：依聽牌好壞、打點、剩幾巡、有幾家立直決定押或棄（第一版是聽牌一律押、一向聽兩翻以上就押）。 */
  pushFold: boolean
  /** 一向聽時往前看一步：進張之後聽牌會是幾張的聽，偏好會變成好形的打法。 */
  shapeLook: boolean
  /** 進張差不多時留寶牌、做斷么。 */
  valueKeep: boolean
  /** 有人威脅時，吃碰後能聽牌（而且有役）還是會鳴。 */
  callAttack: boolean
  /** 門前一向聽時，吃碰後能直接聽牌（有役）也會鳴。 */
  callTenpai: boolean
  /** 副露三組的人，有寶牌、三元牌或在做染手才算威脅（四組一定算）。 */
  openThreat: boolean
  /** 選聽牌：每一種聽牌的剩餘張數 × 和了點數（沒役算 0、振聽打折），不只看張數。 */
  waitChoice: boolean
  /** 有人威脅、決定押而且要聽牌時：用「聽牌的期望點數 − 危險度 × 失點」選打哪張，不只挑最安全的。 */
  pushWait: boolean
  /** 門前的手只碰役牌：兩向聽以上也不為了斷么之類的便宜役吃碰（一向聽本來就不鳴）。 */
  callCare: boolean
  /** 有人威脅時也照樣立直（第一版在牌山剩不到 8 張時改默聽）。 */
  riichiAlways: boolean
  /** 押引拿不定時（有人立直、一向聽或聽牌），抽樣看不到的牌、押和棄各打完這一局比平均點數。 */
  pushSim: boolean
}
export const HARD_TWEAKS: HardTweaks = {
  readDanger: false,
  pushFold: false,
  shapeLook: true,
  valueKeep: false,
  callAttack: true,
  callTenpai: false,
  openThreat: true,
  waitChoice: true,
  pushWait: true,
  callCare: true,
  riichiAlways: true,
  pushSim: false,
}
export const HARD_V1_TWEAKS: HardTweaks = {
  readDanger: false,
  pushFold: false,
  shapeLook: false,
  valueKeep: false,
  callAttack: false,
  callTenpai: false,
  openThreat: false,
  waitChoice: false,
  pushWait: false,
  callCare: false,
  riichiAlways: false,
  pushSim: false,
}
export const HARD_TWEAK_NAMES: Record<keyof HardTweaks, string> = {
  readDanger: '讀牌（壁、one chance、副露與染手）',
  pushFold: '押引表',
  shapeLook: '一向聽看好形',
  valueKeep: '留寶牌、做斷么',
  callAttack: '有威脅時鳴牌聽牌',
  callTenpai: '門前一向聽鳴牌聽牌',
  openThreat: '副露的人有打點才算威脅',
  waitChoice: '選聽牌看點數與振聽',
  pushWait: '押的時候選聽牌看點數與危險度',
  callCare: '門前只碰役牌',
  riichiAlways: '有人威脅也照樣立直',
  pushSim: '模擬估計押引期望值',
}

export const isValueKind = (v: RView, k: Tile) => k >= 31 || k === 27 + v.seats[v.seat].wind || k === 27 + v.roundWind

// ─────────────────────────── 危險度 ───────────────────────────

/**
 * 誰有威脅：立直，或副露 3 組以上。
 * strictOpen（困難機器人第二版）：副露三組的人要有寶牌、赤寶牌、三元牌或在做染手才算。
 */
export function threatSeats(v: RView, strictOpen = false): number[] {
  return v.seats.map((_st, s) => s).filter((s) => {
    if (s === v.seat) return false
    const st = v.seats[s]
    if (st.riichi > 0) return true
    const open = st.melds.filter((m) => m.type !== 'ankan')
    if (strictOpen && open.length === 3) {
      const dora = v.doraIndicators.map((i) => doraFromIndicator(i, v.rules.players))
      return (
        open.some((m) => m.tiles.some((t) => isRed(t) || dora.includes(kindOf(t)))) || open.some((m) => kindOf(m.tiles[0]) >= 31) || flushSuitOf(v, s) !== null
      )
    }
    return open.length >= 3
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

/** 所有有威脅的人加總的危險度。read：用讀牌的版本（困難機器人第二版）。 */
export function totalDanger(v: RView, k: Tile, visible = riichiVisibleCounts(v), read = false, threats = threatSeats(v)): number {
  if (!read) return threats.reduce((a, s) => a + tileDanger(v, s, k, visible), 0)
  return threats.reduce((a, s) => a + tenpaiWeight(v, s) * readTileDanger(v, s, k, visible), 0)
}

/** 這一家有聽牌的機率（粗估）：立直 1；副露四組 0.9、三組 0.6。 */
export function tenpaiWeight(v: RView, target: number): number {
  const st = v.seats[target]
  if (st.riichi > 0) return 1
  const open = st.melds.filter((m) => m.type !== 'ankan').length
  return open >= 4 ? 0.9 : open === 3 ? 0.6 : 0
}

/** 副露的人在做哪一種花色的染手（副露都是同一種花色、牌河裡那種花色很少），沒有就是 null。 */
function flushSuitOf(v: RView, target: number): number | null {
  const st = v.seats[target]
  if (st.riichi > 0) return null
  const open = st.melds.filter((m) => m.type !== 'ankan')
  if (open.length < 2) return null
  const suits = new Set(open.map((m) => kindOf(m.tiles[0])).filter((k) => k < 27).map((k) => Math.floor(k / 9)))
  if (suits.size !== 1) return null
  const suit = [...suits][0]
  const inRiver = st.river.filter((r) => kindOf(r.tile) < 27 && Math.floor(kindOf(r.tile) / 9) === suit).length
  return inRiver <= 1 ? suit : null
}

/**
 * 讀牌版的危險度：在 tileDanger 的筋之外，加上
 *   壁（no chance）：兩面要用到的牌四張都看得到，那一邊就不會是兩面；三張看得到（one chance）算一半。
 *   染手：做某一色的人，其他花色的數牌比較安全。
 */
export function readTileDanger(v: RView, target: number, k: Tile, visible: number[]): number {
  const base = tileDanger(v, target, k, visible)
  if (base === 0 || k >= 27) return base
  const flush = flushSuitOf(v, target)
  if (flush !== null && Math.floor(k / 9) !== flush) return base * 0.15
  const st = v.seats[target]
  const riverKinds = new Set(st.river.map((r) => kindOf(r.tile)))
  const r = k % 9
  // 兩面的兩邊：下面 (r−2, r−1) 等 r 和 r−3；上面 (r+1, r+2) 等 r 和 r+3
  const side = (a: number, b: number, other: number) => {
    if (a < 0 || b > 8) return -1 // 沒有這一邊
    if (other >= 0 && other <= 8 && riverKinds.has(k - r + other)) return 0 // 筋
    const wall = Math.max(visible[k - r + a], visible[k - r + b])
    return wall >= 4 ? 0 : wall === 3 ? 0.5 : 1
  }
  const sides = [side(r - 2, r - 1, r - 3), side(r + 1, r + 2, r + 3)].filter((x) => x >= 0)
  if (sides.length === 0) return base
  const ryanmen = sides.reduce((a, b) => a + b, 0) / sides.length
  // 原本的筋判斷已經在 base 裡乘過 0.35；這裡重新算：沒有兩面的可能時剩 35%
  const raw = r === 0 || r === 8 ? 0.45 : r === 1 || r === 7 ? 0.6 : 0.85
  const left = 4 - visible[k]
  return Math.min(base, raw * (0.35 + 0.65 * ryanmen) * (left <= 0 ? 0.3 : 1))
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

/** 押引模擬的設定（比較、調整用）。 */
/** 押引模擬：抽樣次數 × 牌山剩的張數不超過 budget（控制思考時間），最少 minSamples、最多 samples 次；模擬差 margin 點以上才推翻規則。 */
export const PUSH_SIM = { samples: 24, minSamples: 4, budget: 250, margin: 1500 }

function chooseDiscard(v: RView, level: RiichiBotLevel, rng: Rng, tweaks: HardTweaks = HARD_TWEAKS, force?: 'push' | 'fold'): RAction {
  const me = v.seats[v.seat]
  const discards = legalDiscardTiles(v)
  if (me.riichi > 0) return discards[0]
  const legalKinds = new Set(discards.map((a) => kindOf(a.tile)))
  const visible = riichiVisibleCounts(v)
  const options = riichiDiscards(kindCounts(v.hand), me.melds.length, visible, v.avail).filter((o) => legalKinds.has(o.kind))
  const best = options[0]
  const threats = threatSeats(v, level === 'hard' && tweaks.openThreat)
  let pick: RiichiDiscardOption = best
  if (level !== 'easy' && threats.length > 0) {
    const read = level === 'hard' && tweaks.readDanger
    const danger = (o: RiichiDiscardOption) => totalDanger(v, o.kind, visible, read, threats)
    const ruleFold =
      level === 'normal'
        ? best.shanten >= 2
        : tweaks.pushFold
          ? shouldFold(v, best, threats, danger(best))
          : best.shanten >= 2 || (best.shanten === 1 && handValueGuess(v) < 2)
    const fold = force ? force === 'fold' : ruleFold
    const foldPick = () => [...options].sort((a, b) => danger(a) - danger(b) || a.shanten - b.shanten || b.effectiveCount - a.effectiveCount)[0]
    const pushPick = () => {
      if (level !== 'hard') return best
      // 押的時候，同向聽數裡挑危險度低、進張還不錯的
      const same = options.filter((o) => o.shanten === best.shanten && o.effectiveCount >= best.effectiveCount * 0.7)
      let p = same.sort((a, b) => danger(a) - danger(b))[0] ?? best
      if (tweaks.pushWait && best.shanten === 0) {
        // 危險度 1 約當 10000 點的期望損失（權重 8000～40000 結果差不多）
        const K = 10000
        let bestScore = -Infinity
        for (const o of options) {
          if (o.shanten !== 0) continue
          const score = tenpaiValue(v, o, visible) - danger(o) * K
          if (score > bestScore) {
            bestScore = score
            p = o
          }
        }
      }
      return p
    }
    pick = fold ? foldPick() : pushPick()
    if (!force && level === 'hard' && tweaks.pushSim && best.shanten <= 1 && threats.some((s) => v.seats[s].riichi > 0)) {
      const a = pushPick()
      const b = foldPick()
      if (a.kind !== b.kind && danger(a) > 0.05) {
        const base: HardTweaks = { ...tweaks, pushSim: false }
        const forced = (mode: 'push' | 'fold'): RBot => riichiBot('hard', (w, r) => chooseDiscard(w, 'hard', r, base, mode), base)
        const sim = simulateChoices(
          v,
          [
            { action: finishDiscard(v, level, tweaks, options, a, discards, visible), self: forced('push') },
            { action: finishDiscard(v, level, tweaks, options, b, discards, visible), self: forced('fold') },
          ],
          riichiHardBot(base),
          threats,
          Math.max(PUSH_SIM.minSamples, Math.min(PUSH_SIM.samples, Math.floor(PUSH_SIM.budget / Math.max(1, v.wallLeft)))),
          rng,
        )
        if (sim) pick = sim[0] - sim[1] > (fold ? PUSH_SIM.margin : -PUSH_SIM.margin) ? a : b
      }
    }
  } else {
    const ties = options.filter((o) => o.shanten === best.shanten && o.effectiveCount === best.effectiveCount)
    if (level === 'hard' && tweaks.waitChoice && best.shanten === 0) {
      pick = waitPick(v, options, visible) ?? ties[0]
    } else if (level === 'hard' && (tweaks.shapeLook || tweaks.valueKeep)) {
      pick = buildPick(v, options, visible, tweaks)
    } else if (level === 'hard') {
      // 牌效一樣時：先打字牌（非役牌）、不打寶牌
      ties.sort((a, b) => keepScore(v, a.kind) - keepScore(v, b.kind))
      pick = ties[0]
    } else pick = ties[Math.floor(rng() * ties.length)]
  }
  return finishDiscard(v, level, tweaks, options, pick, discards, visible)
}

/** 選好牌種之後：避開包牌、決定要不要立直，變成實際的動作。 */
function finishDiscard(
  v: RView,
  level: RiichiBotLevel,
  tweaks: HardTweaks,
  options: RiichiDiscardOption[],
  chosen: RiichiDiscardOption,
  discards: Extract<RAction, { type: 'discard' }>[],
  visible: number[],
): RAction {
  let pick = chosen
  // 普通、困難：不打會被包牌的牌（同向聽數有別的牌可以打時）
  if (level !== 'easy' && paoRiskSeat(v, pick.kind, visible) !== null) {
    const alt = options.find((o) => o.shanten <= pick.shanten && paoRiskSeat(v, o.kind, visible) === null)
    if (alt) pick = alt
  }
  const tile = physicalFor(v, pick.kind)
  const riichi = discards.find((a) => a.tile === tile && a.riichi)
  if (riichi && (shouldRiichi(v, level) || (level === 'hard' && tweaks.riichiAlways))) return riichi
  return { type: 'discard', seat: v.seat, tile }
}

/**
 * 押引表（困難機器人第二版）：牌效最好的那張打出去之後的狀態。
 *   聽牌：好形（剩 4 張以上）或打點夠（約 3 翻以上）就押；愚形又便宜、要打的牌又危險就棄。兩家立直時更保守。
 *   一向聽：打點大（約 4 翻以上）、進張多、還有時間才押。
 *   兩向聽以上：棄。
 * 威脅只有副露的人（沒有人立直）時，照第一版的門檻（一向聽兩翻以上就押）。
 */
function shouldFold(v: RView, best: RiichiDiscardOption, threats: number[], bestDanger: number): boolean {
  if (best.shanten >= 2) return true
  const han = handValueGuess(v) + (v.dealer === v.seat ? 1 : 0)
  const riichis = threats.filter((s) => v.seats[s].riichi > 0).length
  if (riichis === 0) return best.shanten === 1 && han < 2
  if (bestDanger < 0.15) return false // 牌效最好的那張本來就不危險
  if (best.shanten === 0) {
    const good = best.effectiveCount >= 4
    if (riichis >= 2) return !(good && han >= 2) && han < 4
    return !good && han < 3
  }
  return !(han >= 4 && best.effectiveCount >= 12 && v.wallLeft >= 24)
}

/**
 * 沒有威脅時的打牌（困難機器人第二版）：同向聽數、進張不要差太多的打法裡，
 * 一向聽時看進張之後的聽牌張數（好形），再加上留寶牌、做斷么的價值。
 */
function buildPick(v: RView, options: RiichiDiscardOption[], visible: number[], tweaks: HardTweaks): RiichiDiscardOption {
  const best = options[0]
  const cands = options.filter((o) => o.shanten === best.shanten && o.effectiveCount >= best.effectiveCount * 0.6)
  const meldCount = v.seats[v.seat].melds.length
  const counts = kindCounts(v.hand)
  const yaochu = v.hand.filter((t) => isYaochu(kindOf(t))).length
  const tanyaoOk = v.rules.kuitan || v.seats[v.seat].melds.every((m) => m.type === 'ankan')
  let pick = cands[0]
  let bestScore = -Infinity
  for (const o of cands) {
    let score = o.effectiveCount
    if (tweaks.shapeLook && best.shanten === 1) score = shapeScore(counts, o, meldCount, visible, v.avail) / 5
    if (tweaks.valueKeep) {
      score -= doraValue(v, o.kind) * 3
      if (tanyaoOk && yaochu <= 3 && isYaochu(o.kind)) score += 1
    }
    score -= keepScore(v, o.kind) * 0.01
    if (score > bestScore) {
      bestScore = score
      pick = o
    }
  }
  return pick
}

/**
 * 聽牌時選打哪張：每一種聽牌剩幾張 × 和了點數（門前算立直、副露算默聽；沒役算 0），
 * 振聽（聽的牌自己打過）只能自摸，打 4 折。
 */
function waitPick(v: RView, options: RiichiDiscardOption[], visible: number[]): RiichiDiscardOption | null {
  let pick: RiichiDiscardOption | null = null
  let bestValue = -1
  for (const o of options) {
    if (o.shanten !== 0) continue
    const value = tenpaiValue(v, o, visible)
    if (value > bestValue) {
      bestValue = value
      pick = o
    }
  }
  return pick
}

/** 打 o 聽牌時的價值：每一種聽牌剩幾張 × 榮和點數（門前算立直；沒役算 0），振聽打 4 折。 */
export function tenpaiValue(v: RView, o: RiichiDiscardOption, visible: number[]): number {
  const me = v.seats[v.seat]
  const menzen = me.melds.every((m) => m.type === 'ankan')
  const riverKinds = new Set(me.river.map((r) => kindOf(r.tile)))
  const mult = v.dealer === v.seat ? 6 : 4
  const hand = [...v.hand]
    hand.splice(hand.indexOf(physicalFor(v, o.kind)), 1)
    const furiten = o.effective.some((w) => riverKinds.has(w))
    let value = 0
    for (const w of o.effective) {
      const left = Math.max(0, 4 - visible[w])
      if (left === 0) continue
      const r = scoreAgari(
        {
          hand: [...hand, w],
          melds: me.melds,
          winTile: w,
          tsumo: false,
          seatWind: me.wind,
          roundWind: v.roundWind,
          riichi: menzen ? 1 : 0,
          doraIndicators: v.doraIndicators,
          players: v.rules.players,
          kita: me.kita,
        },
        v.rules,
      )
      if (r) value += left * r.base * mult
    }
  return furiten ? value * 0.4 : value
}

/** 一向聽打 o 之後的好形程度：每一種進張剩幾張 × 摸到後能聽幾張，加總（出牌建議也用）。 */
export function shapeValue(v: RView, o: RiichiDiscardOption, visible: number[]): number {
  return shapeScore(kindCounts(v.hand), o, v.seats[v.seat].melds.length, visible, v.avail)
}

/** 一向聽打掉 o 之後：每一種進張（剩幾張）× 摸到後能聽的張數，加總。 */
function shapeScore(counts: number[], o: RiichiDiscardOption, meldCount: number, visible: number[], avail: readonly boolean[] | undefined): number {
  const x = [...counts]
  x[o.kind]--
  let total = 0
  for (const t of o.effective) {
    const left = Math.max(0, 4 - visible[t])
    if (left === 0) continue
    x[t]++
    let bestWait = 0
    for (let d = 0; d < 34; d++) {
      if (x[d] === 0 || d === t) continue
      x[d]--
      if (riichiShanten(x, meldCount) === 0) {
        const waits = riichiWaits(x, meldCount, avail)
        const n = waits.reduce((a, w) => a + Math.max(0, 4 - visible[w] - (w === t ? 1 : 0)), 0)
        if (n > bestWait) bestWait = n
      }
      x[d]++
    }
    x[t]--
    total += left * bestWait
  }
  return total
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
export function chooseClaim(v: RView, level: RiichiBotLevel, tweaks: HardTweaks = HARD_TWEAKS): RAction {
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
  const hard2 = level === 'hard'
  const threatened = threatSeats(v, hard2 && tweaks.openThreat).length > 0
  if (threatened && hard2 && !tweaks.callAttack) return pass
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
    if (menzen && now <= 1 && !(a.type === 'pon' && isValueKind(v, k)) && !(hard2 && tweaks.callTenpai && after === 0)) continue
    if (hard2 && tweaks.callCare && menzen && !(a.type === 'pon' && isValueKind(v, k))) continue
    // 有威脅時只在鳴了能聽牌時鳴（callAttack）
    if (hard2 && threatened && after > 0) continue
    if (!best || after < best.shanten) best = { a, shanten: after }
  }
  return best?.a ?? pass
}

// ─────────────────────────── 機器人 ───────────────────────────

/** discard：換掉「打哪張」的判斷（自我對打學出來的機器人用），其他沿用這個難度。 */
export function riichiBot(level: RiichiBotLevel, discard: RBot = (v, rng) => chooseDiscard(v, level, rng), tweaks: HardTweaks = HARD_TWEAKS): RBot {
  return (v, rng) => {
    if (v.phase === 'claim') return chooseClaim(v, level, tweaks)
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

/** 指定改進開關的困難機器人（比較用）。 */
export const riichiHardBot = (tweaks: HardTweaks): RBot => riichiBot('hard', (v, rng) => chooseDiscard(v, 'hard', rng, tweaks), tweaks)

/** 要不要拔北：幾乎都要（多一翻又多摸一張），做國士無雙時留著。 */
export function shouldKita(v: RView): boolean {
  const counts = kindCounts(v.hand)
  return !(v.seats[v.seat].melds.length === 0 && kokushiShanten(counts) <= 3 && counts[NORTH] <= 1)
}

export const RIICHI_BOT_NAMES: Record<RiichiBotLevel, string> = { easy: '簡單', normal: '普通', hard: '困難' }
