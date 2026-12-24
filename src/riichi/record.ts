/**
 * 日麻的牌譜：開局設定 + 每一步的決定。牌山由種子決定，所以能一步一步重播出和實際一樣的局面。
 * 和台麻的牌譜（game/record.ts）分開，用 variant 區分。三麻也是 'riichi'，人數記在 config.rules.players。
 */
import { playersOf } from './rules'
import { applyRiichiAction, startRiichiRound, type RAction, type RRoundConfig, type RRoundState } from './round'

export const RIICHI_RECORD_VERSION = 1

export interface RRoundRecord {
  variant: 'riichi'
  version: typeof RIICHI_RECORD_VERSION
  config: RRoundConfig
  steps: RAction[]
}

export function riichiRecordOf(s: RRoundState): RRoundRecord {
  return { variant: 'riichi', version: RIICHI_RECORD_VERSION, config: s.config, steps: s.steps }
}

/** states[0] 是發完牌（莊家摸了第一張）的狀態，states[i + 1] 是做完 steps[i] 之後的狀態。 */
export function replayRiichiRound(record: RRoundRecord): RRoundState[] {
  if (record.variant !== 'riichi' || record.version !== RIICHI_RECORD_VERSION) throw new Error('不認得的日麻牌譜')
  const states = [startRiichiRound(record.config)]
  record.steps.forEach((a, i) => {
    try {
      states.push(applyRiichiAction(states[i], a))
    } catch (e) {
      throw new Error(`牌譜第 ${i + 1} 步無法重播：${(e as Error).message}`)
    }
  })
  return states
}

/** 從 JSON 讀回牌譜（只檢查格式；內容合不合法要重播才知道）。 */
export function decodeRiichiRecord(data: unknown): RRoundRecord {
  const r = data as Partial<RRoundRecord> | null
  if (!r || typeof r !== 'object' || r.variant !== 'riichi' || !r.config || !Array.isArray(r.steps)) throw new Error('日麻牌譜格式不正確')
  if (r.version !== RIICHI_RECORD_VERSION) throw new Error(`不認得的牌譜版本：${r.version}`)
  const c = r.config as Partial<RRoundConfig>
  const int = (x: unknown, lo: number, hi: number) => Number.isInteger(x) && (x as number) >= lo && (x as number) <= hi
  const rulesOk = c.rules === undefined || (typeof c.rules === 'object' && c.rules !== null && (c.rules.players === undefined || c.rules.players === 3 || c.rules.players === 4))
  if (!rulesOk) throw new Error('日麻牌譜的開局設定不正確')
  const n = playersOf(c.rules)
  const ok =
    int(c.seed, 0, 2 ** 32) &&
    int(c.dealer, 0, n - 1) &&
    int(c.roundWind, 0, 3) &&
    int(c.handIndex, 0, n - 1) &&
    int(c.honba, 0, 100) &&
    int(c.kyoutaku, 0, 100) &&
    Array.isArray(c.scores) &&
    c.scores.length === n &&
    c.scores.every((x) => int(x, -1_000_000, 1_000_000)) &&
    (c.wallTiles === undefined || (Array.isArray(c.wallTiles) && c.wallTiles.length === (n === 3 ? 108 : 136) && c.wallTiles.every((t) => int(t, 0, 36))))
  if (!ok) throw new Error('日麻牌譜的開局設定不正確')
  return r as RRoundRecord
}
