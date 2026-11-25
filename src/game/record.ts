/**
 * 牌譜：一局的完整紀錄，用來重播與復盤。
 *
 * 牌牆由種子決定，摸牌、補花都是自動的，所以只要記下
 *   1. 開局設定（種子、莊家、連莊、圈風、規則）
 *   2. 每一個決定（打牌、吃碰槓胡、過、台數加倍）
 * 就能把整局一步一步重播出來，每一步的狀態都和實際打的時候完全一樣。
 *
 * 牌譜是純 JSON，可以直接存進 localStorage 或傳給後端。
 */
import { applyAction, doubleStakes, startRound } from './round'
import type { RecordStep, RoundConfig, RoundState } from './types'

/** 牌譜格式的版本；格式改變時加一，舊的牌譜才認得出來。 */
export const RECORD_VERSION = 1

export interface RoundRecord {
  version: typeof RECORD_VERSION
  config: RoundConfig
  steps: RecordStep[]
}

/** 取出這一局（打到目前為止）的牌譜。 */
export function recordOf(state: RoundState): RoundRecord {
  return { version: RECORD_VERSION, config: state.config, steps: state.steps }
}

/** 對一個狀態套用一步。 */
export function applyStep(state: RoundState, step: RecordStep): RoundState {
  return step.type === 'action' ? applyAction(state, step.action) : doubleStakes(state, step.by, step.factor)
}

/**
 * 重播整局：回傳每一步之前與之後的狀態。
 * states[0] 是剛發完牌的狀態，states[i + 1] 是做完 steps[i] 之後的狀態。
 * 牌譜不合法（例如被改過）會丟出錯誤，並指出是第幾步。
 */
export function replayRound(record: RoundRecord): RoundState[] {
  if (record.version !== RECORD_VERSION) throw new Error(`不認得的牌譜版本：${record.version}`)
  const states = [startRound(record.config)]
  record.steps.forEach((step, i) => {
    try {
      states.push(applyStep(states[i], step))
    } catch (e) {
      throw new Error(`牌譜第 ${i + 1} 步無法重播：${(e as Error).message}`)
    }
  })
  return states
}

/** 存成文字。 */
export const encodeRecord = (record: RoundRecord): string => JSON.stringify(record)

/** 從文字讀回牌譜（只檢查基本格式；內容合不合法要重播才知道）。 */
export function decodeRecord(text: string): RoundRecord {
  const data = JSON.parse(text) as Partial<RoundRecord> | null
  if (!data || typeof data !== 'object' || !data.config || !Array.isArray(data.steps)) throw new Error('牌譜格式不正確')
  if (data.version !== RECORD_VERSION) throw new Error(`不認得的牌譜版本：${data.version}`)
  return data as RoundRecord
}
