/**
 * 復盤結果：先馬上給「不含胡牌機率」的快速分級，背景執行緒算完「含胡牌機率模擬」的完整分級後再換掉。
 * 同一局的完整分級只算一次。
 */
import { useEffect, useMemo, useState } from 'react'
import { reviewRound, type RoundReview } from '../analysis/review'
import type { RoundRecord } from '../game'
import type { ReviewRequest, ReviewResponse } from '../analysis/review.worker'
import { HUMAN, seatName } from './useGame'

let worker: Worker | null | undefined
let nextId = 1
const waiting = new Map<number, (r: ReviewResponse) => void>()
const done = new Map<string, RoundReview>()
const pending = new Map<string, Promise<RoundReview>>()
const CACHE_LIMIT = 30

const keyOf = (record: RoundRecord) => `${record.config.seed}:${record.config.dealer}:${record.steps.length}`

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('../analysis/review.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<ReviewResponse>) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
  } catch {
    worker = null
  }
  return worker
}

/** 在背景做含胡牌機率的完整復盤（不支援 Worker 的環境改在主執行緒做）。 */
export function reviewInBackground(record: RoundRecord): Promise<RoundReview> {
  const key = keyOf(record)
  const hit = done.get(key)
  if (hit) return Promise.resolve(hit)
  const running = pending.get(key)
  if (running) return running
  const w = getWorker()
  const p = new Promise<RoundReview>((resolve, reject) => {
    if (!w) {
      setTimeout(() => {
        try {
          resolve(reviewRound(record, HUMAN, seatName, { odds: 'all' }))
        } catch (e) {
          reject(e)
        }
      }, 0)
      return
    }
    const id = nextId++
    waiting.set(id, (r) => ('review' in r ? resolve(r.review) : reject(new Error(r.error))))
    const req: ReviewRequest = { id, record, seat: HUMAN }
    w.postMessage(req)
  }).then(
    (review) => {
      done.set(key, review)
      if (done.size > CACHE_LIMIT) done.delete(done.keys().next().value!)
      pending.delete(key)
      return review
    },
    (e) => {
      pending.delete(key)
      throw e
    },
  )
  pending.set(key, p)
  return p
}

/** refined：是不是已經換成含胡牌機率的完整分級。 */
export function useRoundReview(record: RoundRecord): { review: RoundReview | null; refined: boolean; error: string | null } {
  const quick = useMemo(() => {
    try {
      return { review: reviewRound(record, HUMAN, seatName), error: null }
    } catch (e) {
      return { review: null, error: (e as Error).message }
    }
  }, [record])
  const key = keyOf(record)
  const [full, setFull] = useState<{ key: string; review: RoundReview } | null>(() => {
    const hit = done.get(key)
    return hit ? { key, review: hit } : null
  })
  useEffect(() => {
    if (!quick.review) return
    let alive = true
    reviewInBackground(record)
      .then((review) => alive && setFull({ key, review }))
      .catch((e) => console.error('胡牌機率模擬失敗，沿用快速分級', e))
    return () => {
      alive = false
    }
  }, [record, key, quick.review])
  if (full && full.key === key) return { review: full.review, refined: true, error: null }
  return { review: quick.review, refined: false, error: quick.error }
}
