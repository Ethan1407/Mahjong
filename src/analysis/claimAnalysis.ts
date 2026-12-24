/**
 * 吃碰建議：別人打出一張你可以吃、碰、槓的牌時，比較「喊」和「不喊」：
 *   1. 進攻效率：喊了之後（打掉最好的那張）幾向聽、有效進張幾張；不喊的話現在幾向聽
 *   2. 台數：碰出來有沒有台（三元牌、門風、圈風）；會不會失去門清
 *   3. 安全：喊了之後一定要多打一張牌，那張的放槍風險；有人可能聽牌時要不要先防守
 *   4. 胡牌機率（蒙地卡羅模擬，可省略）：每種選擇接下來胡牌的機率和平均台數
 * 綜合建議用困難機器人的判斷（和打牌分析一致）。
 *
 * 全部只用你的視角（PlayerView）看得到的資訊。
 */
import { analyzeDiscards, createRng, effectiveTiles, shanten, taiTable, tileName, toCounts, type Meld, type RuleConfig, type Tile } from '../engine'
import { visibleCounts, type Action, type PlayerView } from '../game'
import { decideClaim, makeCtx, tileDanger, type OpponentRead, type TileDanger } from '../ai'
import { renameSeats } from './discardAnalysis'
import { honorPungNotes, type TaiNote } from './taiHints'
import { simulateStarts, type SimOdds, type SimStart, type WinOddsOptions } from './winOdds'

export type ClaimKind = 'chow' | 'pung' | 'minkan' | 'pass'

export interface ClaimOption {
  action: Action
  kind: ClaimKind
  /** 吃的時候：組成的順子（含吃進來的那張），其他是空陣列。 */
  chowTiles: Tile[]
  /** 喊了之後（打掉最好的那張）幾向聽；不喊時是現在的向聽數。 */
  shanten: number
  /** 有效進張剩幾張（扣掉看得到的牌）。 */
  effectiveCount: number
  /** 吃碰之後建議打哪張（槓、不喊時為 null）。 */
  discard: Tile | null
  /** 那張牌的放槍風險（槓、不喊時為 null）。 */
  discardDanger: TileDanger | null
  /** 比不喊少幾向聽（正數 = 變快，負數 = 變慢）。 */
  progress: number
  /** 碰（槓）出來確定有的台。 */
  gainedTai: TaiNote[]
  /** 喊了會失去門清（原本沒有吃碰明槓）。 */
  losesMenqing: boolean
}

export interface ClaimAnalysis {
  /** 別人打出的那張牌。 */
  tile: Tile
  from: number
  /** 所有選擇：吃（可能好幾種）、碰、槓，最後一個是不喊。 */
  options: ClaimOption[]
  /** options 裡「不喊」那一個。 */
  pass: ClaimOption
  /** 綜合建議（options 的索引）與理由。 */
  recommended: number
  reason: string
  /** 門清是幾台（0 = 這套規則不算門清）。 */
  menqingTai: number
  /** 有人很可能聽牌，而自己還差很遠：這時通常先防守。 */
  threat: OpponentRead | null
}

/** 和困難機器人一樣：有人聽牌機率超過這個值、自己 2 向聽以上時，不喊、先防守。 */
export const THREAT_TENPAI = 0.6

const remainingOf = (tiles: Tile[], visible: readonly number[]) => tiles.reduce((a, t) => a + Math.max(0, 4 - visible[t]), 0)

/** 兩個宣告是不是同一個（吃要比較用哪兩張）。 */
export function sameClaim(a: Action, b: Action): boolean {
  if (a.type !== b.type) return false
  if (a.type === 'chow' && b.type === 'chow') return a.tiles[0] === b.tiles[0] && a.tiles[1] === b.tiles[1]
  return true
}

/** 「吃 345 萬」「碰 紅中」「槓 紅中」「不喊」 */
export function claimLabel(o: ClaimOption, tile: Tile): string {
  if (o.kind === 'chow') return `吃${o.chowTiles.map(tileName).join('')}`
  if (o.kind === 'pung') return `碰${tileName(tile)}`
  if (o.kind === 'minkan') return `槓${tileName(tile)}`
  return '不喊'
}

/** 有沒有可以吃、碰、槓的牌（胡不算：能胡就該胡）。 */
export const hasClaimChoice = (view: PlayerView) =>
  view.pending?.kind === 'discard' && view.legal.some((a) => a.type === 'chow' || a.type === 'pung' || a.type === 'minkan')

/** 喊了之後的暗手與副露（吃碰槓之後、打牌之前）。 */
function afterClaim(view: PlayerView, action: Action, tile: Tile): { counts: number[]; meld: Meld } | null {
  const counts = toCounts(view.hand)
  const from = view.pending!.from
  if (action.type === 'pung') {
    counts[tile] -= 2
    return {
      counts,
      meld: { type: 'pung', tiles: [tile, tile, tile], fromSeat: from },
    }
  }
  if (action.type === 'minkan') {
    counts[tile] -= 3
    return {
      counts,
      meld: { type: 'minkan', tiles: [tile, tile, tile, tile], fromSeat: from },
    }
  }
  if (action.type === 'chow') {
    action.tiles.forEach((t) => counts[t]--)
    return {
      counts,
      meld: {
        type: 'chow',
        tiles: [...action.tiles, tile].sort((a, b) => a - b),
        fromSeat: from,
      },
    }
  }
  return null
}

/**
 * 分析這次要不要吃碰槓。不能吃碰槓、或是可以胡（能胡就該胡）時回傳 null。
 * seatName 用來把機器人理由裡的「東家」換成「下家、對家、上家」。
 */
export function analyzeClaim(view: PlayerView, rules: RuleConfig, seatName: (seat: number) => string): ClaimAnalysis | null {
  if (!hasClaimChoice(view) || view.legal.some((a) => a.type === 'ron')) return null
  const pending = view.pending!
  const tile = pending.tile
  const me = view.seats[view.seat]
  const meldCount = me.melds.length
  const counts = toCounts(view.hand)
  const visible = visibleCounts(view)
  const ctx = makeCtx(view)
  const exposed = me.melds.some((m) => m.type !== 'ankan')
  const before = shanten(counts, meldCount)
  const seatWind = me.seatWind

  const options: ClaimOption[] = []
  for (const action of view.legal) {
    const after = afterClaim(view, action, tile)
    if (!after) continue
    const kind = action.type as ClaimKind
    const melds = meldCount + 1
    let s: number
    let eff: number
    let discard: Tile | null = null
    let discardDanger: TileDanger | null = null
    if (kind === 'minkan') {
      s = shanten(after.counts, melds)
      eff = remainingOf(effectiveTiles(after.counts, melds), visible)
    } else {
      const best = analyzeDiscards(after.counts, melds, visible)[0]
      s = best.shanten
      eff = best.effectiveCount
      discard = best.tile
      discardDanger = tileDanger(view, best.tile, ctx.reads)
    }
    options.push({
      action,
      kind,
      chowTiles: kind === 'chow' ? after.meld.tiles : [],
      shanten: s,
      effectiveCount: eff,
      discard,
      discardDanger,
      progress: before - s,
      gainedTai: kind === 'pung' || kind === 'minkan' ? honorPungNotes(tile, seatWind, view.roundWind, rules) : [],
      losesMenqing: !exposed,
    })
  }
  // 吃碰槓依「快 → 進張多」排列，不喊放最後
  options.sort((a, b) => a.shanten - b.shanten || b.effectiveCount - a.effectiveCount)
  const pass: ClaimOption = {
    action: { type: 'pass', seat: view.seat },
    kind: 'pass',
    chowTiles: [],
    shanten: before,
    effectiveCount: remainingOf(effectiveTiles(counts, meldCount), visible),
    discard: null,
    discardDanger: null,
    progress: 0,
    gainedTai: [],
    losesMenqing: false,
  }
  options.push(pass)

  const decision = decideClaim(ctx, 'hard', createRng(1))
  const recommended = Math.max(
    0,
    options.findIndex((o) => sameClaim(o.action, decision.action)),
  )
  const threat = ctx.threat.tenpai > THREAT_TENPAI && before >= 2 ? ctx.threat : null
  return {
    tile,
    from: pending.from,
    options,
    pass,
    recommended,
    reason: renameSeats(decision.reason, view, seatName).replace(/^(不?[吃碰槓])[^：]{0,4}：/, ''),
    menqingTai: taiTable(rules).menqing,
    threat,
  }
}

// ─────────────────────────── 胡牌機率 ───────────────────────────

/** 一種選擇的模擬結果。 */
export interface ClaimOdds extends SimOdds {
  /** 換算成「胡一次值多少」之後的胡牌機率（考慮台數，見 claimValue）。 */
  value: number
}

/**
 * 胡一次的價值：底 + 台數 × 每台（以「台」為單位就是 底 ÷ 每台 + 台數）。
 * 為了和胡牌機率放在一起比較，換算成「胡一手 REF_TAI 台的牌」的機率。
 * 例如底 100、每台 20：胡 8 台值 13，胡 3 台值 8，所以 30% 胡 8 台 ≈ 49% 胡 3 台。
 */
export const REF_TAI = 3
export function claimValue(o: SimOdds, rules: RuleConfig): number {
  const baseTai = rules.perTai > 0 ? rules.base / rules.perTai : 5
  return o.avgTai === null ? 0 : (o.winRate * (baseTai + o.avgTai)) / (baseTai + REF_TAI)
}

/** 模擬每一種選擇（和 analysis.options 同樣的順序）。 */
export function simulateClaimOdds(view: PlayerView, rules: RuleConfig, analysis: ClaimAnalysis, opts: WinOddsOptions = {}): ClaimOdds[] {
  const me = view.seats[view.seat]
  /** 打牌的人是你的下家（1）、對家（2）、上家（3）。 */
  const offset = (analysis.from - view.seat + 4) % 4
  const starts = analysis.options.map((o): SimStart => {
    const after = afterClaim(view, o.action, analysis.tile)
    if (!after)
      return {
        counts: toCounts(view.hand),
        melds: me.melds,
        oppsFirst: (3 - offset) as 0 | 1 | 2,
      }
    if (o.discard !== null) after.counts[o.discard]--
    // 槓了馬上補一張牌（模擬裡就是馬上輪到你摸）；吃碰之後打一張，三家對手都要打過才輪到你
    return {
      counts: after.counts,
      melds: [...me.melds, after.meld],
      oppsFirst: o.kind === 'minkan' ? 0 : 3,
    }
  })
  return simulateStarts(view, rules, starts, opts).map((s) => ({
    ...s,
    value: claimValue(s, rules),
  }))
}
