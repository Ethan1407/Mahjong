/**
 * 日麻胡牌機率模擬的校準（四麻、三麻都做）。
 *
 *   npm run calibrate:riichi -- hazard [局數]
 *     機器人對打，統計「座位 0 打了第 k 張牌之後、下一次打牌之前，被別人和走」的機率（還沒結束的前提下），
 *     分成「當時有對手立直」和「沒有」兩組。結果填進 src/riichi/odds.ts 的 OTHERS_WIN 表。
 *
 *   npm run calibrate:riichi -- check [局數] [對手打出你要的牌的機率，可用逗號列多個]
 *     座位 0 每打三張牌記一次模擬預測的和了率，和這一局最後有沒有和比較（Brier 分數越低越準）。
 */
import { createRng } from '../src/engine'
import {
  applyRiichiAction,
  getRiichiView,
  riichiBot,
  riichiSeatsToAct,
  SANMA_RULES,
  simulateRiichiOdds,
  startRiichiRound,
  type RBot,
  type RiichiRules,
  type RRoundState,
} from '../src/riichi'

const mode = process.argv[2] ?? 'hazard'
const games = Number(process.argv[3] ?? 600)
const factors = (process.argv[4] ?? '0.3,0.5,0.7,1').split(',').map(Number)
const MAX_TURN = 20

const VARIANTS: { name: string; rules: Partial<RiichiRules>; players: number }[] = [
  { name: '四麻', rules: {}, players: 4 },
  { name: '三麻', rules: SANMA_RULES, players: 3 },
]

function startFor(g: number, players: number, rules: Partial<RiichiRules>): RRoundState {
  const scores = new Array(players).fill(players === 3 ? 35000 : 25000)
  return startRiichiRound({ seed: 9000 + g, dealer: g % players, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores, rules })
}

function hazard() {
  for (const v of VARIANTS) {
    const bots: RBot[] = new Array(v.players).fill(riichiBot('normal'))
    const rng = createRng(3)
    // [有沒有對手立直][第幾張] 的曝險次數與被和走次數
    const exposure = [new Array(MAX_TURN + 1).fill(0), new Array(MAX_TURN + 1).fill(0)]
    const events = [new Array(MAX_TURN + 1).fill(0), new Array(MAX_TURN + 1).fill(0)]
    for (let g = 0; g < games; g++) {
      let s = startFor(g, v.players, v.rules)
      let d = 0
      let riichiAt = 0
      while (s.phase !== 'ended') {
        for (const seat of riichiSeatsToAct(s)) {
          if (!riichiSeatsToAct(s).includes(seat)) continue
          s = applyRiichiAction(s, bots[seat](getRiichiView(s, seat), rng))
        }
        const now = s.players[0].discards
        if (now !== d && now <= MAX_TURN) {
          d = now
          riichiAt = s.players.some((p, i) => i !== 0 && p.riichi > 0) ? 1 : 0
          exposure[riichiAt][d]++
        }
      }
      const r = s.result!
      if (d > 0 && d <= MAX_TURN && r.type === 'agari' && !r.wins.some((w) => w.winner === 0)) events[riichiAt][d]++
    }
    for (const k of [0, 1]) {
      const rates = exposure[k].map((e, i) => (e > 0 ? events[k][i] / e : 0))
      console.log(`${v.name}・${k ? '有對手立直' : '沒有對手立直'}：`)
      console.log('  ' + rates.map((x) => x.toFixed(3)).join(', '))
      console.log('  樣本 ' + exposure[k].join(', '))
    }
  }
}

function check() {
  const TRIALS = 150
  const BUCKETS = [0, 0.2, 0.4, 0.6, 1.01]
  for (const v of VARIANTS) {
    const bots: RBot[] = new Array(v.players).fill(riichiBot('normal'))
    const rng = createRng(5)
    const samples: { pred: number[]; won: boolean }[] = []
    for (let g = 0; g < games; g++) {
      let s = startFor(g, v.players, v.rules)
      const preds: number[][] = []
      while (s.phase !== 'ended') {
        for (const seat of riichiSeatsToAct(s)) {
          if (!riichiSeatsToAct(s).includes(seat)) continue
          const view = getRiichiView(s, seat)
          const action = bots[seat](view, rng)
          if (seat === 0 && action.type === 'discard' && s.players[0].riichi === 0 && s.players[0].discards % 3 === 0) {
            const kind = action.tile
            preds.push(factors.map((f) => simulateRiichiOdds(view, [kind], { trials: TRIALS, seed: g, ronFactor: f })[0].winRate))
          }
          s = applyRiichiAction(s, action)
        }
      }
      const r = s.result!
      const won = r.type === 'agari' && r.wins.some((w) => w.winner === 0)
      for (const pred of preds) samples.push({ pred, won })
    }
    const actual = samples.filter((x) => x.won).length / samples.length
    console.log(`\n${v.name}：樣本 ${samples.length} 筆，實際和了率 ${(actual * 100).toFixed(1)}%，全部猜同一個數字的 Brier = ${(actual * (1 - actual)).toFixed(4)}`)
    factors.forEach((f, i) => {
      const mean = samples.reduce((a, x) => a + x.pred[i], 0) / samples.length
      const brier = samples.reduce((a, x) => a + (x.pred[i] - (x.won ? 1 : 0)) ** 2, 0) / samples.length
      console.log(`  打出機率 ${f}：平均預測 ${(mean * 100).toFixed(1)}%，Brier ${brier.toFixed(4)}`)
      BUCKETS.slice(0, -1).forEach((lo, k) => {
        const hi = BUCKETS[k + 1]
        const b = samples.filter((x) => x.pred[i] >= lo && x.pred[i] < hi)
        if (b.length === 0) return
        const p = b.reduce((a, x) => a + x.pred[i], 0) / b.length
        const w = b.filter((x) => x.won).length / b.length
        console.log(`    ${lo}–${Math.min(1, hi)}：預測 ${(p * 100).toFixed(0)}% 實際 ${(w * 100).toFixed(0)}%（${b.length} 筆）`)
      })
    })
  }
}

if (mode === 'hazard') hazard()
else check()
