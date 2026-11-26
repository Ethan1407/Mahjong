/// <reference lib="webworker" />
/**
 * 在背景執行緒做「含胡牌機率模擬」的完整復盤（每一手都要模擬，大約要一兩秒）。
 * 收到 { id, record, seat }，回傳 { id, review } 或 { id, error }。
 */
import type { RoundRecord } from '../game'
import { reviewRound, type RoundReview } from './review'

export interface ReviewRequest {
  id: number
  record: RoundRecord
  seat: number
}

export type ReviewResponse = { id: number; review: RoundReview } | { id: number; error: string }

self.onmessage = (e: MessageEvent<ReviewRequest>) => {
  const { id, record, seat } = e.data
  let msg: ReviewResponse
  try {
    msg = { id, review: reviewRound(record, seat, undefined, { odds: 'all' }) }
  } catch (err) {
    msg = { id, error: (err as Error).message }
  }
  self.postMessage(msg)
}
