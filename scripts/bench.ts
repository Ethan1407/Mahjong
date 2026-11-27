/**
 * 效能比較：16 張的拆法組合比 13 張多很多，直接遞迴可能很慢。
 * 這裡比較「整手直接遞迴」和「分花色 + 快取」的胡牌判定，以及常用分析函式的速度。
 *
 *   npm run bench
 */
import { analyzeDiscards, createRng, isStandardWin, shanten, waits } from '../src/engine'
import { naiveIsStandardWin, nearWinningHand } from '../src/engine/__tests__/reference'

const rng = createRng(1)
const hands17 = Array.from({ length: 3000 }, () => nearWinningHand(rng, 5, Math.floor(rng() * 3)))
const hands16 = hands17.map((c) => {
  const d = [...c]
  d[d.findIndex((n) => n > 0)]--
  return d
})

function time(label: string, fn: () => void, repeat = 1) {
  fn() // 暖身（快取、JIT）
  const t0 = performance.now()
  for (let i = 0; i < repeat; i++) fn()
  const ms = (performance.now() - t0) / repeat
  console.log(`${label.padEnd(20, '　')} ${ms.toFixed(1).padStart(8)} 毫秒`)
  return ms
}

console.log(`══════ 效能比較（${hands17.length} 手隨機 17 張的牌）══════`)
const naive = time('胡牌判定：整手直接遞迴', () => hands17.forEach(naiveIsStandardWin), 5)
const fast = time('胡牌判定：分花色 + 快取', () => hands17.forEach(isStandardWin), 5)
console.log(`　→ 快 ${(naive / fast).toFixed(1)} 倍`)
time('聽牌（每手試 34 種牌）', () => hands16.forEach((c) => waits(c, 0)))
time('向聽數', () => hands16.forEach((c) => shanten(c, 0)), 5)
time('打牌分析（每張牌的向聽數與進張）', () => hands17.slice(0, 500).forEach((c) => analyzeDiscards(c, 0)))
console.log('（打牌分析只跑前 500 手）')
