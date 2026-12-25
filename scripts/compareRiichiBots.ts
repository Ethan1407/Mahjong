/**
 * 比較兩種日麻機器人誰強（配對比較）：同一副牌、同一個座位，分別讓 A 和 B 打，其他家都是困難機器人；
 * 兩者的點數差扣掉了牌運。用 worker_threads 平行打。
 *
 *   npm run compare:riichi -- --a hard --b hard-v1 --hands 8000
 *   npm run compare:riichi -- --a hard --b hard-v1 --players 3
 *   npm run compare:riichi -- --a hard --b hard-v1 --others hard-v1   # 其他家改用 hard-v1
 *
 * 機器人名稱：easy、normal、hard（目前的困難）、hard-v1（第一版的困難機器人）、learned，
 * 以及 hard-no-<改進名稱>（只關掉一項改進，看那一項的貢獻）、hard-v1+<改進>+<改進>（第一版只開這幾項）、hard+<改進>（目前的困難再加開這幾項）；改進名稱見 HARD_TWEAK_NAMES。
 */
import { cpus } from 'node:os'
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads'
import { createRng } from '../src/engine'
import {
  HARD_TWEAKS,
  HARD_V1_TWEAKS,
  SANMA_RULES,
  playOutRiichiRound,
  riichiBot,
  riichiHardBot,
  riichiLearnedBot,
  riichiLearnedWeights,
  startRiichiRound,
  type HardTweaks,
  type RBot,
} from '../src/riichi'

const args = process.argv.slice(2)
const str = (name: string, fallback: string) => {
  const i = args.indexOf(`--${name}`)
  return i >= 0 ? args[i + 1] : fallback
}
type Setup = { players: 3 | 4; a: string; b: string; others: string }
const setup: Setup = isMainThread
  ? { players: str('players', '4') === '3' ? 3 : 4, a: str('a', 'hard'), b: str('b', 'hard-v1'), others: str('others', 'hard') }
  : (workerData as Setup)
const HANDS = Number(str('hands', '4000'))
const THREADS = Math.max(1, Number(str('threads', String(Math.min(14, cpus().length - 2)))))
const BASE = Number(str('seed', '5000000'))

function botByName(name: string): RBot {
  if (name === 'easy' || name === 'normal' || name === 'hard') return riichiBot(name)
  if (name === 'hard-v1') return riichiHardBot(HARD_V1_TWEAKS)
  if (name === 'learned') return riichiLearnedBot(riichiLearnedWeights(setup.players))
  if (name.startsWith('hard+')) {
    const on = name.slice(5).split('+')
    for (const k of on) if (!(k in HARD_TWEAKS)) throw new Error(`不認得的改進：${k}`)
    return riichiHardBot({ ...HARD_TWEAKS, ...Object.fromEntries(on.map((k) => [k, true])) } as HardTweaks)
  }
  if (name.startsWith('hard-v1+')) {
    const on = name.slice(8).split('+')
    for (const k of on) if (!(k in HARD_TWEAKS)) throw new Error(`不認得的改進：${k}`)
    return riichiHardBot({ ...HARD_V1_TWEAKS, ...Object.fromEntries(on.map((k) => [k, true])) } as HardTweaks)
  }
  const m = /^hard-no-(\w+)$/.exec(name)
  if (m && m[1] in HARD_TWEAKS) return riichiHardBot({ ...HARD_TWEAKS, [m[1]]: false } as HardTweaks)
  throw new Error(`不認得的機器人：${name}`)
}

/** 一局的結果（seat 的點數增減、有沒有和、有沒有放銃、和了點數）。 */
type Outcome = { delta: number; win: boolean; dealIn: boolean; winPoints: number; dealInPoints: number }

function playHand(me: RBot, others: RBot, seat: number, seed: number): Outcome {
  const n = setup.players
  const s = startRiichiRound({
    seed,
    dealer: Math.floor(seed / 7) % n,
    roundWind: 0,
    handIndex: 0,
    honba: 0,
    kyoutaku: 0,
    scores: new Array(n).fill(n === 3 ? 35000 : 25000),
    rules: n === 3 ? SANMA_RULES : {},
  })
  const bots = Array.from({ length: n }, (_, k) => (k === seat ? me : others))
  const end = playOutRiichiRound(s, bots, createRng(seed ^ 0x5eed))
  const r = end.result!
  const delta = r.deltas[seat]
  const win = r.type === 'agari' && r.wins.some((w) => w.winner === seat)
  const dealIn = r.type === 'agari' && r.wins.some((w) => w.loser === seat)
  return { delta, win, dealIn, winPoints: win ? delta : 0, dealInPoints: dealIn ? -delta : 0 }
}

type Pair = { a: Outcome; b: Outcome }
type Job = { id: number; seeds: number[] }

if (!isMainThread) {
  const a = botByName(setup.a)
  const b = botByName(setup.b)
  const others = botByName(setup.others)
  parentPort!.on('message', (job: Job) => {
    const pairs: Pair[] = job.seeds.map((seed, i) => {
      const seat = (job.id * 31 + i) % setup.players
      return { a: playHand(a, others, seat, seed), b: playHand(b, others, seat, seed) }
    })
    parentPort!.postMessage({ id: job.id, pairs })
  })
}

async function run(): Promise<Pair[]> {
  const CHUNK = 25
  const jobs: Job[] = []
  for (let o = 0; o < HANDS; o += CHUNK) jobs.push({ id: jobs.length, seeds: Array.from({ length: Math.min(CHUNK, HANDS - o) }, (_, i) => BASE + (o + i) * 7919) })
  const pool = Array.from({ length: THREADS }, () => new Worker(new URL(import.meta.url), { workerData: setup }))
  const out: Pair[][] = []
  let next = 0
  let done = 0
  try {
    return await new Promise((resolve, reject) => {
      for (const wk of pool) {
        wk.on('error', reject)
        wk.on('message', ({ id, pairs }: { id: number; pairs: Pair[] }) => {
          out[id] = pairs
          if (++done === jobs.length) resolve(out.flat())
          else if (next < jobs.length) wk.postMessage(jobs[next++])
        })
        if (next < jobs.length) wk.postMessage(jobs[next++])
      }
    })
  } finally {
    pool.forEach((wk) => wk.terminate())
  }
}

const mean = (xs: number[]) => xs.reduce((x, y) => x + y, 0) / Math.max(1, xs.length)
const se = (xs: number[]) => {
  const m = mean(xs)
  return Math.sqrt(xs.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, xs.length - 1) / Math.max(1, xs.length))
}
const pct = (x: number) => `${(x * 100).toFixed(1)}%`

function stats(label: string, os: Outcome[]) {
  const wins = os.filter((o) => o.win)
  const deals = os.filter((o) => o.dealIn)
  console.log(
    `  ${label.padEnd(14)} 每局 ${mean(os.map((o) => o.delta)).toFixed(0).padStart(5)} 點　和了率 ${pct(wins.length / os.length)}（平均 ${mean(wins.map((o) => o.winPoints)).toFixed(0)}）　放銃率 ${pct(deals.length / os.length)}（平均 ${mean(deals.map((o) => o.dealInPoints)).toFixed(0)}）`,
  )
}

if (isMainThread) {
  const t0 = performance.now()
  run()
    .then((pairs) => {
      const diffs = pairs.map((p) => p.a.delta - p.b.delta)
      const m = mean(diffs)
      const ci = 2 * se(diffs)
      const verdict = Math.abs(m) < ci ? '差距在誤差範圍內' : m > 0 ? `${setup.a} 比較強` : `${setup.b} 比較強`
      console.log(`${setup.players === 3 ? '三麻' : '四麻'}：${setup.a} 對 ${setup.b}（其他家 ${setup.others}），${pairs.length} 局，${((performance.now() - t0) / 1000).toFixed(0)} 秒`)
      stats(setup.a, pairs.map((p) => p.a))
      stats(setup.b, pairs.map((p) => p.b))
      console.log(`  差距：每局 ${m.toFixed(0)} 點（±${ci.toFixed(0)}，95% 信賴區間）→ ${verdict}`)
    })
    .catch((e) => {
      console.error(e)
      process.exitCode = 1
    })
}
