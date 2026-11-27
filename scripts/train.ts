/**
 * 讓機器人透過自我對打學出牌權重（交叉熵方法），再和規則引擎（困難機器人）比誰強。
 *
 *   npm run train                          # 預設：12 代、每代 12 組權重、每組打 80 局
 *   npm run train -- --gens 20 --pop 16 --hands 120
 *   npm run train -- --eval 1000           # 不訓練，只用 learned.json 的權重和困難機器人比 1000 局
 *
 * 比較方法（配對比較）：同一副牌、同一個座位，分別讓「學習機器人」和「困難機器人」打，
 * 其他三家都是困難機器人；兩者的得分差扣掉了牌運，比直接看勝率準很多。
 * 訓練用的牌局和最後評估用的牌局種子不同，避免「背答案」。
 */
import { writeFileSync } from 'node:fs'
import { HARD_LIKE, LEARNED_WEIGHTS, WEIGHT_KEYS, brainFor, learnedBrain, type Brain, type LearnedWeights } from '../src/ai'
import { createRng } from '../src/engine'
import { applyAction, getView, seatsToAct, startRound } from '../src/game'

const args = process.argv.slice(2)
const opt = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? Number(args[i + 1]) : fallback
}
const GENS = opt('gens', 12)
const POP = opt('pop', 12)
const HANDS = opt('hands', 80)
const ELITE = Math.max(2, Math.round(POP / 4))
const EVAL = opt('eval', 0)

const hard = brainFor('hard')

/** 打一局：`me` 坐在 seat，其他三家是困難機器人。回傳 seat 的輸贏。 */
function playHand(me: Brain, seat: number, seed: number): number {
  let s = startRound({ seed, dealer: seed % 4, dealerStreak: 0, roundWind: 0 })
  const rng = createRng(seed ^ 0x5eed)
  const brains = [0, 1, 2, 3].map((k) => (k === seat ? me : hard))
  for (let step = 0; step < 5000 && s.phase !== 'ended'; step++) {
    for (const k of seatsToAct(s)) {
      if (s.phase === 'ended') break
      s = applyAction(s, brains[k](getView(s, k), rng).action)
    }
  }
  return s.result?.type === 'win' ? s.result.payments.deltas[seat] : 0
}

/** 配對比較：每局 learned 和 hard 各打一次（同牌同座位），回傳每局得分差。 */
function pairedDiffs(w: LearnedWeights, seeds: number[]): number[] {
  const me = learnedBrain(w)
  return seeds.map((seed, i) => {
    const seat = i % 4
    return playHand(me, seat, seed) - playHand(hard, seat, seed)
  })
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)
const stderr = (xs: number[]) => {
  const m = mean(xs)
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length))
}

function report(label: string, diffs: number[]) {
  const m = mean(diffs)
  const se = stderr(diffs)
  const verdict = Math.abs(m) < 2 * se ? '差距在誤差範圍內（不能說誰比較強）' : m > 0 ? '學習機器人比較強' : '困難機器人比較強'
  console.log(`${label}：每局平均多贏 ${m.toFixed(1)} 分（±${(2 * se).toFixed(1)}，95% 信賴區間），${diffs.length} 局 → ${verdict}`)
}

const seedsFrom = (base: number, n: number) => Array.from({ length: n }, (_, i) => base + i * 7919)
/** 評估用的種子（訓練時不會用到）。 */
const EVAL_BASE = 9_000_000

if (EVAL > 0) {
  console.log('目前的權重：', LEARNED_WEIGHTS)
  report('learned.json 對困難機器人', pairedDiffs(LEARNED_WEIGHTS, seedsFrom(EVAL_BASE, EVAL)))
  process.exit(0)
}

// ─── 交叉熵方法 ───
const SIGMA: LearnedWeights = {
  riskCalm: 15,
  riskPushing: 30,
  riskFolding: 150,
  pressure: 0.1,
  valueHonorPair: 3,
  flushOff: 3,
  isolatedHonor: 2,
  terminal: 1.5,
  dealerRisk: 20,
}
const LIMITS: Partial<Record<keyof LearnedWeights, [number, number]>> = {
  riskCalm: [0, 500],
  riskPushing: [0, 1000],
  riskFolding: [0, 3000],
  pressure: [0.1, 0.95],
  dealerRisk: [0, 500],
}

let mu = { ...HARD_LIKE }
let sigma = { ...SIGMA }
const rng = createRng(20261127)
const gauss = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng())
const clamp = (k: keyof LearnedWeights, v: number) => {
  const l = LIMITS[k]
  return l ? Math.min(l[1], Math.max(l[0], v)) : v
}

console.log(`══════ 自我對打訓練：${GENS} 代 × ${POP} 組 × ${HANDS} 局（每局打兩次做配對比較）══════`)
const t0 = performance.now()
for (let g = 0; g < GENS; g++) {
  // 同一代的所有候選打同一批牌（common random numbers），比較才公平；每一代換一批
  const seeds = seedsFrom(1000 + g * 100_000, HANDS)
  const pop: LearnedWeights[] = [{ ...mu }]
  while (pop.length < POP) {
    const w = { ...mu }
    for (const k of WEIGHT_KEYS) w[k] = clamp(k, mu[k] + sigma[k] * gauss())
    pop.push(w)
  }
  const scored = pop.map((w) => ({ w, fit: mean(pairedDiffs(w, seeds)) })).sort((a, b) => b.fit - a.fit)
  const elite = scored.slice(0, ELITE)
  const next = { ...mu }
  for (const k of WEIGHT_KEYS) {
    const m = mean(elite.map((e) => e.w[k]))
    const sd = Math.sqrt(mean(elite.map((e) => (e.w[k] - m) ** 2)))
    next[k] = clamp(k, m)
    // 平滑更新，並保留最小的探索幅度
    sigma[k] = Math.max(SIGMA[k] * 0.15, 0.5 * sigma[k] + 0.5 * sd)
  }
  mu = next
  const sec = ((performance.now() - t0) / 1000).toFixed(0)
  console.log(`第 ${g + 1} 代：最好 ${elite[0].fit.toFixed(1)}、前 ${ELITE} 名平均 ${mean(elite.map((e) => e.fit)).toFixed(1)} 分/局（${sec} 秒）`)
}

const rounded = Object.fromEntries(WEIGHT_KEYS.map((k) => [k, Math.round(mu[k] * 100) / 100])) as unknown as LearnedWeights
console.log('學到的權重：', rounded)
const evalN = Math.max(400, HANDS * 4)
const diffs = pairedDiffs(rounded, seedsFrom(EVAL_BASE, evalN))
report('評估（沒看過的牌局）', diffs)
writeFileSync(
  'src/ai/learned.json',
  JSON.stringify(
    {
      note: '由 npm run train 產生',
      trainedAt: new Date().toISOString().slice(0, 10),
      settings: { gens: GENS, pop: POP, hands: HANDS },
      evaluation: { hands: evalN, meanDiffPerHand: Math.round(mean(diffs) * 10) / 10, ci95: Math.round(2 * stderr(diffs) * 10) / 10 },
      weights: rounded,
    },
    null,
    2,
  ) + '\n',
)
console.log('已寫入 src/ai/learned.json')
