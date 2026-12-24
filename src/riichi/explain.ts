/**
 * 日麻的 AI 解說：和台麻一樣，打哪張最好一律由引擎算，LLM 只負責把事實改寫成白話。
 *
 *   riichiFactsFromRecord：伺服器自己重播牌譜、重做復盤，整理出這一手的事實（不收前端算的任何結果）
 *   riichiTemplate：沒有 AI（或 AI 沒通過檢查）時的模板解說
 *   checkRiichiExplanation：解說裡的牌名和數字都必須出現在事實裡
 */
import { TILE_NAMES } from '../engine'
import { replayRiichiRound, type RRoundRecord } from './record'
import { R_ISSUE_HINTS, R_ISSUE_NAMES, R_SEVERITY_NAMES, reviewRiichiRound, type RReviewedDecision } from './review'
import type { RRoundState } from './round'
import { kindOf, sortHand, tileName } from './tiles'
import { riichiClaimLabel } from './claimAdvice'

/** 比較表最多列幾種打法（你打的那張一定會列）。 */
export const RIICHI_FACT_OPTIONS = 5

export interface RiichiOptionFact {
  tile: string
  shanten: number
  effective: number
  /** 對有威脅的人的危險度（百分比，整數；沒有威脅時為 null）。 */
  dangerPct: number | null
  /** 會打掉幾張寶牌。 */
  doraLoss: number
  /** 打完聽牌時：每一種聽牌。 */
  waits: { tile: string; left: number; hasYaku: boolean; furiten: boolean }[]
  /** 模擬的和了率（百分比，整數；沒有模擬時為 null）。 */
  winPct: number | null
  /** 和了時平均拿幾點（四捨五入到百位；沒有模擬或都沒和時為 null）。 */
  avgPoints: number | null
  played: boolean
  fastest: boolean
  recommended: boolean
}

export interface RiichiClaimFact {
  choice: string
  shanten: number
  effective: number
  thenDiscard: string | null
  yaku: string[]
  losesMenzen: boolean
  /** 模擬的和了率（百分比，整數；榮和或沒有模擬時為 null）。 */
  winPct: number | null
  avgPoints: number | null
  chosen: boolean
  recommended: boolean
}

export interface RiichiFacts {
  variant: 'riichi'
  /** 三人麻將。 */
  sanma: boolean
  kind: 'discard' | 'claim'
  /** 第幾巡（你打的第幾張牌）。 */
  turn: number
  wallLeft: number
  hand: string[]
  /** 你的選擇：打的牌，或「碰中」「不喊」這種說法。 */
  played: string
  /** 有誰立直。 */
  riichiSeats: string[]
  severity: string
  issues: string[]
  categories: { name: string; hint: string }[]
  options: RiichiOptionFact[]
  claim: { tile: string; choices: RiichiClaimFact[] } | null
  recommendation: { choice: string; reason: string }
}

const winPctOf = (o: { winRate: number } | null | undefined) => (o ? Math.round(o.winRate * 100) : null)
const avgPointsOf = (o: { avgPoints: number | null } | null | undefined) => (o && o.avgPoints !== null ? Math.round(o.avgPoints / 100) * 100 : null)

const REL4 = ['你', '下家', '對家', '上家']
const REL3 = ['你', '下家', '上家']

/** 從復盤結果整理事實。 */
export function buildRiichiFacts(d: RReviewedDecision, state: RRoundState, seat: number): RiichiFacts {
  const me = state.players[seat]
  const n = state.players.length
  const rel = n === 3 ? REL3 : REL4
  const riichiSeats = state.players.map((p, s) => (p.riichi > 0 && s !== seat ? rel[(s - seat + n) % n] : null)).filter((x): x is string => x !== null)
  const base = {
    variant: 'riichi' as const,
    sanma: n === 3,
    kind: d.kind,
    turn: me.discards + 1,
    wallLeft: state.live.length,
    hand: sortHand(me.hand).map(tileName),
    riichiSeats,
    severity: R_SEVERITY_NAMES[d.severity],
    issues: d.issues.map((i) => i.text),
    categories: [...new Set(d.issues.map((i) => i.code))].map((c) => ({ name: R_ISSUE_NAMES[c], hint: R_ISSUE_HINTS[c] })),
  }
  if (d.kind === 'claim' && d.claim) {
    const c = d.claim
    const chosen = c.options.findIndex((o) => JSON.stringify(o.action) === JSON.stringify(d.action))
    return {
      ...base,
      played: c.options[chosen]?.label ?? riichiClaimLabel(d.action, c.tile),
      options: [],
      claim: {
        tile: tileName(c.tile),
        choices: c.options.map((o, i) => ({
          choice: o.label,
          shanten: o.shanten,
          effective: o.effectiveCount,
          thenDiscard: o.thenDiscard !== null ? tileName(o.thenDiscard) : null,
          yaku: o.yaku,
          losesMenzen: o.losesMenzen,
          winPct: winPctOf(d.claimOdds?.[i]),
          avgPoints: avgPointsOf(d.claimOdds?.[i]),
          chosen: i === chosen,
          recommended: i === c.recommended,
        })),
      },
      recommendation: { choice: c.options[c.recommended].label, reason: c.reason },
    }
  }
  const a = d.advice
  const played = d.action.type === 'discard' ? d.action.tile : null
  const playedKind = played !== null ? kindOf(played) : null
  const threat = (a?.threats.length ?? 0) > 0
  const options: RiichiOptionFact[] = a
    ? a.options
        .filter((o, i) => i < RIICHI_FACT_OPTIONS || o.kind === playedKind || o.kind === a.recommended)
        .map((o) => ({
          tile: tileName(o.tile),
          shanten: o.shanten,
          effective: o.effectiveCount,
          dangerPct: threat ? Math.round(o.danger * 100) : null,
          doraLoss: o.doraLoss,
          waits: o.waits.map((w) => ({ tile: tileName(w.kind), left: w.left, hasYaku: w.damaYaku, furiten: w.furiten })),
          winPct: winPctOf(d.odds?.find((x) => x.kind === o.kind)),
          avgPoints: avgPointsOf(d.odds?.find((x) => x.kind === o.kind)),
          played: o.kind === playedKind,
          fastest: o.kind === a.options[0].kind,
          recommended: o.kind === a.recommended,
        }))
    : []
  const recTile = a ? a.options.find((o) => o.kind === a.recommended)!.tile : null
  return {
    ...base,
    played: d.action.type === 'discard' ? `${d.action.riichi ? '立直，' : ''}打${tileName(d.action.tile)}` : d.action.type === 'tsumo' ? '自摸' : d.action.type === 'kita' ? '拔北' : '其他',
    options,
    claim: null,
    recommendation: { choice: a?.kita ? '拔北' : recTile !== null ? `打${tileName(recTile)}` : '', reason: a?.reason ?? '' },
  }
}

/** 伺服器用：重播牌譜，找出第 stepIndex 步的復盤結果（這一手會跑和了率模擬，種子和畫面一樣）。 */
export function riichiFactsFromRecord(record: RRoundRecord, stepIndex: number, seat: number): RiichiFacts {
  const states = replayRiichiRound(record)
  const review = reviewRiichiRound(record, seat, { odds: [stepIndex] })
  const d = review.decisions.find((x) => x.stepIndex === stepIndex)
  if (!d) throw new Error('這一步不是需要檢查的決定')
  return buildRiichiFacts(d, states[stepIndex], seat)
}

export function riichiTemplate(f: RiichiFacts): string {
  const parts: string[] = []
  if (f.issues.length === 0) parts.push(f.kind === 'claim' ? `這次選擇「${f.played}」，判斷得不錯。` : `${f.played}，這一手打得不錯。`)
  else parts.push(`這一手是${f.severity}：${f.issues.join('；')}。`)
  const mine = f.options.find((o) => o.played)
  const rec = f.options.find((o) => o.recommended)
  if (mine?.winPct != null) {
    const other = rec && !rec.played && rec.winPct != null ? `，打${rec.tile}約 ${rec.winPct}%` : ''
    parts.push(`模擬和了率：打${mine.tile}約 ${mine.winPct}%${other}。`)
  }
  if (f.recommendation.reason) parts.push(`建議${f.recommendation.choice ? `：${f.recommendation.choice}。` : '：'}${f.recommendation.reason}`)
  for (const c of f.categories) parts.push(`觀念：${c.hint}`)
  return parts.join('')
}

export const RIICHI_SYSTEM_PROMPT = `你是日本麻將（立直麻將）的教練，正在幫學生復盤他打的一手牌。

你會收到一份 <facts>，裡面是麻將引擎算好的結果：學生的手牌、他的選擇、每種打法打完的向聽數、有效進張、危險度（有人立直或副露很多時才有）、會不會打掉寶牌、聽牌時每一種聽牌有沒有役、是否振聽，以及引擎判斷的失誤等級和原因。

請用繁體中文、口語、像在旁邊指導的語氣，寫 3 到 5 句解說：
- 說明這一手好或不好，原因是什麼，建議的選擇為什麼比較好。
- 最後給一個以後可以用的觀念（日麻特有的觀念，例如役、立直、振聽、現物，比較重要）。
- 判斷一律以 <facts> 為準。不要自己重新判斷該打哪張，不要推翻引擎的等級。
- 只能提到 <facts> 裡出現的牌和數字，不要估計或編造其他數字，也不要猜別人手上有什麼牌。
- 包牌（責任支付）：有人已經副露兩組三元牌（或三組風牌）時，打出最後那種讓他碰，大三元（大四喜）確定後他自摸由打出的人全付、別人放銃時兩人各付一半。issues 提到包牌時才說明。
- 如果 sanma 是 true，這是三人麻將：沒有二到八萬、不能吃，北可以拔出來當北寶。
- 如果 kind 是 claim，這一手是「別人打出一張牌，要不要吃、碰、槓」：choices 列出每一種選擇（之後的向聽數、進張、要再打哪張、還能做的役、會不會失去門前）。
- winPct 是把看不到的牌隨機模擬很多次估計的和了率（百分比），avgPoints 是和了時平均拿幾點；是 null 就是沒有模擬，不要提。這是估計值，適合拿來比較打法。
- 向聽數 0 代表聽牌，-1 代表和牌。「fastest」是牌效最好的打法，「recommended」是綜合考慮安全度、寶牌、之後會不會變好形、聽牌的點數與振聽的建議，兩者可能不同。
- 不要用標題、條列或 Markdown，直接寫一段話。`

export const riichiUserMessage = (f: RiichiFacts) => `<facts>\n${JSON.stringify(f, null, 2)}\n</facts>\n\n請解說這一手。`

export interface RiichiCheckResult {
  ok: boolean
  unknownTiles: string[]
  unknownNumbers: string[]
}

const NAMES = TILE_NAMES.slice(0, 34)
const numbersIn = (text: string) => (text.match(/\d+(?:\.\d+)?/g) ?? []).map(Number)
const tilesIn = (text: string) => NAMES.filter((n) => text.includes(n))

/** 解說裡的牌名和數字都必須在事實裡（數字也可以是事實裡兩個數字的差，例如「少了 3 張」）。 */
export function checkRiichiExplanation(text: string, f: RiichiFacts): RiichiCheckResult {
  const json = JSON.stringify(f)
  const tiles = new Set(tilesIn(json))
  const nums = new Set(numbersIn(json))
  for (const a of [...nums]) for (const b of [...nums]) nums.add(Math.abs(a - b))
  const unknownTiles = tilesIn(text).filter((n) => !tiles.has(n))
  const unknownNumbers = [...new Set(numbersIn(text).filter((n) => !nums.has(n)).map(String))]
  return { ok: unknownTiles.length === 0 && unknownNumbers.length === 0, unknownTiles, unknownNumbers }
}
