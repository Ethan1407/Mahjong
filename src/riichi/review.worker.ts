/// <reference lib="webworker" />
/**
 * 在背景執行緒做「含和了率模擬」的日麻完整復盤（每一手都要模擬，大約要一兩秒）。
 * 收到 { id, record, seat }，回傳 { id, review } 或 { id, error }。
 */
import type { RRoundRecord } from './record'
import { reviewRiichiRound, type RRoundReview } from './review'

export interface RiichiReviewRequest {
  id: number
  record: RRoundRecord
  seat: number
}

export type RiichiReviewResponse = { id: number; review: RRoundReview } | { id: number; error: string }

self.onmessage = (e: MessageEvent<RiichiReviewRequest>) => {
  const { id, record, seat } = e.data
  let msg: RiichiReviewResponse
  try {
    msg = { id, review: reviewRiichiRound(record, seat, { odds: 'all' }) }
  } catch (err) {
    msg = { id, error: (err as Error).message }
  }
  self.postMessage(msg)
}
