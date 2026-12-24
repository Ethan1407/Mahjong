/**
 * 玩家風格分析：從最近幾局的牌譜，比較你和「同桌的機器人」（同一副牌、同一局）的打法。
 * 例如「你偏進攻型：有人可能聽牌時你還打危險牌的比例比機器人高 20 個百分點，放槍率也高 8 個百分點」。
 *
 * 只用牌譜重播，不需要另外記錄；樣本少時結論不穩，畫面上會提醒。
 * 差距要夠大、而且超過用局數估計的誤差才下結論（和日麻的風格分析同一套，見 stats.ts）。
 */
import { readOpponents, tileDanger } from './ai'
import { shanten, toCounts } from './engine'
import { getView, replayRound, type RoundRecord, type RoundState } from './game'
import { clearlyDifferent } from './stats'

/** 對手聽牌機率超過這個值，就算「有壓力」（和機器人防守的門檻相同）。 */
const PRESSURE = 0.45

export interface SeatStyle {
  hands: number
  wins: number
  tsumo: number
  dealIns: number
  /** 吃、碰、明槓的次數。 */
  calls: number
  /** 這一局結束時還是門清（沒吃碰明槓）的局數。 */
  closedHands: number
  /** 胡牌時的台數總和。 */
  tai: number
  /** 胡牌時打了幾張牌（越少越快）。 */
  winTurns: number
  /** 有人可能聽牌時打的牌數。 */
  pressured: number
  /** 有這種壓力的局數（同一局的選擇彼此相關，比較差距時用局數估計誤差）。 */
  pressuredHands: number
  /** 其中打了「中、高」危險度的牌數（硬拚）。 */
  pushes: number
  /** 其中自己還差 2 向聽以上卻硬拚的牌數。 */
  farPushes: number
}

const emptySeat = (): SeatStyle => ({
  hands: 0,
  wins: 0,
  tsumo: 0,
  dealIns: 0,
  calls: 0,
  closedHands: 0,
  tai: 0,
  winTurns: 0,
  pressured: 0,
  pressuredHands: 0,
  pushes: 0,
  farPushes: 0,
})

function addSeat(a: SeatStyle, b: SeatStyle) {
  for (const k of Object.keys(a) as (keyof SeatStyle)[]) a[k] += b[k]
}

/** 一局的四家數據。 */
export function seatStylesOf(record: RoundRecord): SeatStyle[] {
  const states = replayRound(record)
  const seats = [0, 1, 2, 3].map(emptySeat)
  record.steps.forEach((step, i) => {
    if (step.type !== 'action') return
    const a = step.action
    const s = seats[a.seat]
    if (a.type === 'chow' || a.type === 'pung' || a.type === 'minkan') {
      // 有人同時要吃碰時，只有真的拿到牌的人算數
      const after = states[i + 1]
      if (after.players[a.seat].melds.length > states[i].players[a.seat].melds.length) s.calls++
    }
    if (a.type !== 'discard') return
    const before: RoundState = states[i]
    const view = getView(before, a.seat)
    const reads = readOpponents(view)
    if (!reads.some((r) => r.tenpai >= PRESSURE)) return
    if (s.pressured === 0) s.pressuredHands = 1
    s.pressured++
    const level = tileDanger(view, a.tile, reads).level
    if (level !== 'mid' && level !== 'high') return
    s.pushes++
    const c = toCounts(view.hand)
    c[a.tile]--
    if (shanten(c, view.seats[a.seat].melds.length) >= 2) s.farPushes++
  })
  const end = states[states.length - 1]
  end.players.forEach((p, k) => {
    seats[k].hands = 1
    if (!p.melds.some((m) => m.type !== 'ankan')) seats[k].closedHands = 1
  })
  const r = end.result
  if (r?.type === 'win') {
    const w = seats[r.winner]
    w.wins = 1
    w.tai = r.score.tai
    w.winTurns = end.players[r.winner].discards
    if (r.selfDrawn) w.tsumo = 1
    if (r.discarder !== null && r.discarder !== r.winner) seats[r.discarder].dealIns = 1
  }
  return seats
}

export interface Trait {
  /** 例如「偏進攻型」。 */
  label: string
  /** 一句話的依據。 */
  detail: string
}

export interface StyleReport {
  hands: number
  me: SeatStyle
  /** 同桌三個機器人的合計（算平均用）。 */
  bots: SeatStyle
  traits: Trait[]
  /** 樣本太少、結論不穩。 */
  lowSample: boolean
}

/** 最少幾局才給結論。 */
export const MIN_STYLE_HANDS = 5
const STABLE_HANDS = 20

export const rate = (n: number, d: number) => (d > 0 ? n / d : 0)
const pct = (x: number) => `${Math.round(x * 100)}%`
const pp = (x: number) => `${Math.abs(Math.round(x * 100))} 個百分點`

/** 你和同桌機器人的差距，帶正負號。 */
function compare(meRate: number, botRate: number) {
  return { me: meRate, bot: botRate, diff: meRate - botRate }
}

export function analyzeStyle(records: RoundRecord[], seat = 0): StyleReport | null {
  const me = emptySeat()
  const bots = emptySeat()
  let hands = 0
  for (const rec of records) {
    let seats: SeatStyle[]
    try {
      seats = seatStylesOf(rec)
    } catch {
      continue // 舊版或壞掉的牌譜就跳過
    }
    hands++
    seats.forEach((s, k) => addSeat(k === seat ? me : bots, s))
  }
  if (hands < MIN_STYLE_HANDS) return null

  const traits: Trait[] = []
  const push = compare(rate(me.pushes, me.pressured), rate(bots.pushes, bots.pressured))
  const dealIn = compare(rate(me.dealIns, me.hands), rate(bots.dealIns, bots.hands))
  const win = compare(rate(me.wins, me.hands), rate(bots.wins, bots.hands))
  const calls = compare(rate(me.calls, me.hands), rate(bots.calls, bots.hands))
  const closed = compare(rate(me.closedHands, me.hands), rate(bots.closedHands, bots.hands))

  // 攻守：看「有壓力時還打危險牌」和放槍率。打牌次數用有壓力的局數估計誤差
  const pushClear = (minDiff: number, sign: 1 | -1) =>
    clearlyDifferent(me.pushes, me.pressured, bots.pushes, bots.pressured, minDiff, sign, me.pressuredHands, bots.pressuredHands)
  const clear = (a: keyof SeatStyle, b: keyof SeatStyle, minDiff: number, sign: 1 | -1 = 1) => clearlyDifferent(me[a], me[b], bots[a], bots[b], minDiff, sign)
  if (me.pressured >= 5 && (pushClear(0.1, 1) || (pushClear(0.05, 1) && clear('dealIns', 'hands', 0.05)))) {
    traits.push({
      label: '偏進攻型',
      detail: `有人可能聽牌時，你打危險牌的比例是 ${pct(push.me)}（機器人 ${pct(push.bot)}）；放槍率 ${pct(dealIn.me)}，比機器人平均${dealIn.diff >= 0 ? '高' : '低'} ${pp(dealIn.diff)}。`,
    })
  } else if (me.pressured >= 5 && pushClear(0.1, -1)) {
    traits.push({
      label: '偏防守型',
      detail: `有人可能聽牌時，你只有 ${pct(push.me)} 的牌是危險牌（機器人 ${pct(push.bot)}）；放槍率 ${pct(dealIn.me)}（機器人 ${pct(dealIn.bot)}）。`,
    })
  } else if (clear('dealIns', 'hands', 0.08)) {
    traits.push({ label: '放槍偏多', detail: `放槍率 ${pct(dealIn.me)}，比同桌機器人平均高 ${pp(dealIn.diff)}。` })
  } else if (Math.abs(push.diff) >= 0.1 || dealIn.diff >= 0.08) {
    traits.push({
      label: '攻守待觀察',
      detail: `有人可能聽牌時你打危險牌的比例是 ${pct(push.me)}（機器人 ${pct(push.bot)}），放槍率 ${pct(dealIn.me)}（機器人 ${pct(dealIn.bot)}）；不過局數還少，差距可能只是運氣，多打幾局再看。`,
    })
  } else {
    traits.push({ label: '攻守平衡', detail: `有壓力時打危險牌的比例 ${pct(push.me)}，和機器人（${pct(push.bot)}）差不多。` })
  }
  if (
    me.farPushes >= 3 &&
    rate(me.farPushes, me.pressured) >= 0.15 &&
    clearlyDifferent(me.farPushes, me.pressured, bots.farPushes, bots.pressured, 0.05, 1, me.pressuredHands, bots.pressuredHands)
  ) {
    traits.push({
      label: '離聽牌還遠也硬拚',
      detail: `有 ${me.farPushes} 次是自己還差 2 向聽以上、卻打了危險牌；這種時候通常該先防守。`,
    })
  }

  // 吃碰習慣：門清的局數比例要明顯不同（吃碰次數多但差距小時，門清比例差一點也算）
  if (clear('closedHands', 'hands', 0.2, -1) || (calls.diff >= 0.4 && clear('closedHands', 'hands', 0.1, -1))) {
    traits.push({ label: '喜歡吃碰', detail: `平均每局吃碰 ${calls.me.toFixed(1)} 次（機器人 ${calls.bot.toFixed(1)} 次），門清的局只有 ${pct(closed.me)}。` })
  } else if (clear('closedHands', 'hands', 0.2) || (calls.diff <= -0.4 && clear('closedHands', 'hands', 0.1))) {
    traits.push({ label: '門清派', detail: `${pct(closed.me)} 的局維持門清（機器人 ${pct(closed.bot)}），平均每局吃碰 ${calls.me.toFixed(1)} 次。` })
  }

  // 速度與牌型大小（平均台數的變化很大，要多一點樣本）
  const myTai = rate(me.tai, me.wins)
  const botTai = rate(bots.tai, bots.wins)
  if (me.wins >= 5 && bots.wins >= 5) {
    if (myTai - botTai >= 1.5) traits.push({ label: '做大牌', detail: `胡牌平均 ${myTai.toFixed(1)} 台，比機器人（${botTai.toFixed(1)} 台）大。` })
    else if (clear('wins', 'hands', 0.05) && myTai <= botTai) traits.push({ label: '求快', detail: `胡牌率 ${pct(win.me)}（機器人 ${pct(win.bot)}），但平均台數 ${myTai.toFixed(1)} 台不算大。` })
  }
  if (clear('wins', 'hands', 0.08, -1)) traits.push({ label: '胡牌偏少', detail: `胡牌率 ${pct(win.me)}，比同桌機器人平均低 ${pp(win.diff)}。` })

  return { hands, me, bots, traits, lowSample: hands < STABLE_HANDS }
}
