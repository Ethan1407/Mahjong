/**
 * 最近幾局的牌譜：存在這台裝置的瀏覽器（localStorage），個人中心可以打開來復盤。
 * 一局的牌譜只有開局設定和每一步的決定，大約幾 KB。
 */
import type { Severity } from './analysis/review'
import type { RoundRecord } from './game'

/** 保留最近幾局。 */
export const REPLAY_LIMIT = 20

export interface SavedReplay {
  /** `${將的種子}:${第幾局}`，同一局只存一次。 */
  id: string
  at: number
  /** 例如「東風南局」。 */
  roundLabel: string
  /** 結果的一句話，例如「你 自摸，牌型 5 台…」。 */
  resultText: string
  /** 這一局你是不是莊家。 */
  dealer: boolean
  /** 各級失誤的次數（列表上顯示用）。 */
  counts: Record<Severity, number>
  record: RoundRecord
}

const KEY = 'mahjong.replays'

export function loadReplays(): SavedReplay[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(saved) ? (saved as SavedReplay[]).filter((r) => r && r.record && Array.isArray(r.record.steps)) : []
  } catch {
    return []
  }
}

/** 存一局（新的在前面）；同一局再存一次會取代舊的。 */
export function saveReplay(r: SavedReplay): SavedReplay[] {
  const list = [r, ...loadReplays().filter((x) => x.id !== r.id)].slice(0, REPLAY_LIMIT)
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // 無痕模式或空間不夠時無法儲存，忽略即可
  }
  return list
}

export function clearReplays() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // 忽略
  }
}
