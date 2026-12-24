/**
 * 日麻的吃碰建議：別人打出一張牌，你可以吃、碰、槓時，比較每一種選擇和「不喊」。三麻不能吃，只有碰、槓。
 *
 * 每種選擇列出：喊了之後幾向聽、有效進張、要再打哪張、還有哪些役可以做、會不會失去門前（不能立直）。
 * 建議用困難機器人的判斷（bots.ts 的 chooseClaim）；能榮和時一律建議榮和。
 */
import type { Tile } from '../engine'
import { HARD_TWEAKS, callYakuPaths, chooseClaim, threatSeats } from './bots'
import { riichiDiscards, riichiEffective, riichiShanten } from './hand'
import type { RAction } from './round'
import { kindCounts, kindOf, sortHand, tileName } from './tiles'
import { riichiVisibleCounts, type RView } from './view'

export interface RiichiClaimOption {
  action: RAction
  /** 「碰中」「吃三四五萬」「槓」「不喊」「榮和」 */
  label: string
  shanten: number
  effectiveCount: number
  /** 喊了之後要打的牌（不喊、槓、榮和時為 null）。 */
  thenDiscard: Tile | null
  /** 喊了以後還能做的役（不喊時列門前的役：立直、門前自摸）。 */
  yaku: string[]
  /** 會失去門前（之後不能立直）。 */
  losesMenzen: boolean
}

export interface RiichiClaimAdvice {
  tile: Tile
  from: number
  options: RiichiClaimOption[]
  /** options 裡建議的那一個。 */
  recommended: number
  reason: string
  /** 有人立直（或副露很多）。 */
  threat: boolean
}

const sameAction = (a: RAction, b: RAction) => JSON.stringify(a) === JSON.stringify(b)

export function riichiClaimLabel(a: RAction, tile: Tile): string {
  switch (a.type) {
    case 'ron':
      return '榮和'
    case 'pon':
      return `碰${tileName(kindOf(tile))}`
    case 'chi':
      return `吃${sortHand([...a.tiles, tile]).map((t) => tileName(t)).join('')}`
    case 'minkan':
      return `槓${tileName(kindOf(tile))}`
    case 'pass':
      return '不喊'
    default:
      return a.type
  }
}

/** 鳴牌階段、自己有選擇時才有建議；否則回傳 null。 */
export function riichiClaimAdvice(v: RView): RiichiClaimAdvice | null {
  if (v.phase !== 'claim' || v.legal.length === 0 || v.pendingTile === null) return null
  const tile = v.pendingTile
  const me = v.seats[v.seat]
  const visible = riichiVisibleCounts(v)
  const counts = kindCounts(v.hand)
  const menzen = me.melds.every((m) => m.type === 'ankan')
  const meldKinds = me.melds.map((m) => m.tiles.map(kindOf))
  const options: RiichiClaimOption[] = v.legal.map((a) => {
    const label = riichiClaimLabel(a, tile)
    if (a.type === 'ron') return { action: a, label, shanten: -1, effectiveCount: 0, thenDiscard: null, yaku: [], losesMenzen: false }
    if (a.type === 'pass') {
      const eff = riichiEffective(counts, me.melds.length, v.avail)
      return {
        action: a,
        label,
        shanten: riichiShanten(counts, me.melds.length),
        effectiveCount: eff.reduce((x, k) => x + Math.max(0, 4 - visible[k]), 0),
        thenDiscard: null,
        yaku: menzen ? ['立直', '門前清自摸和'] : callYakuPaths(v, v.hand, meldKinds),
        losesMenzen: false,
      }
    }
    if (a.type !== 'minkan' && a.type !== 'pon' && a.type !== 'chi') return { action: a, label, shanten: 8, effectiveCount: 0, thenDiscard: null, yaku: [], losesMenzen: false }
    const used = a.type === 'minkan' ? v.hand.filter((t) => kindOf(t) === kindOf(tile)) : a.tiles
    const rest = [...v.hand]
    for (const t of used) rest.splice(rest.indexOf(t), 1)
    const newMeld = [...used.map(kindOf), kindOf(tile)]
    const yaku = callYakuPaths(v, rest, [...meldKinds, newMeld])
    if (a.type === 'minkan') {
      const eff = riichiEffective(kindCounts(rest), me.melds.length + 1, v.avail)
      return {
        action: a,
        label,
        shanten: riichiShanten(kindCounts(rest), me.melds.length + 1),
        effectiveCount: eff.reduce((x, k) => x + Math.max(0, 4 - visible[k]), 0),
        thenDiscard: null,
        yaku,
        losesMenzen: menzen,
      }
    }
    // 食替：不能打同一種牌（兩面吃的另一頭也不行）
    const banned = new Set([kindOf(tile)])
    const [x, y] = a.tiles.map(kindOf).sort((p, q) => p - q)
    if (a.type === 'chi' && y === x + 1) {
      if (kindOf(tile) === x - 1 && y % 9 !== 8) banned.add(y + 1)
      if (kindOf(tile) === y + 1 && x % 9 !== 0) banned.add(x - 1)
    }
    const best = riichiDiscards(kindCounts(rest), me.melds.length + 1, visible, v.avail).filter((o) => !banned.has(o.kind))[0]
    return {
      action: a,
      label,
      shanten: best?.shanten ?? 8,
      effectiveCount: best?.effectiveCount ?? 0,
      thenDiscard: best ? (rest.find((t) => kindOf(t) === best.kind) ?? null) : null,
      yaku,
      losesMenzen: menzen,
    }
  })
  options.sort((a, b) => order(a.action) - order(b.action))
  const decision = chooseClaim(v, 'hard')
  const recommended = Math.max(0, options.findIndex((o) => sameAction(o.action, decision)))
  const threat = threatSeats(v, HARD_TWEAKS.openThreat).length > 0
  return { tile, from: v.pendingFrom!, options, recommended, reason: reasonFor(options, recommended, threat), threat }
}

const ORDER: Record<string, number> = { ron: 0, pon: 1, minkan: 2, chi: 3, pass: 9 }
const order = (a: RAction) => ORDER[a.type] ?? 5

function reasonFor(options: RiichiClaimOption[], rec: number, threat: boolean): string {
  const r = options[rec]
  const pass = options.find((o) => o.action.type === 'pass')!
  if (r.action.type === 'ron') return '可以榮和，直接和牌。'
  if (r.action.type !== 'pass') {
    const faster = r.shanten < pass.shanten
    return `${r.label}之後 ${r.shanten === 0 ? '聽牌' : `${r.shanten} 向聽`}${faster ? `，比不喊快一步` : ''}，而且還有役（${r.yaku.join('、')}）。`
  }
  const calls = options.filter((o) => o.action.type !== 'pass' && o.action.type !== 'ron')
  if (threat) return '有人立直或副露很多，喊了也還沒聽牌，先不要喊，保留安全牌比較好。'
  if (calls.length > 0 && calls.every((o) => o.yaku.length === 0)) return '喊了以後沒有役，就算聽牌也不能和，不要喊。'
  if (calls.length > 0 && calls.every((o) => o.shanten >= pass.shanten)) return '喊了也不會變快，還會失去門前（不能立直），不划算。'
  return '門前的手可以立直，喊了反而會變便宜，先不要喊。'
}
