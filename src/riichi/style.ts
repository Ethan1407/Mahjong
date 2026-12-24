/**
 * 日麻的玩家風格分析：從最近幾局的牌譜，比較你和「同桌的機器人」（同一副牌、同一局）的打法。
 * 例如「你偏進攻型：有人立直時你打危險牌的比例比機器人高 20 個百分點，放銃率也高 6 個百分點」。
 * 四麻、三麻都用這一套（人數看牌譜的規則）。
 *
 * 只用牌譜重播，不需要另外記錄；樣本少時結論不穩，畫面上會提醒。
 */
import { threatSeats, tileDanger } from './bots'
import { riichiShanten } from './hand'
import { replayRiichiRound, type RRoundRecord } from './record'
import { isOpenMeld } from './score'
import { kindCounts, kindOf } from './tiles'
import { getRiichiView, riichiVisibleCounts } from './view'

/** 對某一個有威脅的人，危險度到這個數字以上就算「危險牌」（沒有筋的數牌；筋、字牌、現物都比較低）。 */
export const PUSH_DANGER = 0.45

export interface RSeatStyle {
  hands: number
  wins: number
  tsumo: number
  dealIns: number
  /** 立直的局數。 */
  riichi: number
  /** 立直時是第幾巡（打第幾張牌），加總。 */
  riichiTurns: number
  /** 這一局結束時有副露（吃、碰、明槓）的局數。 */
  openHands: number
  /** 吃、碰、明槓的次數。 */
  calls: number
  /** 和了的點數加總（以榮和的點數算，不含本場、立直棒）。 */
  winPoints: number
  /** 放銃的點數加總（同上）。 */
  dealInPoints: number
  /** 和了時打了幾張牌，加總（越少越快）。 */
  winTurns: number
  /** 有人立直（或副露很多）、自己沒立直時打的牌數。 */
  pressured: number
  /** 有這種壓力的局數（同一局的選擇彼此相關，比較差距時用局數估計誤差）。 */
  pressuredHands: number
  /** 其中打了危險牌的次數（硬拚）。 */
  pushes: number
  /** 其中自己打完還差 2 向聽以上卻硬拚的次數。 */
  farPushes: number
  /** 荒牌流局的局數。 */
  draws: number
  /** 其中聽牌的局數。 */
  drawTenpai: number
}

const FIELDS: (keyof RSeatStyle)[] = [
  'hands',
  'wins',
  'tsumo',
  'dealIns',
  'riichi',
  'riichiTurns',
  'openHands',
  'calls',
  'winPoints',
  'dealInPoints',
  'winTurns',
  'pressured',
  'pressuredHands',
  'pushes',
  'farPushes',
  'draws',
  'drawTenpai',
]

export const emptyRSeatStyle = (): RSeatStyle => Object.fromEntries(FIELDS.map((k) => [k, 0])) as unknown as RSeatStyle

function addSeat(a: RSeatStyle, b: RSeatStyle) {
  for (const k of FIELDS) a[k] += b[k]
}

const ceil100 = (x: number) => Math.ceil(x / 100) * 100

/** 一局裡每一家的數據。 */
export function riichiSeatStylesOf(record: RRoundRecord): RSeatStyle[] {
  const states = replayRiichiRound(record)
  const end = states[states.length - 1]
  const n = end.players.length
  const seats = [...Array(n).keys()].map(emptyRSeatStyle)
  record.steps.forEach((a, i) => {
    if (a.type !== 'discard') return
    const before = states[i]
    const me = before.players[a.seat]
    const s = seats[a.seat]
    if (a.riichi) {
      s.riichi++
      s.riichiTurns += me.discards + 1
    }
    // 自己已經立直就只能摸切，不算攻守的選擇
    if (me.riichi > 0 || a.riichi) return
    const view = getRiichiView(before, a.seat)
    const threats = threatSeats(view)
    if (threats.length === 0) return
    if (s.pressured === 0) s.pressuredHands = 1
    s.pressured++
    const visible = riichiVisibleCounts(view)
    const k = kindOf(a.tile)
    if (Math.max(...threats.map((t) => tileDanger(view, t, k, visible))) < PUSH_DANGER) return
    s.pushes++
    const c = kindCounts(view.hand)
    c[k]--
    if (riichiShanten(c, me.melds.length) >= 2) s.farPushes++
  })
  for (const e of end.log) if (e.type === 'call' && isOpenMeld(e.meld)) seats[e.seat].calls++
  end.players.forEach((p, k) => {
    seats[k].hands = 1
    if (p.melds.some(isOpenMeld)) seats[k].openHands = 1
  })
  const r = end.result
  const dealer = end.config.dealer
  if (r?.type === 'agari') {
    for (const w of r.wins) {
      const value = ceil100(w.result.base * (w.winner === dealer ? 6 : 4))
      const s = seats[w.winner]
      s.wins = 1
      s.winPoints += value
      s.winTurns += end.players[w.winner].discards
      if (w.loser === null) s.tsumo = 1
      else {
        seats[w.loser].dealIns = 1
        seats[w.loser].dealInPoints += value
      }
    }
  } else if (r?.type === 'draw' && r.reason === 'exhaustive') {
    r.tenpai.forEach((t, k) => {
      seats[k].draws = 1
      if (t) seats[k].drawTenpai = 1
    })
  }
  return seats
}

export interface RTrait {
  /** 例如「偏進攻型」。 */
  label: string
  /** 一句話的依據。 */
  detail: string
}

export interface RStyleReport {
  hands: number
  me: RSeatStyle
  /** 同桌機器人的合計（算平均用）。 */
  bots: RSeatStyle
  traits: RTrait[]
  /** 樣本太少、結論不穩。 */
  lowSample: boolean
}

/** 最少幾局才給結論。 */
export const MIN_RIICHI_STYLE_HANDS = 5
const STABLE_HANDS = 20

export const rrate = (n: number, d: number) => (d > 0 ? n / d : 0)
const pct = (x: number) => `${Math.round(x * 100)}%`
const pp = (x: number) => `${Math.abs(Math.round(x * 100))} 個百分點`
const pts = (x: number) => `${Math.round(x / 100) * 100} 點`

const compare = (me: number, bot: number) => ({ me, bot, diff: me - bot })

/**
 * 兩個比例的差距是不是夠明顯：差 minDiff 以上，而且超過 2.5 個標準誤（局數少時的偶然差距不算）。
 * sign = 1 看「你比較高」，-1 看「你比較低」。
 * 同一局裡的好幾次選擇彼此相關（例如棄和時連打好幾張安全牌），這時用 meEff、botEff（局數）估計誤差。
 */
export function clearlyDifferent(meN: number, meD: number, botN: number, botD: number, minDiff: number, sign: 1 | -1 = 1, meEff = meD, botEff = botD): boolean {
  if (meD === 0 || botD === 0) return false
  const a = meN / meD
  const b = botN / botD
  const diff = (a - b) * sign
  const pooled = (meN + botN) / (meD + botD)
  if (meEff === 0 || botEff === 0) return false
  const se = Math.sqrt(Math.max(pooled * (1 - pooled), 1e-9) * (1 / meEff + 1 / botEff))
  return diff >= minDiff && diff >= 2.5 * se
}

export function analyzeRiichiStyle(records: RRoundRecord[], seat = 0): RStyleReport | null {
  const me = emptyRSeatStyle()
  const bots = emptyRSeatStyle()
  let hands = 0
  for (const rec of records) {
    let seats: RSeatStyle[]
    try {
      seats = riichiSeatStylesOf(rec)
    } catch {
      continue // 舊版或壞掉的牌譜就跳過
    }
    hands++
    seats.forEach((s, k) => addSeat(k === seat ? me : bots, s))
  }
  if (hands < MIN_RIICHI_STYLE_HANDS) return null

  const r = (s: RSeatStyle, a: keyof RSeatStyle, b: keyof RSeatStyle) => rrate(s[a], s[b])
  const traits: RTrait[] = []
  const push = compare(r(me, 'pushes', 'pressured'), r(bots, 'pushes', 'pressured'))
  const dealIn = compare(r(me, 'dealIns', 'hands'), r(bots, 'dealIns', 'hands'))
  const win = compare(r(me, 'wins', 'hands'), r(bots, 'wins', 'hands'))
  const riichi = compare(r(me, 'riichi', 'hands'), r(bots, 'riichi', 'hands'))
  const open = compare(r(me, 'openHands', 'hands'), r(bots, 'openHands', 'hands'))

  // 攻守：有人立直時還打危險牌的比例，和放銃率
  const pushHigh = clearlyDifferent(me.pushes, me.pressured, bots.pushes, bots.pressured, 0.08, 1, me.pressuredHands, bots.pressuredHands)
  const pushLow = clearlyDifferent(me.pushes, me.pressured, bots.pushes, bots.pressured, 0.08, -1, me.pressuredHands, bots.pressuredHands)
  const dealInHigh = clearlyDifferent(me.dealIns, me.hands, bots.dealIns, bots.hands, 0.06)
  if (me.pressured >= 5 && pushHigh) {
    traits.push({
      label: '偏進攻型',
      detail: `有人立直（或副露很多）時，你打危險牌的比例是 ${pct(push.me)}（機器人 ${pct(push.bot)}）；放銃率 ${pct(dealIn.me)}，比機器人平均${dealIn.diff >= 0 ? '高' : '低'} ${pp(dealIn.diff)}。`,
    })
  } else if (me.pressured >= 5 && pushLow) {
    traits.push({
      label: '偏防守型',
      detail: `有人立直（或副露很多）時，你只有 ${pct(push.me)} 的牌是危險牌（機器人 ${pct(push.bot)}）；放銃率 ${pct(dealIn.me)}（機器人 ${pct(dealIn.bot)}）。`,
    })
  } else if (dealInHigh) {
    traits.push({ label: '放銃偏多', detail: `放銃率 ${pct(dealIn.me)}，比同桌機器人平均高 ${pp(dealIn.diff)}。` })
  } else if (Math.abs(push.diff) >= 0.08) {
    traits.push({
      label: '攻守待觀察',
      detail: `有人立直時你打危險牌的比例是 ${pct(push.me)}（機器人 ${pct(push.bot)}），不過局數還少，差距可能只是運氣，多打幾局再看。`,
    })
  } else {
    traits.push({ label: '攻守平衡', detail: `有人立直時打危險牌的比例 ${pct(push.me)}，和機器人（${pct(push.bot)}）差不多。` })
  }
  if (me.farPushes >= 3 && clearlyDifferent(me.farPushes, me.pressured, bots.farPushes, bots.pressured, 0.08, 1, me.pressuredHands, bots.pressuredHands)) {
    traits.push({
      label: '差很遠也硬拚',
      detail: `有 ${me.farPushes} 次是有人立直、你打完還差 2 向聽以上，卻打了沒有筋的危險牌；這種時候通常該打現物棄和。`,
    })
  }

  // 手牌的做法：立直、副露
  const clear = (a: keyof RSeatStyle, b: keyof RSeatStyle, minDiff: number, sign: 1 | -1 = 1) => clearlyDifferent(me[a], me[b], bots[a], bots[b], minDiff, sign)
  if (clear('openHands', 'hands', 0.15)) {
    traits.push({ label: '副露派', detail: `${pct(open.me)} 的局有吃碰（機器人 ${pct(open.bot)}），立直率 ${pct(riichi.me)}（機器人 ${pct(riichi.bot)}）。` })
  } else if (clear('openHands', 'hands', 0.15, -1)) {
    traits.push({ label: '門前派', detail: `只有 ${pct(open.me)} 的局有吃碰（機器人 ${pct(open.bot)}），立直率 ${pct(riichi.me)}（機器人 ${pct(riichi.bot)}）。` })
  } else if (clear('riichi', 'hands', 0.1)) {
    traits.push({ label: '立直派', detail: `立直率 ${pct(riichi.me)}，比機器人（${pct(riichi.bot)}）高；聽牌了多半會立直。` })
  } else if (clear('riichi', 'hands', 0.1, -1) && open.diff <= 0.05) {
    traits.push({ label: '少立直', detail: `立直率 ${pct(riichi.me)}，比機器人（${pct(riichi.bot)}）低；門前聽牌時立直通常比默聽划算。` })
  }

  // 立直的時機（平均數比較不穩，要多一點樣本）
  if (me.riichi >= 10 && bots.riichi >= 10) {
    const mine = rrate(me.riichiTurns, me.riichi)
    const theirs = rrate(bots.riichiTurns, bots.riichi)
    if (mine - theirs <= -2) traits.push({ label: '立直早', detail: `平均第 ${mine.toFixed(1)} 巡立直（機器人第 ${theirs.toFixed(1)} 巡）。` })
    else if (mine - theirs >= 2) traits.push({ label: '立直偏晚', detail: `平均第 ${mine.toFixed(1)} 巡才立直（機器人第 ${theirs.toFixed(1)} 巡），可能是在等更好的聽牌。` })
  }

  // 速度與打點（平均點數的變化很大，要多一點樣本）
  if (me.wins >= 8 && bots.wins >= 8) {
    const mine = rrate(me.winPoints, me.wins)
    const theirs = rrate(bots.winPoints, bots.wins)
    if (mine - theirs >= 2000) traits.push({ label: '打點派', detail: `和了平均 ${pts(mine)}，比機器人（${pts(theirs)}）大。` })
    else if (clear('wins', 'hands', 0.06) && mine <= theirs) traits.push({ label: '速度派', detail: `和了率 ${pct(win.me)}（機器人 ${pct(win.bot)}），但平均 ${pts(mine)} 不算大。` })
  }
  if (clear('wins', 'hands', 0.08, -1)) traits.push({ label: '和了偏少', detail: `和了率 ${pct(win.me)}，比同桌機器人平均低 ${pp(win.diff)}。` })

  // 流局時聽牌（不聽要付罰符）
  if (me.draws >= 3 && bots.draws >= 3) {
    const t = compare(r(me, 'drawTenpai', 'draws'), r(bots, 'drawTenpai', 'draws'))
    if (clear('drawTenpai', 'draws', 0.2, -1)) traits.push({ label: '流局常沒聽牌', detail: `荒牌流局時你只有 ${pct(t.me)} 聽牌（機器人 ${pct(t.bot)}），常付不聽罰符。` })
  }

  return { hands, me, bots, traits, lowSample: hands < STABLE_HANDS }
}
