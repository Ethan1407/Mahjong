/**
 * 日麻機器人的自我對打學習（交叉熵方法），再和困難機器人比誰強。四麻、三麻分開訓練。
 *
 *   npm run train:riichi                               # 四麻，預設 8 代、每代 12 組權重、每組打 600 局
 *   npm run train:riichi -- --players 3                # 三麻
 *   npm run train:riichi -- --gens 15 --pop 16 --hands 1000 --threads 8
 *   npm run train:riichi -- --players 3 --eval 2000    # 不訓練，只用 learned.json 的權重和困難機器人比 2000 局
 *
 * 比較方法和台麻（scripts/train.ts）一樣是配對比較：同一副牌、同一個座位，分別讓學習機器人和
 * 困難機器人打，其他家都是困難機器人；兩者的點數差扣掉了牌運。訓練和評估的牌局種子不同。
 * 分數是一局的點數增減（含立直棒、本場），不算順位馬。
 *
 * 一局的點數差很大（標準差約五、六千點），候選權重之間的真正差距只有幾百點，
 * 所以每組要打幾百局才分得出來；用 worker_threads 平行打（--threads，預設 CPU 數減 2）。
 * 評估（沒看過的牌局）沒有比困難機器人強，就不寫入 learned.json（--force 照樣寫入）。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import {
  Worker,
  isMainThread,
  parentPort,
  workerData,
} from "node:worker_threads";
import { createRng } from "../src/engine";
import {
  RIICHI_HARD_LIKE,
  RIICHI_WEIGHT_KEYS,
  SANMA_RULES,
  playOutRiichiRound,
  riichiBot,
  riichiLearnedBot,
  riichiLearnedWeights,
  startRiichiRound,
  type RBot,
  type RiichiLearnedWeights,
} from "../src/riichi";

const args = process.argv.slice(2);
const opt = (name: string, fallback: number) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
};
const PLAYERS: 3 | 4 = isMainThread
  ? opt("players", 4) === 3
    ? 3
    : 4
  : (workerData as { players: 3 | 4 }).players;
const GENS = opt("gens", 8);
const POP = opt("pop", 12);
const HANDS = opt("hands", 600);
const THREADS = Math.max(1, opt("threads", Math.min(14, cpus().length - 2)));
const ELITE = Math.max(2, Math.round(POP / 4));
const EVAL = opt("eval", 0);
const NAME = PLAYERS === 3 ? "三麻" : "四麻";
const KEY = PLAYERS === 3 ? "three" : "four";
const JSON_PATH = "src/riichi/learned.json";

const hard = riichiBot("hard");

/** 打一局：`me` 坐在 seat，其他家是困難機器人。回傳 seat 的點數增減。 */
function playHand(me: RBot, seat: number, seed: number): number {
  const s = startRiichiRound({
    seed,
    dealer: seed % PLAYERS,
    roundWind: 0,
    handIndex: 0,
    honba: 0,
    kyoutaku: 0,
    scores: new Array(PLAYERS).fill(PLAYERS === 3 ? 35000 : 25000),
    rules: PLAYERS === 3 ? SANMA_RULES : {},
  });
  const bots = Array.from({ length: PLAYERS }, (_, k) =>
    k === seat ? me : hard,
  );
  const end = playOutRiichiRound(s, bots, createRng(seed ^ 0x5eed));
  return end.result?.deltas[seat] ?? 0;
}

/** 配對比較：每局學習機器人和困難機器人各打一次（同牌同座位），回傳每局點數差。 */
function pairedDiffs(w: RiichiLearnedWeights, seeds: number[]): number[] {
  const me = riichiLearnedBot(w);
  return seeds.map(
    (seed, i) =>
      playHand(me, i % PLAYERS, seed) - playHand(hard, i % PLAYERS, seed),
  );
}

// ─── 平行：worker 收到 { id, w, seeds }，回傳每局點數差 ───
type Job = { id: number; w: RiichiLearnedWeights; seeds: number[] };
if (!isMainThread) {
  parentPort!.on("message", (job: Job) =>
    parentPort!.postMessage({
      id: job.id,
      diffs: pairedDiffs(job.w, job.seeds),
    }),
  );
}

let pool: Worker[] = [];
/** 每組權重各打一批牌，切成小份分給 worker，回傳每組的每局點數差（順序和 seeds 一樣）。 */
function evalMany(
  tasks: { w: RiichiLearnedWeights; seeds: number[] }[],
): Promise<number[][]> {
  if (pool.length === 0)
    pool = Array.from(
      { length: THREADS },
      () =>
        new Worker(new URL(import.meta.url), {
          workerData: { players: PLAYERS },
        }),
    );
  const CHUNK = 20;
  const jobs: (Job & { task: number; offset: number })[] = [];
  tasks.forEach((t, task) => {
    for (let o = 0; o < t.seeds.length; o += CHUNK)
      jobs.push({
        id: jobs.length,
        w: t.w,
        seeds: t.seeds.slice(o, o + CHUNK),
        task,
        offset: o,
      });
  });
  const out = tasks.map((t) => new Array<number>(t.seeds.length));
  let next = 0;
  let done = 0;
  return new Promise((resolve, reject) => {
    const feed = (wk: Worker) => {
      if (next < jobs.length) wk.postMessage(jobs[next++]);
    };
    for (const wk of pool) {
      wk.removeAllListeners();
      wk.on("error", reject);
      wk.on("message", ({ id, diffs }: { id: number; diffs: number[] }) => {
        const j = jobs[id];
        diffs.forEach((d, i) => (out[j.task][j.offset + i] = d));
        if (++done === jobs.length) resolve(out);
        else feed(wk);
      });
      feed(wk);
    }
  });
}

const mean = (xs: number[]) =>
  xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const stderr = (xs: number[]) => {
  const m = mean(xs);
  return Math.sqrt(
    xs.reduce((a, b) => a + (b - m) ** 2, 0) /
      Math.max(1, xs.length - 1) /
      Math.max(1, xs.length),
  );
};

function report(label: string, diffs: number[]) {
  const m = mean(diffs);
  const se = stderr(diffs);
  const verdict =
    Math.abs(m) < 2 * se
      ? "差距在誤差範圍內（不能說誰比較強）"
      : m > 0
        ? "學習機器人比較強"
        : "困難機器人比較強";
  console.log(
    `${label}：每局平均多拿 ${m.toFixed(0)} 點（±${(2 * se).toFixed(0)}，95% 信賴區間），${diffs.length} 局 → ${verdict}`,
  );
}

const seedsFrom = (base: number, n: number) =>
  Array.from({ length: n }, (_, i) => base + i * 7919);
/** 評估用的種子（訓練時不會用到）。 */
const EVAL_BASE = 9_000_000;

async function main() {
  if (EVAL > 0) {
    const w = riichiLearnedWeights(PLAYERS);
    console.log(`${NAME}目前的權重：`, w);
    report(
      `learned.json（${NAME}）對困難機器人`,
      (await evalMany([{ w, seeds: seedsFrom(EVAL_BASE, EVAL) }]))[0],
    );
    return;
  }

  // ─── 交叉熵方法 ───
  const SIGMA: RiichiLearnedWeights = {
    riskCalm: 10,
    riskPushing: 30,
    riskFolding: 600,
    pushHan: 1,
    farPushHan: 2,
    doraKeep: 3,
    valueHonorKeep: 2,
    guestHonor: 2,
    terminal: 1.5,
    dealerRisk: 20,
    riichiWall: 6,
  };
  const LIMITS: Partial<Record<keyof RiichiLearnedWeights, [number, number]>> =
    {
      riskCalm: [0, 500],
      riskPushing: [0, 1000],
      riskFolding: [0, 6000],
      pushHan: [0, 13],
      farPushHan: [2, 99],
      dealerRisk: [-200, 500],
      riichiWall: [0, 70],
    };

  // farPushHan 的起點 99 代表「一律棄」，從 8 翻（倍滿）附近開始探索
  let mu: RiichiLearnedWeights = { ...RIICHI_HARD_LIKE, farPushHan: 8 };
  const sigma = { ...SIGMA };
  const rng = createRng(20261224 + PLAYERS);
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
  const clamp = (k: keyof RiichiLearnedWeights, v: number) => {
    const l = LIMITS[k];
    return l ? Math.min(l[1], Math.max(l[0], v)) : v;
  };

  console.log(
    `══════ ${NAME}自我對打訓練：${GENS} 代 × ${POP} 組 × ${HANDS} 局（每局打兩次做配對比較，${THREADS} 個執行緒）══════`,
  );
  const t0 = performance.now();
  for (let g = 0; g < GENS; g++) {
    // 同一代的所有候選打同一批牌，比較才公平；每一代換一批
    const seeds = seedsFrom(1000 + g * 100_000, HANDS);
    const pop: RiichiLearnedWeights[] = [{ ...mu }];
    while (pop.length < POP) {
      const w = { ...mu };
      for (const k of RIICHI_WEIGHT_KEYS)
        w[k] = clamp(k, mu[k] + sigma[k] * gauss());
      pop.push(w);
    }
    const results = await evalMany(pop.map((w) => ({ w, seeds })));
    const scored = pop
      .map((w, i) => ({ w, fit: mean(results[i]) }))
      .sort((a, b) => b.fit - a.fit);
    const elite = scored.slice(0, ELITE);
    const next = { ...mu };
    for (const k of RIICHI_WEIGHT_KEYS) {
      const m = mean(elite.map((e) => e.w[k]));
      const sd = Math.sqrt(mean(elite.map((e) => (e.w[k] - m) ** 2)));
      next[k] = clamp(k, m);
      // 平滑更新，並保留最小的探索幅度
      sigma[k] = Math.max(SIGMA[k] * 0.15, 0.5 * sigma[k] + 0.5 * sd);
    }
    mu = next;
    const sec = ((performance.now() - t0) / 1000).toFixed(0);
    console.log(
      `第 ${g + 1} 代：最好 ${elite[0].fit.toFixed(0)}、前 ${ELITE} 名平均 ${mean(elite.map((e) => e.fit)).toFixed(0)} 點/局（${sec} 秒）`,
    );
  }

  const rounded = Object.fromEntries(
    RIICHI_WEIGHT_KEYS.map((k) => [k, Math.round(mu[k] * 100) / 100]),
  ) as unknown as RiichiLearnedWeights;
  console.log("學到的權重：", rounded);
  const evalN = Math.max(2000, HANDS * 4);
  const diffs = (
    await evalMany([{ w: rounded, seeds: seedsFrom(EVAL_BASE, evalN) }])
  )[0];
  report("評估（沒看過的牌局）", diffs);
  if (mean(diffs) <= 0 && !args.includes("--force")) {
    console.log("沒有比困難機器人強，learned.json 不變（要寫入請加 --force）");
    return;
  }

  const saved = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  saved.note = "由 npm run train:riichi 產生（four 四麻、three 三麻）";
  saved[KEY] = {
    trainedAt: new Date().toISOString().slice(0, 10),
    settings: { gens: GENS, pop: POP, hands: HANDS },
    evaluation: {
      hands: evalN,
      meanDiffPerHand: Math.round(mean(diffs)),
      ci95: Math.round(2 * stderr(diffs)),
    },
    weights: rounded,
  };
  writeFileSync(JSON_PATH, JSON.stringify(saved, null, 2) + "\n");
  console.log(`已寫入 ${JSON_PATH}（${KEY}）`);
}

if (isMainThread) {
  main()
    .catch((e) => {
      console.error(e);
      process.exitCode = 1;
    })
    .finally(() => pool.forEach((wk) => wk.terminate()));
}
