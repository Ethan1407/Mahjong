/**
 * 在背景執行緒（Web Worker）跑日麻的和了率模擬。
 * 回傳每種打法的結果；還在算的時候是 null。同一個局面只會算一次。
 */
import { useEffect, useState } from 'react'
import type { Tile } from '../../engine'
import { simulateRiichiClaimOdds, simulateRiichiOdds, type RiichiClaimAdvice, type RiichiOdds, type RiichiSimOdds, type RView } from '../../riichi'
import type { RiichiOddsRequest, RiichiOddsResponse } from '../../riichi/odds.worker'

/** 每次最多模擬幾局（所有打法加起來）；每種打法最少、最多幾次。 */
export const RIICHI_UI_BUDGET = 4000
export const RIICHI_UI_MIN_TRIALS = 200
export const RIICHI_UI_MAX_TRIALS = 800
export const riichiTrialsFor = (kinds: number) =>
  Math.max(RIICHI_UI_MIN_TRIALS, Math.min(RIICHI_UI_MAX_TRIALS, Math.floor(RIICHI_UI_BUDGET / Math.max(1, kinds))))
/** 鳴牌的選擇只有兩三種，每種模擬這麼多次。 */
export const RIICHI_CLAIM_TRIALS = 800

let worker: Worker | null | undefined
let nextId = 1
const waiting = new Map<number, (r: RiichiOddsResponse) => void>()
const CACHE_LIMIT = 50
const cache = new Map<string, RiichiOdds[]>()
const claimCache = new Map<string, (RiichiSimOdds | null)[]>()

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('../../riichi/odds.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<RiichiOddsResponse>) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
  } catch {
    worker = null // 不支援 Worker 的環境：改在主執行緒算
  }
  return worker
}

function post<T>(req: RiichiOddsRequest, pick: (r: RiichiOddsResponse) => T | undefined, fallback: () => T): Promise<T> {
  const w = getWorker()
  if (!w) return new Promise((resolve) => setTimeout(() => resolve(fallback()), 0))
  return new Promise((resolve, reject) => {
    waiting.set(req.id, (r) => {
      const v = pick(r)
      if (v !== undefined) resolve(v)
      else reject(new Error('error' in r ? r.error : '回應格式不對'))
    })
    w.postMessage(req)
  })
}

/** 辨識局面：手牌、每家的牌河、副露、拔北、立直、牌山剩幾張、寶牌指示牌。 */
const positionKey = (v: RView) =>
  [
    v.seat,
    v.hand.join(','),
    v.seats.map((s) => `${s.river.map((r) => r.tile).join('.')}/${s.melds.map((m) => m.tiles.join('.')).join('.')}/${s.kita.length}/${s.riichi}/${s.handCount}`).join(';'),
    v.wallLeft,
    v.doraIndicators.join(','),
  ].join('|')

function remember<T>(map: Map<string, T>, key: string, value: T) {
  map.set(key, value)
  if (map.size > CACHE_LIMIT) map.delete(map.keys().next().value!)
}

/** 輪到你打牌時，每種牌打掉之後的和了率（牌種 → 結果）。view 或 kinds 為 null 時不算。 */
export function useRiichiOdds(view: RView | null, kinds: Tile[] | null): Map<Tile, RiichiOdds> | null {
  const key = view && kinds && kinds.length > 0 ? `${positionKey(view)}|${kinds.join(',')}` : null
  const [result, setResult] = useState<{ key: string; odds: RiichiOdds[] } | null>(null)

  useEffect(() => {
    if (!key || !view || !kinds) return
    const hit = cache.get(key)
    if (hit) {
      setResult({ key, odds: hit })
      return
    }
    let alive = true
    const id = nextId++
    const trials = riichiTrialsFor(kinds.length)
    post(
      { id, view, kinds, trials },
      (r) => ('odds' in r ? r.odds : undefined),
      () => simulateRiichiOdds(view, kinds, { trials, seed: id }),
    )
      .then((odds) => {
        remember(cache, key, odds)
        if (alive) setResult({ key, odds })
      })
      .catch((e) => console.error('和了率模擬失敗', e))
    return () => {
      alive = false
    }
    // key 已經包含 view 和 kinds 的內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!result || result.key !== key) return null
  return new Map(result.odds.map((o) => [o.kind, o]))
}

/** 鳴牌每一種選擇的和了率（和 claim.options 同順序，榮和是 null）；還在算或 claim 為 null 時回傳 null。 */
export function useRiichiClaimOdds(view: RView | null, claim: RiichiClaimAdvice | null): (RiichiSimOdds | null)[] | null {
  const key = view && claim ? `claim|${positionKey(view)}|${claim.tile}|${claim.options.map((o) => JSON.stringify(o.action) + o.thenDiscard).join(',')}` : null
  const [result, setResult] = useState<{ key: string; odds: (RiichiSimOdds | null)[] } | null>(null)

  useEffect(() => {
    if (!key || !view || !claim) return
    const hit = claimCache.get(key)
    if (hit) {
      setResult({ key, odds: hit })
      return
    }
    let alive = true
    const id = nextId++
    post(
      { id, view, claim, trials: RIICHI_CLAIM_TRIALS },
      (r) => ('claimOdds' in r ? r.claimOdds : undefined),
      () => simulateRiichiClaimOdds(view, claim, { trials: RIICHI_CLAIM_TRIALS, seed: id }),
    )
      .then((odds) => {
        remember(claimCache, key, odds)
        if (alive) setResult({ key, odds })
      })
      .catch((e) => console.error('鳴牌的和了率模擬失敗', e))
    return () => {
      alive = false
    }
    // key 已經包含 view 和 claim 的內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!result || result.key !== key) return null
  return result.odds
}
