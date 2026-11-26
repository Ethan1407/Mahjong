/**
 * 校準胡牌機率的模擬：讓中等機器人四家對打，座位 0 每打三張牌記一次「模擬預測的胡牌機率」，
 * 再和這一局最後有沒有胡比較。預測得準的話，「預測 30% 的那一組」實際上也該有三成胡牌。
 *
 * 用法：npm run calibrate -- [局數，預設 400] [對手打出你要的牌的機率，可用逗號列多個，預設 0.3,0.5,0.7,1]
 * Brier 分數越低越準；全部猜同一個數字（實際胡牌率）的 Brier 分數會一起列出來比較。
 */
import { createRng } from '../src/engine'
import { applyAction, getView, seatsToAct, startRound } from '../src/game'
import { botFor } from '../src/ai'
import { simulateWinOdds } from '../src/analysis/winOdds'

const games = Number(process.argv[2] ?? 400)
const factors = (process.argv[3] ?? '0.3,0.5,0.7,1').split(',').map(Number)
const TRIALS = 150
const BUCKETS = [0, 0.2, 0.4, 0.6, 1.01]

const bot = botFor('normal')
const rng = createRng(5)
const samples: { pred: number[]; won: boolean }[] = []
for (let g = 0; g < games; g++) {
  let s = startRound({ seed: 5000 + g, dealer: g % 4, dealerStreak: 0, roundWind: 0 })
  const preds: number[][] = []
  while (s.phase !== 'ended') {
    const seat = seatsToAct(s)[0]
    const view = getView(s, seat)
    const action = bot(view, rng)
    if (seat === 0 && action.type === 'discard' && s.players[0].discards % 3 === 0) {
      preds.push(factors.map((f) => simulateWinOdds(view, s.rules, [action.tile], { trials: TRIALS, seed: g, ronFactor: f })[0].winRate))
    }
    s = applyAction(s, action)
  }
  const won = s.result!.type === 'win' && s.result!.winner === 0
  for (const pred of preds) samples.push({ pred, won })
}

const actual = samples.filter((x) => x.won).length / samples.length
console.log(`樣本 ${samples.length} 筆，實際胡牌率 ${(actual * 100).toFixed(1)}%，全部猜 ${(actual * 100).toFixed(1)}% 的 Brier = ${(actual * (1 - actual)).toFixed(4)}`)
factors.forEach((f, i) => {
  const mean = samples.reduce((a, x) => a + x.pred[i], 0) / samples.length
  const brier = samples.reduce((a, x) => a + (x.pred[i] - (x.won ? 1 : 0)) ** 2, 0) / samples.length
  const rows = BUCKETS.slice(0, -1).map((lo, k) => {
    const hi = BUCKETS[k + 1]
    const b = samples.filter((x) => x.pred[i] >= lo && x.pred[i] < hi)
    if (b.length === 0) return `${lo}–${Math.min(1, hi)}：無`
    const p = b.reduce((a, x) => a + x.pred[i], 0) / b.length
    const w = b.filter((x) => x.won).length / b.length
    return `${lo}–${Math.min(1, hi)}：預測 ${(p * 100).toFixed(0)}% 實際 ${(w * 100).toFixed(0)}%（${b.length} 筆）`
  })
  console.log(`\n打出機率 ${f}：平均預測 ${(mean * 100).toFixed(1)}%，Brier ${brier.toFixed(4)}`)
  for (const r of rows) console.log('  ' + r)
})
