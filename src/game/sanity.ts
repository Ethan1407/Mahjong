/**
 * 對局的合理性檢查：模擬大量牌局時，每一局結束後檢查有沒有「不可能發生」的結果。
 * 回傳問題清單（空陣列 = 沒問題）。測試與 `npm run simulate -- --check` 共用。
 *
 *   - 牌數守恆：手牌 + 副露 + 花 + 牌河（沒被拿走的）+ 牌牆 = 144 張，每種牌不超過 4 張
 *   - 手牌張數：暗手 + 副露 = 16 張（胡的人 17 張）
 *   - 胡牌：胡的人真的胡了、台數等於各項加總、台數在合理範圍
 *   - 付款：四家輸贏加起來是 0，放槍只有放槍的人付錢、自摸三家付
 */
import { TILE_KINDS, isFlower, isWinningHand, toCounts, winOptionsOf } from '../engine'
import type { RoundState } from './types'

/** 一手牌最多幾台才算合理（天胡 + 大四喜 + 字一色… 都疊上去也到不了）。 */
const MAX_REASONABLE_TAI = 120

export function checkRound(s: RoundState): string[] {
  const problems: string[] = []
  const fail = (msg: string) => problems.push(msg)

  // 牌數守恆
  let total = s.wall.remaining
  const kinds = new Array(TILE_KINDS).fill(0)
  const flowers = new Set<number>()
  s.players.forEach((p, seat) => {
    const meldTiles = p.melds.flatMap((m) => m.tiles)
    const riverLeft = p.river.filter((r) => !r.claimed).map((r) => r.tile)
    total += p.hand.length + meldTiles.length + p.flowers.length + riverLeft.length
    for (const t of [...p.hand, ...meldTiles, ...riverLeft]) {
      if (isFlower(t)) fail(`座位 ${seat} 的手牌、副露或牌河裡有花牌 ${t}`)
      else kinds[t]++
    }
    for (const f of p.flowers) {
      if (!isFlower(f)) fail(`座位 ${seat} 的花牌區有非花牌 ${f}`)
      if (flowers.has(f)) fail(`花牌 ${f} 出現兩次`)
      flowers.add(f)
    }
    for (const m of p.melds) {
      const want = m.type === 'chow' || m.type === 'pung' ? 3 : 4
      if (m.tiles.length !== want) fail(`座位 ${seat} 的${m.type}有 ${m.tiles.length} 張`)
      if (m.type === 'chow') {
        const [a, b, c] = [...m.tiles].sort((x, y) => x - y)
        if (!(a < 27 && b === a + 1 && c === a + 2 && Math.floor(a / 9) === Math.floor(c / 9))) fail(`座位 ${seat} 的吃不是順子：${m.tiles}`)
      } else if (new Set(m.tiles).size !== 1) fail(`座位 ${seat} 的${m.type}不是同一種牌：${m.tiles}`)
    }
  })
  if (total !== 144) fail(`牌數不守恆：算到 ${total} 張`)
  kinds.forEach((n, t) => n > 4 && fail(`牌 ${t} 出現 ${n} 張`))

  if (s.phase !== 'ended' || !s.result) return problems

  // 手牌張數
  const winner = s.result.type === 'win' ? s.result.winner : -1
  // 八仙過海、七搶一是用花牌胡的，胡的人手上可能只有 16 張
  const flowerWin = s.result.type === 'win' && (s.result.score.pattern === 'eightFlowers' || s.result.score.pattern === 'sevenRobOne')
  s.players.forEach((p, seat) => {
    const n = p.hand.length + p.melds.length * 3
    const want = seat === winner && !flowerWin ? 17 : 16
    // 流局、花牌胡時，輪到的人可能剛摸牌（17 張）或剛打完（16 張）
    const either = (s.result!.type === 'exhaustive' || flowerWin) && (n === 16 || n === 17)
    if (n !== want && !either) fail(`座位 ${seat} 有 ${n} 張（應該 ${want} 張）`)
  })

  if (s.result.type === 'win') {
    const { score, payments, discarder, selfDrawn } = s.result
    const p = s.players[winner]
    const special = score.pattern === 'eightFlowers' || score.pattern === 'sevenRobOne'
    if (!score.valid) fail('胡牌但台數計算回傳不合法')
    if (!special && !isWinningHand(toCounts(p.hand), p.melds.length, winOptionsOf(s.rules))) fail(`座位 ${winner} 胡牌但手牌沒有胡：${p.hand}`)
    const sum = score.items.reduce((a, b) => a + b.tai, 0)
    if (sum !== score.tai) fail(`台數 ${score.tai} 不等於各項加總 ${sum}`)
    if (score.tai < 0 || score.tai > MAX_REASONABLE_TAI) fail(`台數不合理：${score.tai}`)
    if (score.items.some((i) => i.tai <= 0)) fail(`有 0 台或負台的項目：${score.items.map((i) => i.name)}`)
    if (new Set(score.items.map((i) => i.name)).size !== score.items.length) fail(`同一台型算了兩次：${score.items.map((i) => i.name)}`)
    const deltaSum = payments.deltas.reduce((a, b) => a + b, 0)
    if (deltaSum !== 0) fail(`輸贏加總不是 0：${payments.deltas}`)
    if (payments.deltas[winner] <= 0) fail('胡的人沒有贏錢')
    const payers = payments.payments.map((x) => x.payer)
    if (selfDrawn && payers.length !== 3) fail(`自摸應該三家付，實際 ${payers.length} 家`)
    if (!selfDrawn && discarder !== null && (payers.length !== 1 || payers[0] !== discarder)) fail('放槍應該只有放槍的人付')
    if (discarder === winner) fail('自己放槍給自己')
  }
  return problems
}
