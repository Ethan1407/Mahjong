/**
 * 日麻的計分：役、符、翻、點數（規則見 docs/RULES_RIICHI.md）。
 *
 * 一手牌可能有好幾種拆法，和了的那張牌也可能有好幾種看法（例如 2334 和 4 可以看成單騎或嵌張），
 * 每一種都算一次，取點數最高的（點數一樣取翻數高的）。
 * 沒有役（寶牌不算役）時回傳 null：這手牌不能和。
 */
import { decompose, type Tile } from '../engine'
import { isChiitoitsu, isKokushi, YAOCHU } from './hand'
import { DEFAULT_RIICHI_RULES, type RiichiRules } from './rules'
import { doraFromIndicator, isRed, isYaochu, kindCounts, kindOf } from './tiles'

export type RMeldType = 'chi' | 'pon' | 'minkan' | 'kakan' | 'ankan'

export interface RMeld {
  type: RMeldType
  /** 實體牌（可能有赤五）。 */
  tiles: Tile[]
  /** 吃碰明槓的牌來自哪個座位。 */
  from?: number
  /** 從別人那裡拿來的那一張。 */
  called?: Tile
}

export const isOpenMeld = (m: RMeld) => m.type !== 'ankan'
export const isKan = (m: RMeld) => m.type === 'minkan' || m.type === 'kakan' || m.type === 'ankan'

export interface AgariContext {
  /** 暗手（實體牌，含和了的那張）。 */
  hand: Tile[]
  melds: RMeld[]
  /** 和了的那張（實體牌）。 */
  winTile: Tile
  tsumo: boolean
  /** 自風、場風：0 東 … 3 北。 */
  seatWind: number
  roundWind: number
  /** 0 沒有立直、1 立直、2 雙立直。 */
  riichi: 0 | 1 | 2
  ippatsu?: boolean
  rinshan?: boolean
  chankan?: boolean
  /** 海底摸月（摸最後一張自摸）。 */
  haitei?: boolean
  /** 河底撈魚（榮和最後一張打出的牌）。 */
  houtei?: boolean
  tenhou?: boolean
  chiihou?: boolean
  doraIndicators: Tile[]
  /** 裏寶牌指示牌（只有立直時才算）。 */
  uraIndicators?: Tile[]
  /** 人數（三麻的寶牌：1 萬指示 9 萬）。預設 4。 */
  players?: number
  /** 拔出來的北（三麻）：每張 1 翻北寶，北是寶牌時也算寶牌。 */
  kita?: Tile[]
}

export interface YakuItem {
  name: string
  /** 翻數（役滿時為 0）。 */
  han: number
  /** 役滿倍數（一般的役為 0）。 */
  yakuman?: number
}

export interface FuItem {
  name: string
  fu: number
}

export type LimitName = '滿貫' | '跳滿' | '倍滿' | '三倍滿' | '累計役滿' | '役滿' | '雙倍役滿' | '三倍役滿' | '四倍役滿' | '五倍役滿' | '六倍役滿'

export interface AgariResult {
  /** 役（不含寶牌）。 */
  yaku: YakuItem[]
  dora: number
  ura: number
  aka: number
  /** 北寶（三麻拔北）的翻數。 */
  kita: number
  /** 總翻數（含寶牌；役滿時為 0）。 */
  han: number
  fu: number
  fuItems: FuItem[]
  /** 役滿倍數（0 = 不是役滿）。 */
  yakuman: number
  /** 基本點（計算付款用）。 */
  base: number
  limit: LimitName | null
}

// ─────────────────────────── 拆好的牌型 ───────────────────────────

type WaitType = 'ryanmen' | 'kanchan' | 'penchan' | 'shanpon' | 'tanki'

interface Group {
  type: 'chi' | 'pon' | 'kan'
  /** 刻子的牌種，或順子最小的那張。 */
  tile: Tile
  /** 副露（明的）。 */
  open: boolean
  /** 算不算暗刻（暗刻、暗槓；榮和湊成的刻子不算）。 */
  concealed: boolean
}

interface Shape {
  groups: Group[]
  pair: Tile
  wait: WaitType
}

const WAIT_FU: Record<WaitType, number> = { ryanmen: 0, shanpon: 0, kanchan: 2, penchan: 2, tanki: 2 }

const WIND_NAMES = ['東', '南', '西', '北']
const DRAGON_NAMES: Record<number, string> = { 31: '中', 32: '發', 33: '白' }

const groupTiles = (g: Group): Tile[] => (g.type === 'chi' ? [g.tile, g.tile + 1, g.tile + 2] : [g.tile, g.tile, g.tile])
const hasYaochu = (g: Group) => groupTiles(g).some(isYaochu)
const suitOfKind = (k: Tile) => (k < 27 ? Math.floor(k / 9) : 3)

function meldGroup(m: RMeld): Group {
  const k = kindOf(m.tiles[0])
  if (m.type === 'chi') return { type: 'chi', tile: Math.min(...m.tiles.map(kindOf)), open: true, concealed: false }
  if (m.type === 'pon') return { type: 'pon', tile: k, open: true, concealed: false }
  return { type: 'kan', tile: k, open: m.type !== 'ankan', concealed: m.type === 'ankan' }
}

/** 一般型的所有拆法 × 和了牌的所有看法。 */
function standardShapes(ctx: AgariContext): Shape[] {
  const counts = kindCounts(ctx.hand)
  const w = kindOf(ctx.winTile)
  const meldGroups = ctx.melds.map(meldGroup)
  const out: Shape[] = []
  for (const d of decompose(counts)) {
    const concealed: Group[] = d.sets.map((s) => ({ type: s.kind === 'chow' ? 'chi' : 'pon', tile: s.tile, open: false, concealed: s.kind === 'pung' }))
    const make = (wait: WaitType, ronPon: number | null): Shape => ({
      groups: [...concealed.map((g, i) => (i === ronPon ? { ...g, concealed: false } : g)), ...meldGroups],
      pair: d.pair,
      wait,
    })
    if (d.pair === w) out.push(make('tanki', null))
    concealed.forEach((g, i) => {
      if (g.type === 'pon' && g.tile === w) out.push(make('shanpon', ctx.tsumo ? null : i))
      if (g.type !== 'chi' || w < g.tile || w > g.tile + 2) return
      const r = g.tile % 9
      if (w === g.tile + 1) out.push(make('kanchan', null))
      else if (w === g.tile) out.push(make(r === 6 ? 'penchan' : 'ryanmen', null))
      else out.push(make(r === 0 ? 'penchan' : 'ryanmen', null))
    })
  }
  return out
}

// ─────────────────────────── 役 ───────────────────────────

interface Common {
  ctx: AgariContext
  rules: RiichiRules
  menzen: boolean
  /** 所有牌的牌種（暗手 + 副露，槓算 4 張）。 */
  allKinds: Tile[]
}

/** 不看拆法的役（立直、一發、自摸、海底……）。 */
function situationYaku(c: Common): YakuItem[] {
  const { ctx, menzen } = c
  const y: YakuItem[] = []
  if (ctx.riichi === 2) y.push({ name: '雙立直', han: 2 })
  else if (ctx.riichi === 1) y.push({ name: '立直', han: 1 })
  if (ctx.riichi > 0 && ctx.ippatsu) y.push({ name: '一發', han: 1 })
  if (menzen && ctx.tsumo) y.push({ name: '門前清自摸和', han: 1 })
  if (ctx.rinshan) y.push({ name: '嶺上開花', han: 1 })
  if (ctx.chankan) y.push({ name: '搶槓', han: 1 })
  if (ctx.haitei) y.push({ name: '海底摸月', han: 1 })
  if (ctx.houtei) y.push({ name: '河底撈魚', han: 1 })
  return y
}

/** 只看用了哪些牌的役（斷么九、混一色、清一色、混老頭）。 */
function colorYaku(c: Common, hasChi: boolean): YakuItem[] {
  const { allKinds, menzen, rules } = c
  const y: YakuItem[] = []
  if (allKinds.every((k) => !isYaochu(k)) && (menzen || rules.kuitan)) y.push({ name: '斷么九', han: 1 })
  const suits = new Set(allKinds.map(suitOfKind))
  const honors = suits.has(3)
  suits.delete(3)
  if (suits.size === 1 && honors) y.push({ name: '混一色', han: menzen ? 3 : 2 })
  if (suits.size === 1 && !honors) y.push({ name: '清一色', han: menzen ? 6 : 5 })
  if (!hasChi && allKinds.every(isYaochu) && honors && suits.size > 0) y.push({ name: '混老頭', han: 2 })
  return y
}

function shapeYaku(c: Common, s: Shape): YakuItem[] {
  const { ctx, menzen } = c
  const y: YakuItem[] = []
  const chis = s.groups.filter((g) => g.type === 'chi')
  const pons = s.groups.filter((g) => g.type !== 'chi')
  const seatW = 27 + ctx.seatWind
  const roundW = 27 + ctx.roundWind
  const isValuePair = s.pair >= 31 || s.pair === seatW || s.pair === roundW

  if (menzen && chis.length === 4 && !isValuePair && s.wait === 'ryanmen') y.push({ name: '平和', han: 1 })

  // 一盃口、二盃口：門前，一樣的順子
  if (menzen) {
    const byTile = new Map<Tile, number>()
    for (const g of chis) byTile.set(g.tile, (byTile.get(g.tile) ?? 0) + 1)
    const peiko = [...byTile.values()].reduce((a, n) => a + Math.floor(n / 2), 0)
    if (peiko >= 2) y.push({ name: '二盃口', han: 3 })
    else if (peiko === 1) y.push({ name: '一盃口', han: 1 })
  }

  // 役牌
  for (const g of pons) {
    if (g.tile >= 31) y.push({ name: `役牌：${DRAGON_NAMES[g.tile]}`, han: 1 })
    if (g.tile === seatW) y.push({ name: `自風：${WIND_NAMES[ctx.seatWind]}`, han: 1 })
    if (g.tile === roundW) y.push({ name: `場風：${WIND_NAMES[ctx.roundWind]}`, han: 1 })
  }

  // 三色同順、一氣通貫
  const chiSet = new Set(chis.map((g) => g.tile))
  for (let r = 0; r < 7; r++) {
    if (chiSet.has(r) && chiSet.has(r + 9) && chiSet.has(r + 18)) {
      y.push({ name: '三色同順', han: menzen ? 2 : 1 })
      break
    }
  }
  for (let suit = 0; suit < 3; suit++) {
    const b = suit * 9
    if (chiSet.has(b) && chiSet.has(b + 3) && chiSet.has(b + 6)) {
      y.push({ name: '一氣通貫', han: menzen ? 2 : 1 })
      break
    }
  }

  // 混全帶么九、純全帶么九：每一組和雀頭都有么九牌，至少一組順子
  if (chis.length > 0 && s.groups.every(hasYaochu) && isYaochu(s.pair)) {
    const honors = s.pair >= 27 || s.groups.some((g) => g.tile >= 27)
    y.push(honors ? { name: '混全帶么九', han: menzen ? 2 : 1 } : { name: '純全帶么九', han: menzen ? 3 : 2 })
  }

  // 刻子類
  if (pons.length === 4) y.push({ name: '對對和', han: 2 })
  const anko = pons.filter((g) => g.concealed).length
  if (anko === 3) y.push({ name: '三暗刻', han: 2 })
  const ponTiles = new Set(pons.map((g) => g.tile))
  for (let r = 0; r < 9; r++) {
    if (ponTiles.has(r) && ponTiles.has(r + 9) && ponTiles.has(r + 18)) y.push({ name: '三色同刻', han: 2 })
  }
  if (s.groups.filter((g) => g.type === 'kan').length === 3) y.push({ name: '三槓子', han: 2 })
  const dragonPons = pons.filter((g) => g.tile >= 31).length
  if (dragonPons === 2 && s.pair >= 31) y.push({ name: '小三元', han: 2 })

  y.push(...colorYaku(c, chis.length > 0))
  return y
}

/** 一般型的役滿。 */
function shapeYakuman(c: Common, s: Shape): YakuItem[] {
  const { ctx, rules, menzen, allKinds } = c
  const dbl = rules.doubleYakuman ? 2 : 1
  const y: YakuItem[] = []
  const pons = s.groups.filter((g) => g.type !== 'chi')
  const anko = pons.filter((g) => g.concealed).length
  if (anko === 4) y.push(s.wait === 'tanki' ? { name: '四暗刻單騎', han: 0, yakuman: dbl } : { name: '四暗刻', han: 0, yakuman: 1 })
  if (pons.filter((g) => g.tile >= 31).length === 3) y.push({ name: '大三元', han: 0, yakuman: 1 })
  const windPons = pons.filter((g) => g.tile >= 27 && g.tile <= 30).length
  if (windPons === 4) y.push({ name: '大四喜', han: 0, yakuman: dbl })
  else if (windPons === 3 && s.pair >= 27 && s.pair <= 30) y.push({ name: '小四喜', han: 0, yakuman: 1 })
  if (s.groups.filter((g) => g.type === 'kan').length === 4) y.push({ name: '四槓子', han: 0, yakuman: 1 })
  if (allKinds.every((k) => k >= 27)) y.push({ name: '字一色', han: 0, yakuman: 1 })
  if (allKinds.every((k) => k < 27 && (k % 9 === 0 || k % 9 === 8))) y.push({ name: '清老頭', han: 0, yakuman: 1 })
  if (allKinds.every((k) => [19, 20, 21, 23, 25, 32].includes(k))) y.push({ name: '綠一色', han: 0, yakuman: 1 })
  if (menzen && ctx.melds.length === 0) {
    const nine = churen(kindCounts(ctx.hand), kindOf(ctx.winTile))
    if (nine === 'pure') y.push({ name: '純正九蓮寶燈', han: 0, yakuman: dbl })
    else if (nine === 'normal') y.push({ name: '九蓮寶燈', han: 0, yakuman: 1 })
  }
  return y
}

/** 九蓮寶燈：同一花色 1112345678999 加一張。和了前就是 1112345678999（九面聽）是純正。 */
function churen(counts: number[], w: Tile): 'pure' | 'normal' | null {
  for (let suit = 0; suit < 3; suit++) {
    const b = suit * 9
    if (counts.reduce((a, n, k) => a + (k >= b && k < b + 9 ? n : 0), 0) !== 14) continue
    const need = [3, 1, 1, 1, 1, 1, 1, 1, 3]
    if (!need.every((n, i) => counts[b + i] >= n)) return null
    const before = [...counts]
    before[w]--
    return need.every((n, i) => before[b + i] === n) ? 'pure' : 'normal'
  }
  return null
}

/** 和局面有關的役滿（天和、地和）。 */
function situationYakuman(ctx: AgariContext): YakuItem[] {
  const y: YakuItem[] = []
  if (ctx.tenhou) y.push({ name: '天和', han: 0, yakuman: 1 })
  if (ctx.chiihou) y.push({ name: '地和', han: 0, yakuman: 1 })
  return y
}

// ─────────────────────────── 符 ───────────────────────────

function shapeFu(c: Common, s: Shape, pinfu: boolean): FuItem[] {
  const { ctx, menzen, rules } = c
  if (pinfu) return ctx.tsumo ? [{ name: '平和自摸', fu: 20 }] : [{ name: '底符', fu: 20 }, { name: '門前榮和', fu: 10 }]
  const items: FuItem[] = [{ name: '底符', fu: 20 }]
  if (menzen && !ctx.tsumo) items.push({ name: '門前榮和', fu: 10 })
  if (ctx.tsumo) items.push({ name: '自摸', fu: 2 })
  for (const g of s.groups) {
    if (g.type === 'chi') continue
    let fu = 2
    if (isYaochu(g.tile)) fu *= 2
    if (g.concealed) fu *= 2
    if (g.type === 'kan') fu *= 4
    const what = `${g.type === 'kan' ? (g.concealed ? '暗槓' : '明槓') : g.concealed ? '暗刻' : '明刻'}（${isYaochu(g.tile) ? '么九' : '中張'}）`
    items.push({ name: what, fu })
  }
  const seatW = 27 + ctx.seatWind
  const roundW = 27 + ctx.roundWind
  let pairFu = 0
  if (s.pair >= 31) pairFu += 2
  if (s.pair === seatW) pairFu += 2
  if (s.pair === roundW) pairFu += 2
  if (s.pair === seatW && s.pair === roundW && !rules.doubleWindPair4) pairFu = 2
  if (pairFu > 0) items.push({ name: '役牌雀頭', fu: pairFu })
  const waitFu = WAIT_FU[s.wait]
  if (waitFu > 0) items.push({ name: s.wait === 'tanki' ? '單騎聽' : s.wait === 'kanchan' ? '嵌張聽' : '邊張聽', fu: waitFu })
  return items
}

const roundUp10 = (n: number) => Math.ceil(n / 10) * 10

// ─────────────────────────── 點數 ───────────────────────────

const YAKUMAN_LIMITS: LimitName[] = ['役滿', '雙倍役滿', '三倍役滿', '四倍役滿', '五倍役滿', '六倍役滿']

/** 基本點與滿貫以上的名稱。 */
export function basePoints(han: number, fu: number, yakuman: number, rules: RiichiRules = DEFAULT_RIICHI_RULES): { base: number; limit: LimitName | null } {
  if (yakuman > 0) return { base: 8000 * yakuman, limit: YAKUMAN_LIMITS[Math.min(yakuman, 6) - 1] }
  if (han >= 13) return rules.kazoeYakuman ? { base: 8000, limit: '累計役滿' } : { base: 6000, limit: '三倍滿' }
  if (han >= 11) return { base: 6000, limit: '三倍滿' }
  if (han >= 8) return { base: 4000, limit: '倍滿' }
  if (han >= 6) return { base: 3000, limit: '跳滿' }
  if (han >= 5) return { base: 2000, limit: '滿貫' }
  const b = fu * 2 ** (han + 2)
  if (b >= 2000 || (rules.kiriage && b >= 1920)) return { base: 2000, limit: '滿貫' }
  return { base: b, limit: null }
}

function countDora(ctx: AgariContext): { dora: number; ura: number; aka: number; kita: number } {
  const kita = ctx.kita ?? []
  const all = [...ctx.hand, ...ctx.melds.flatMap((m) => m.tiles), ...kita]
  const kinds = all.map(kindOf)
  const count = (indicators: Tile[]) => indicators.reduce((a, ind) => a + kinds.filter((k) => k === doraFromIndicator(ind, ctx.players)).length, 0)
  return {
    dora: count(ctx.doraIndicators),
    ura: ctx.riichi > 0 ? count(ctx.uraIndicators ?? []) : 0,
    aka: all.filter(isRed).length,
    kita: kita.length,
  }
}

/** 一種看法的結果。 */
function finishResult(ctx: AgariContext, rules: RiichiRules, yaku: YakuItem[], fuItems: FuItem[], fixedFu?: number): AgariResult | null {
  const yakumanItems = yaku.filter((y) => (y.yakuman ?? 0) > 0)
  if (yakumanItems.length > 0) {
    const yakuman = yakumanItems.reduce((a, y) => a + y.yakuman!, 0)
    const { base, limit } = basePoints(0, 0, yakuman, rules)
    return { yaku: yakumanItems, dora: 0, ura: 0, aka: 0, kita: 0, han: 0, fu: 0, fuItems: [], yakuman, base, limit }
  }
  if (yaku.length === 0) return null
  const d = countDora(ctx)
  const han = yaku.reduce((a, y) => a + y.han, 0) + d.dora + d.ura + d.aka + d.kita
  let fu = fixedFu ?? roundUp10(fuItems.reduce((a, f) => a + f.fu, 0))
  // 副露的平和型（沒有任何符）至少算 30 符
  if (fixedFu === undefined && fu === 20 && !ctx.tsumo) fu = 30
  if (fixedFu === undefined && fu === 20 && ctx.melds.some(isOpenMeld)) fu = 30
  const { base, limit } = basePoints(han, fu, 0, rules)
  return { yaku, ...d, han, fu, fuItems, yakuman: 0, base, limit }
}

const better = (a: AgariResult | null, b: AgariResult | null) => {
  if (!a) return b
  if (!b) return a
  return b.base > a.base || (b.base === a.base && b.han > a.han) ? b : a
}

/** 計分。沒有役（或不是和牌的形狀）時回傳 null。 */
export function scoreAgari(ctx: AgariContext, rules: RiichiRules = DEFAULT_RIICHI_RULES): AgariResult | null {
  const menzen = !ctx.melds.some(isOpenMeld)
  const allKinds = [...ctx.hand, ...ctx.melds.flatMap((m) => m.tiles)].map(kindOf)
  const c: Common = { ctx, rules, menzen, allKinds }
  const counts = kindCounts(ctx.hand)
  const situ = situationYaku(c)
  const situMan = situationYakuman(ctx)
  let best: AgariResult | null = null

  // 國士無雙
  if (ctx.melds.length === 0 && isKokushi(counts)) {
    const before = [...counts]
    before[kindOf(ctx.winTile)]--
    const thirteen = YAOCHU.every((t) => before[t] === 1)
    const item: YakuItem = thirteen ? { name: '國士無雙十三面', han: 0, yakuman: rules.doubleYakuman ? 2 : 1 } : { name: '國士無雙', han: 0, yakuman: 1 }
    best = better(best, finishResult(ctx, rules, [...situMan, item], []))
  }

  // 七對子（25 符）
  if (ctx.melds.length === 0 && isChiitoitsu(counts)) {
    const yaku = [...situ, { name: '七對子', han: 2 }, ...colorYaku(c, false)]
    const man = [...situMan, ...(allKinds.every((k) => k >= 27) ? [{ name: '字一色', han: 0, yakuman: 1 }] : [])]
    best = better(best, finishResult(ctx, rules, man.length > 0 ? man : yaku, [{ name: '七對子', fu: 25 }], 25))
  }

  // 一般型
  for (const s of standardShapes(ctx)) {
    const man = [...situMan, ...shapeYakuman(c, s)]
    if (man.length > 0) {
      best = better(best, finishResult(ctx, rules, man, []))
      continue
    }
    const sy = shapeYaku(c, s)
    const pinfu = sy.some((y) => y.name === '平和')
    best = better(best, finishResult(ctx, rules, [...situ, ...sy], shapeFu(c, s, pinfu)))
  }
  return best
}

// ─────────────────────────── 付款 ───────────────────────────

const ceil100 = (n: number) => Math.ceil(n / 100) * 100

export interface AgariPaymentInput {
  base: number
  winner: number
  /** 放銃者；自摸時為 null。 */
  loser: number | null
  dealer: number
  /** 本場數（四麻每本場：榮和 300 點、自摸每家 100 點）。 */
  honba: number
  /** 桌上的立直棒（供託），每根 1000 點，給和了的人。 */
  kyoutaku: number
  /** 人數，預設 4。 */
  players?: number
  /** 三麻自摸損：缺席那家的份不付。預設 false（由另外兩家平分）。 */
  tsumoLoss?: boolean
  /** 每一本場的總額，預設 300。 */
  honbaPoints?: number
  /** 包牌：這幾個役滿的份（基本點）由 seat 負責。 */
  pao?: readonly PaoShare[]
}

export interface PaoShare {
  /** 要負責的人（打出那張讓役滿確定的人）。 */
  seat: number
  /** 這個役滿的基本點（8000 × 役滿倍數）。 */
  base: number
}

/**
 * 自摸時每一家要付的倍數（乘上基本點再進位到百）。
 * 三麻沒有北家：不算自摸損時，四麻裡北家那份（莊家和了 2 倍、閒家和了 1 倍）由兩家平分。
 */
function tsumoMultiplier(payerIsDealer: boolean, dealerWin: boolean, players: number, tsumoLoss: boolean): number {
  const own = dealerWin || payerIsDealer ? 2 : 1
  if (players === 4 || tsumoLoss) return own
  return own + (dealerWin ? 2 : 1) / 2
}

/** 這次和了每個座位的點數變化（加總 = 供託 × 1000，因為供託是之前就從大家手上拿走的）。 */
/**
 * 一家和了時每個人的點數變化（含本場、立直棒）。
 *
 * 包牌（pao）：包牌役滿的份用榮和的點數算——自摸時由負責的人一個人付；
 * 別人放銃時，負責的人和放銃者各付一半（放銃的就是負責的人時他全付）。
 * 其他的役滿照平常付。有包牌時本場：自摸由負責的人付、榮和由放銃者付。
 */
export function agariPayments(p: AgariPaymentInput): number[] {
  const n = p.players ?? 4
  const honbaTotal = p.honbaPoints ?? 300
  const deltas = new Array(n).fill(0)
  const dealerWin = p.winner === p.dealer
  const pay = (from: number, amount: number) => {
    deltas[from] -= amount
    deltas[p.winner] += amount
  }
  const pao = (p.pao ?? []).filter((x) => x.seat !== p.winner && x.base > 0)
  const rest = p.base - pao.reduce((a, x) => a + x.base, 0)
  if (p.loser !== null) {
    if (rest > 0) pay(p.loser, ceil100(rest * (dealerWin ? 6 : 4)))
    for (const x of pao) {
      const amount = ceil100(x.base * (dealerWin ? 6 : 4))
      if (x.seat === p.loser) pay(p.loser, amount)
      else {
        pay(x.seat, amount / 2)
        pay(p.loser, amount / 2)
      }
    }
    pay(p.loser, p.honba * honbaTotal)
  } else {
    if (rest > 0) {
      for (let s = 0; s < n; s++) if (s !== p.winner) pay(s, ceil100(rest * tsumoMultiplier(s === p.dealer, dealerWin, n, !!p.tsumoLoss)))
    }
    for (const x of pao) pay(x.seat, ceil100(x.base * (dealerWin ? 6 : 4)))
    if (pao.length > 0) pay(pao[0].seat, p.honba * honbaTotal)
    else for (let s = 0; s < n; s++) if (s !== p.winner) pay(s, (p.honba * honbaTotal) / (n - 1))
  }
  deltas[p.winner] += p.kyoutaku * 1000
  return deltas
}

/** 畫面用：「3900」「1000／2000」「2000 all」這種說法（不含本場）。 */
export function pointsText(base: number, dealerWin: boolean, tsumo: boolean, players = 4, tsumoLoss = false): string {
  if (!tsumo) return `${ceil100(base * (dealerWin ? 6 : 4))}`
  if (dealerWin) return `${ceil100(base * tsumoMultiplier(false, true, players, tsumoLoss))} all`
  return `${ceil100(base * tsumoMultiplier(false, false, players, tsumoLoss))}／${ceil100(base * tsumoMultiplier(true, false, players, tsumoLoss))}`
}
