/**
 * 日麻的打牌建議：每種打法的向聽數、有效進張、放銃危險度，聽牌時還會算出每一種聽牌有沒有役、大概幾點。
 *
 * 推薦的順序：
 *   有人立直（或副露很多）而且自己還差 2 向聽以上 → 打最安全的牌（棄和）。
 *   其他情況 → 向聽數低、進張多的；差不多時挑比較安全、不拆寶牌的。
 * 三麻可以拔北時，建議先拔北（kita = true），拔完補牌後再看打哪張。
 * 包牌：會讓別人碰了確定大三元、大四喜的牌（paoSeat），同向聽數有別的牌可以打就不建議。
 */
import type { Tile } from '../engine'
import { paoRiskSeat, shouldKita, threatSeats, tileDanger } from './bots'
import { riichiDiscards, riichiWaits } from './hand'
import { pointsText, scoreAgari, type AgariContext } from './score'
import { doraFromIndicator, isRed, kindCounts, kindOf, tileName } from './tiles'
import { riichiVisibleCounts, type RView } from './view'

const REL4 = ['你', '下家', '對家', '上家']
const REL3 = ['你', '下家', '上家']
/** 「對家已經副露兩組三元牌，打出去讓他碰就要包牌（他自摸你全付）。」 */
export const PAO_REASON = (v: RView, seat: number, kind: Tile) => {
  const n = v.seats.length
  const who = (n === 3 ? REL3 : REL4)[(seat - v.seat + n) % n]
  return `${who}已經副露${kind >= 31 ? '兩組三元牌' : '三組風牌'}，打出去讓他碰就要包牌（他自摸由你全付）。`
}

export interface WaitInfo {
  kind: Tile
  /** 還剩幾張（扣掉看得到的）。 */
  left: number
  /** 不立直（默聽）榮和有沒有役。 */
  damaYaku: boolean
  /** 立直榮和的點數（不算裏寶牌、一發）。 */
  riichiPoints: string | null
  /** 默聽榮和的點數。 */
  damaPoints: string | null
  /** 牌河裡有自己打過的這種牌（振聽）。 */
  furiten: boolean
}

export interface RiichiDiscardAdvice {
  kind: Tile
  /** 這種牌對應的實體牌（優先普通的，赤五留著）。 */
  tile: Tile
  shanten: number
  effective: Tile[]
  effectiveCount: number
  /** 對有威脅的人的危險度加總（0 = 現物）。 */
  danger: number
  /** 打掉會損失幾張寶牌（含赤寶牌）。 */
  doraLoss: number
  /** 打掉後聽牌時的每一種聽牌。 */
  waits: WaitInfo[]
  /** 可以宣告立直。 */
  canRiichi: boolean
  /** 打出去被碰的話要包牌：會讓哪個座位確定大三元／大四喜（沒有就是 null）。 */
  paoSeat: number | null
}

export interface RiichiAdvice {
  options: RiichiDiscardAdvice[]
  /** 推薦打的牌種。 */
  recommended: Tile
  /** 推薦的理由（一句話）。 */
  reason: string
  /** 有威脅的座位。 */
  threats: number[]
  /** 正在棄和。 */
  folding: boolean
  /** 建議先拔北（三麻）。 */
  kita: boolean
}

/** 聽某一種牌時的資訊（剩幾張、有沒有役、立直／默聽的點數、是否振聽）。hand 是 3n+1 張的暗手。 */
export function riichiWaitInfo(v: RView, hand: Tile[], kind: Tile, visible: number[], riverKinds: Set<Tile>): WaitInfo {
  const me = v.seats[v.seat]
  const winTile = kind
  const base: AgariContext = {
    hand: [...hand, winTile],
    melds: me.melds,
    winTile,
    tsumo: false,
    seatWind: me.wind,
    roundWind: v.roundWind,
    riichi: 0,
    doraIndicators: v.doraIndicators,
    players: v.rules.players,
    kita: me.kita,
  }
  const dama = scoreAgari(base, v.rules)
  const menzen = me.melds.every((m) => m.type === 'ankan')
  const withRiichi = menzen ? scoreAgari({ ...base, riichi: 1 }, v.rules) : null
  const dealer = v.seat === v.dealer
  return {
    kind,
    left: Math.max(0, 4 - visible[kind]),
    damaYaku: dama !== null,
    damaPoints: dama ? pointsText(dama.base, dealer, false) : null,
    riichiPoints: withRiichi ? pointsText(withRiichi.base, dealer, false) : null,
    furiten: riverKinds.has(kind),
  }
}

export function riichiAdvice(v: RView): RiichiAdvice | null {
  const discards = v.legal.filter((a): a is Extract<typeof a, { type: 'discard' }> => a.type === 'discard')
  if (discards.length === 0) return null
  const kita = v.legal.some((a) => a.type === 'kita') && shouldKita(v)
  const me = v.seats[v.seat]
  const visible = riichiVisibleCounts(v)
  const legalKinds = new Set(discards.map((a) => kindOf(a.tile)))
  const riichiKinds = new Set(discards.filter((a) => a.riichi).map((a) => kindOf(a.tile)))
  const threats = threatSeats(v)
  const riverKinds = new Set(me.river.map((r) => kindOf(r.tile)))
  const doraKinds = v.doraIndicators.map((i) => doraFromIndicator(i, v.rules.players))
  const base = riichiDiscards(kindCounts(v.hand), me.melds.length, visible, v.avail).filter((o) => legalKinds.has(o.kind))
  const options: RiichiDiscardAdvice[] = base.map((o) => {
    const phys = discards.filter((a) => kindOf(a.tile) === o.kind && !a.riichi).map((a) => a.tile)
    const tile = phys.find((t) => !isRed(t)) ?? phys[0]
    const rest = [...v.hand]
    rest.splice(rest.indexOf(tile), 1)
    const waits = o.shanten === 0 ? riichiWaits(kindCounts(rest), me.melds.length, v.avail).map((k) => riichiWaitInfo(v, rest, k, visible, new Set([...riverKinds, o.kind]))) : []
    return {
      kind: o.kind,
      tile,
      shanten: o.shanten,
      effective: o.effective,
      effectiveCount: o.effectiveCount,
      danger: threats.reduce((a, s) => a + tileDanger(v, s, o.kind, visible), 0),
      doraLoss: doraKinds.filter((k) => k === o.kind).length + (isRed(tile) ? 1 : 0),
      waits,
      canRiichi: riichiKinds.has(o.kind),
      paoSeat: paoRiskSeat(v, o.kind, visible),
    }
  })
  const paoLast = (a: RiichiDiscardAdvice, b: RiichiDiscardAdvice) => (a.paoSeat !== null ? 1 : 0) - (b.paoSeat !== null ? 1 : 0)
  const best = options[0]
  const folding = me.riichi === 0 && threats.length > 0 && best.shanten >= 2
  let pick = best
  let reason: string
  if (me.riichi > 0) {
    reason = '立直後只能摸切（除非自摸或暗槓）。'
  } else if (folding) {
    pick = [...options].sort((a, b) => paoLast(a, b) || a.danger - b.danger || a.shanten - b.shanten || b.effectiveCount - a.effectiveCount)[0]
    reason = pick.danger === 0 ? '有人立直、你還差很多：打現物（他打過的牌）最安全，先別放銃。' : '有人立直、你還差很多：挑最不容易放銃的牌。'
  } else {
    // 向聽數相同、進張差不多（至少 85%）時：寶牌留著、挑安全的
    // 會被包牌的牌：同向聽數有別的牌可以打就不打
    const close = options.filter((o) => o.shanten === best.shanten && (o.effectiveCount >= best.effectiveCount * 0.85 || (best.paoSeat !== null && o.paoSeat === null)))
    pick = close.sort((a, b) => paoLast(a, b) || a.doraLoss - b.doraLoss || (threats.length > 0 ? a.danger - b.danger : 0) || b.effectiveCount - a.effectiveCount)[0]
    if (pick.shanten === 0) {
      const w = pick.waits
      const left = w.reduce((a, x) => a + x.left, 0)
      const furiten = w.some((x) => x.furiten)
      reason = `打這張就聽牌，聽 ${w.length} 種、還剩 ${left} 張。${furiten ? '但你打過其中一種，是振聽，只能自摸。' : w.every((x) => !x.damaYaku) ? '沒有役，要立直（或門前自摸）才能和。' : ''}`
    } else {
      reason = `打這張後 ${pick.shanten} 向聽，有效進張 ${pick.effectiveCount} 張，是最快的打法。`
    }
  }
  const risky = options.find((o) => o.paoSeat !== null && o.shanten <= pick.shanten)
  if (risky && pick.paoSeat === null && me.riichi === 0) reason = `別打${tileName(risky.kind)}：${PAO_REASON(v, risky.paoSeat!, risky.kind)}${reason}`
  if (kita) reason = '先拔北：北是寶牌，拔出去多 1 翻，還能從嶺上補一張牌。補牌後再決定打哪張。'
  return { options, recommended: pick.kind, reason, threats, folding, kita }
}
