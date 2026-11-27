/**
 * 台數計算與付款，規則見 docs/RULES.md 第 7、8 節。
 */
import { decompose, isLiguLigu, isStandardWin, setsNeeded, waits, type Decomposition } from './hand'
import { resolveTai, type TaiKey, type TaiTable } from './rules'
import {
  DRAGONS,
  FLOWER_SETS,
  WINDS,
  WIND_NAMES,
  isDragon,
  isHonor,
  isWind,
  seatFlowers,
  suitOf,
  tileName,
  toCounts,
  windTile,
  type Tile,
} from './tiles'

export type MeldType = 'chow' | 'pung' | 'minkan' | 'kakan' | 'ankan'

export interface Meld {
  type: MeldType
  /** 順子／刻子 3 張，槓 4 張。 */
  tiles: Tile[]
  /** 吃碰明槓的牌來自哪個座位。 */
  fromSeat?: number
  /** 這組是在他打了幾張牌的時候吃碰槓的（讀牌用：之前打的牌，之後可能又需要）。 */
  riverIndex?: number
}

export const isExposedMeld = (m: Meld) => m.type !== 'ankan'
export const isKong = (m: Meld) => m.type === 'minkan' || m.type === 'kakan' || m.type === 'ankan'

export interface RuleConfig {
  base: number
  perTai: number
  /**
   * 各台型的台數（只需列出和預設不同的，見 rules.ts）；0 = 不算這個台型。
   * 嚦咕嚦咕設 0 時也不承認這個牌型。
   */
  tai?: Partial<TaiTable>
  /** 舊版設定（已改用 tai.liguligu），讀舊牌譜時仍然認得。 */
  allowLiguLigu?: boolean
  /** 舊版設定（已改用 tai.straight），讀舊牌譜時仍然認得。 */
  straightTai?: number
}

export const DEFAULT_RULES: RuleConfig = {
  base: 100,
  perTai: 20,
}

const tableCache = new WeakMap<RuleConfig, TaiTable>()

/** 這套規則實際的台數表（預設值 ＋ 自訂）。 */
export function taiTable(rules: RuleConfig = DEFAULT_RULES): TaiTable {
  const hit = tableCache.get(rules)
  if (hit) return hit
  const legacy: Partial<TaiTable> = {}
  if (rules.allowLiguLigu === false) legacy.liguligu = 0
  if (rules.straightTai !== undefined) legacy.straight = rules.straightTai
  const t = resolveTai({ ...legacy, ...rules.tai })
  tableCache.set(rules, t)
  return t
}

/** 這套規則承不承認嚦咕嚦咕。 */
export const allowsLiguLigu = (rules: RuleConfig = DEFAULT_RULES) => taiTable(rules).liguligu > 0

/** 胡牌判定用的選項（嚦咕嚦咕開關）。 */
export const winOptionsOf = (rules: RuleConfig = DEFAULT_RULES) => ({ allowLiguLigu: allowsLiguLigu(rules) })

/** 和莊家有關的那一份要加的台數（莊家 ＋ 連莊）。 */
export const dealerTaiOf = (dealerStreak: number, rules: RuleConfig = DEFAULT_RULES) => {
  const t = taiTable(rules)
  return t.dealer + t.streak * dealerStreak
}

export interface WinContext {
  /** 胡牌時的暗手，含胡的那一張（3n+2 張）。 */
  concealed: Tile[]
  melds: Meld[]
  winningTile: Tile
  selfDrawn: boolean
  flowers: Tile[]
  /** 門風 0–3（莊家固定為東=0）。 */
  seatWind: number
  /** 圈風 0–3。 */
  roundWind: number
  lastTile?: boolean
  afterKong?: boolean
  robbingKong?: boolean
  heavenly?: boolean
  earthly?: boolean
  humanly?: boolean
  special?: 'eightFlowers' | 'sevenRobOne'
}

export interface TaiItem {
  name: string
  tai: number
}

export interface ScoreResult {
  valid: boolean
  pattern: 'standard' | 'liguligu' | 'eightFlowers' | 'sevenRobOne' | 'none'
  tai: number
  items: TaiItem[]
}

const total = (items: TaiItem[]) => items.reduce((a, b) => a + b.tai, 0)

/** 依台數表加一個台型；台數 0（不算）就不加。 */
const adder = (items: TaiItem[], t: TaiTable) => (key: TaiKey, name: string) => {
  if (t[key] > 0) items.push({ name, tai: t[key] })
}

function flowerItems(flowers: Tile[], seatWind: number, t: TaiTable): TaiItem[] {
  const items: TaiItem[] = []
  const add = adder(items, t)
  const own = seatFlowers(seatWind)
  for (const { tiles: set, label } of FLOWER_SETS) {
    if (t.flowerKong > 0 && set.every((f) => flowers.includes(f))) {
      add('flowerKong', `花槓（${label}）`)
    } else {
      for (const f of own) if (set.includes(f) && flowers.includes(f)) add('ownFlower', `正花（${tileName(f)}）`)
    }
  }
  return items
}

/** 與拆法無關的台數。 */
function situationItems(ctx: WinContext, waitCount: number, t: TaiTable): TaiItem[] {
  const items: TaiItem[] = []
  const add = adder(items, t)
  const exposed = ctx.melds.some(isExposedMeld)
  const allExposed = ctx.melds.length === 5 && ctx.melds.every(isExposedMeld)

  if (!exposed && ctx.selfDrawn && t.menqingTsumo > 0) add('menqingTsumo', '門清自摸')
  else {
    if (!exposed) add('menqing', '門清')
    if (ctx.selfDrawn) add('selfDrawn', '自摸')
  }

  if (allExposed && !ctx.selfDrawn && t.allBegged > 0) add('allBegged', '全求人')
  else if (waitCount === 1) add('singleWait', '獨聽')

  if (ctx.afterKong && ctx.selfDrawn) add('kongBloom', '槓上開花')
  if (ctx.lastTile && ctx.selfDrawn) add('lastDraw', '海底撈月')
  if (ctx.lastTile && !ctx.selfDrawn) add('lastDiscard', '河底撈魚')
  if (ctx.robbingKong) add('robKong', '搶槓')
  if (ctx.heavenly) add('heavenly', '天胡')
  if (ctx.earthly) add('earthly', '地胡')
  if (ctx.humanly) add('humanly', '人胡')
  return items
}

function suitItems(allTiles: Tile[], t: TaiTable): TaiItem[] {
  const items: TaiItem[] = []
  const add = adder(items, t)
  const suits = new Set(allTiles.filter((x) => !isHonor(x)).map(suitOf))
  const hasHonor = allTiles.some(isHonor)
  if (suits.size === 0) add('allHonors', '字一色')
  else if (suits.size === 1 && !hasHonor) add('fullFlush', '清一色')
  else if (suits.size === 1 && hasHonor) add('halfFlush', '混一色')
  return items
}

interface FullSet {
  kind: 'chow' | 'pung'
  tile: Tile
  concealed: boolean
}

function decompositionItems(ctx: WinContext, d: Decomposition, waitCount: number, t: TaiTable): TaiItem[] {
  const items: TaiItem[] = []
  const add = adder(items, t)
  const sets: FullSet[] = [
    ...d.sets.map((s) => ({ ...s, concealed: true })),
    ...ctx.melds.map((m) => ({
      kind: m.type === 'chow' ? ('chow' as const) : ('pung' as const),
      tile: Math.min(...m.tiles),
      concealed: m.type === 'ankan',
    })),
  ]

  // 胡別人的牌：若胡的那張只能放在刻子裡，那組刻子不算暗刻
  let concealedPungs = sets.filter((s) => s.kind === 'pung' && s.concealed).length
  if (!ctx.selfDrawn) {
    const w = ctx.winningTile
    const inPairOrChow =
      d.pair === w || d.sets.some((s) => s.kind === 'chow' && w >= s.tile && w <= s.tile + 2)
    if (!inPairOrChow && d.sets.some((s) => s.kind === 'pung' && s.tile === w)) concealedPungs--
  }
  // 大的台型設成 0 時，改算小的那個
  if (concealedPungs >= 5 && t.fiveConcealed > 0) add('fiveConcealed', '五暗刻')
  else if (concealedPungs >= 4 && t.fourConcealed > 0) add('fourConcealed', '四暗刻')
  else if (concealedPungs >= 3) add('threeConcealed', '三暗刻')

  const pungTiles = sets.filter((s) => s.kind === 'pung').map((s) => s.tile)
  if (pungTiles.length === 5) add('allPungs', '碰碰胡')

  const chows = sets.filter((s) => s.kind === 'chow').map((s) => s.tile)
  if ([0, 9, 18].some((b) => [b, b + 3, b + 6].every((x) => chows.includes(x)))) add('straight', '一條龍')

  if (
    sets.every((s) => s.kind === 'chow') &&
    !isHonor(d.pair) &&
    ctx.flowers.length === 0 &&
    !ctx.selfDrawn &&
    waitCount >= 2
  ) {
    add('pinghu', '平胡')
  }

  // 三元牌
  const dragonPungs = DRAGONS.filter((x) => pungTiles.includes(x))
  if (dragonPungs.length === 3 && t.bigDragons > 0) add('bigDragons', '大三元')
  else if (dragonPungs.length >= 2 && isDragon(d.pair) && t.smallDragons > 0) add('smallDragons', '小三元')
  else for (const x of dragonPungs) add('dragonPung', `三元刻（${tileName(x)}）`)

  // 風牌
  const windPungs = WINDS.filter((x) => pungTiles.includes(x))
  if (windPungs.length === 4 && t.bigWinds > 0) add('bigWinds', '大四喜')
  else if (windPungs.length >= 3 && isWind(d.pair) && t.smallWinds > 0) add('smallWinds', '小四喜')
  else {
    if (windPungs.includes(windTile(ctx.seatWind) as (typeof WINDS)[number])) add('seatWind', `門風刻（${WIND_NAMES[ctx.seatWind]}）`)
    if (windPungs.includes(windTile(ctx.roundWind) as (typeof WINDS)[number])) add('roundWind', `圈風刻（${WIND_NAMES[ctx.roundWind]}）`)
  }
  return items
}

/** 計算一手胡牌的牌型台數（不含莊家、連莊，那兩項在付款時依付款人加上）。 */
export function scoreHand(ctx: WinContext, rules: RuleConfig = DEFAULT_RULES): ScoreResult {
  const t = taiTable(rules)
  if (ctx.special === 'eightFlowers') {
    const items = [{ name: '八仙過海', tai: t.eightFlowers }]
    return { valid: true, pattern: 'eightFlowers', tai: t.eightFlowers, items }
  }
  if (ctx.special === 'sevenRobOne') {
    const items = [{ name: '七搶一', tai: t.sevenRobOne }]
    return { valid: true, pattern: 'sevenRobOne', tai: t.sevenRobOne, items }
  }

  const invalid: ScoreResult = { valid: false, pattern: 'none', tai: 0, items: [] }
  const counts = toCounts(ctx.concealed)
  if (ctx.concealed.length !== setsNeeded(ctx.melds.length) * 3 + 2) return invalid

  const before = [...counts]
  before[ctx.winningTile]--
  if (before[ctx.winningTile] < 0) return invalid
  const waitCount = waits(before, ctx.melds.length, winOptionsOf(rules)).length

  const allTiles = [...ctx.concealed, ...ctx.melds.flatMap((m) => m.tiles)]
  const common = [...situationItems(ctx, waitCount, t), ...suitItems(allTiles, t), ...flowerItems(ctx.flowers, ctx.seatWind, t)]

  let best: ScoreResult = invalid
  if (isStandardWin(counts)) {
    for (const d of decompose(counts)) {
      const items = [...common, ...decompositionItems(ctx, d, waitCount, t)]
      const tai = total(items)
      if (!best.valid || tai > best.tai) best = { valid: true, pattern: 'standard', tai, items }
    }
  }

  if (allowsLiguLigu(rules) && ctx.melds.length === 0 && isLiguLigu(counts)) {
    // 嚦咕嚦咕取代門清／門清自摸；自摸另加
    const items = [
      { name: '嚦咕嚦咕', tai: t.liguligu },
      ...(ctx.selfDrawn && t.selfDrawn > 0 ? [{ name: '自摸', tai: t.selfDrawn }] : []),
      ...common.filter((i) => !['門清', '門清自摸', '自摸', '平胡'].includes(i.name)),
    ]
    const tai = total(items)
    if (!best.valid || tai > best.tai) best = { valid: true, pattern: 'liguligu', tai, items }
  }
  return best
}

// ─────────────────────────── 付款 ───────────────────────────

export interface PaymentInput {
  winner: number
  /** 放槍者座位；自摸為 null。 */
  discarder: number | null
  dealer: number
  /** 連莊次數（第一次當莊為 0）。 */
  dealerStreak: number
  /** scoreHand 算出的牌型台數。 */
  handTai: number
}

export interface Payment {
  payer: number
  tai: number
  amount: number
  dealerTai: number
}

export interface PaymentResult {
  /** 依座位的輸贏金額，總和為 0。 */
  deltas: number[]
  payments: Payment[]
}

export function computePayments(input: PaymentInput, rules: RuleConfig = DEFAULT_RULES): PaymentResult {
  const payers =
    input.discarder === null ? [0, 1, 2, 3].filter((s) => s !== input.winner) : [input.discarder]
  const deltas = [0, 0, 0, 0]
  const payments: Payment[] = payers.map((payer) => {
    const dealerTai = payer === input.dealer || input.winner === input.dealer ? dealerTaiOf(input.dealerStreak, rules) : 0
    const tai = input.handTai + dealerTai
    const amount = rules.base + tai * rules.perTai
    deltas[payer] -= amount
    deltas[input.winner] += amount
    return { payer, tai, amount, dealerTai }
  })
  return { deltas, payments }
}
