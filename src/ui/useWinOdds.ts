/**
 * 在背景執行緒（Web Worker）跑胡牌機率的蒙地卡羅模擬。
 * 回傳每張牌的結果；還在算的時候是 null。同一個局面只會算一次。
 */
import { useEffect, useState } from 'react'
import type { RuleConfig, Tile } from '../engine'
import type { PlayerView } from '../game'
import { simulateWinOdds, type WinOdds } from '../analysis/winOdds'
import { simulateClaimOdds, type ClaimAnalysis, type ClaimOdds } from '../analysis/claimAnalysis'
import type { WinOddsRequest, WinOddsResponse } from '../analysis/winOdds.worker'

/** 每次最多模擬幾局（所有打法加起來），打法多的時候每種分到的次數少一點，免得等太久。 */
export const UI_BUDGET = 6000
/** 每種打法最少、最多模擬幾次。 */
export const UI_MIN_TRIALS = 300
export const UI_MAX_TRIALS = 1000
export const trialsFor = (kinds: number) => Math.max(UI_MIN_TRIALS, Math.min(UI_MAX_TRIALS, Math.floor(UI_BUDGET / Math.max(1, kinds))))

let worker: Worker | null | undefined
let nextId = 1
const waiting = new Map<number, (r: WinOddsResponse) => void>()
const cache = new Map<string, WinOdds[]>()
const CACHE_LIMIT = 50

function getWorker(): Worker | null {
  if (worker !== undefined) return worker
  try {
    worker = new Worker(new URL('../analysis/winOdds.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<WinOddsResponse>) => {
      waiting.get(e.data.id)?.(e.data)
      waiting.delete(e.data.id)
    }
  } catch {
    worker = null // 不支援 Worker 的環境：改在主執行緒算
  }
  return worker
}

function run(view: PlayerView, rules: RuleConfig, tiles: Tile[]): Promise<WinOdds[]> {
  const id = nextId++
  const w = getWorker()
  if (!w) {
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve(
            simulateWinOdds(view, rules, tiles, {
              trials: trialsFor(tiles.length),
              seed: id,
            }),
          ),
        0,
      ),
    )
  }
  return new Promise((resolve, reject) => {
    waiting.set(id, (r) => ('odds' in r ? resolve(r.odds) : reject(new Error('error' in r ? r.error : '回應格式不對'))))
    const req: WinOddsRequest = {
      id,
      view,
      rules,
      tiles,
      trials: trialsFor(tiles.length),
    }
    w.postMessage(req)
  })
}

/** 辨識局面：手牌、四家的牌河與副露、牌牆剩幾張、要模擬哪些牌。 */
const positionKey = (view: PlayerView, tiles: Tile[]) =>
  [
    view.hand.join(','),
    view.seats.map((s) => `${s.river.map((r) => r.tile).join('.')}/${s.melds.map((m) => m.tiles.join('.')).join('.')}/${s.handCount}`).join(';'),
    view.wallDrawable,
    tiles.join(','),
  ].join('|')

/** view 為 null 時不算。key 用來辨識局面（同一個 key 不會重算）。 */
export function useWinOdds(view: PlayerView | null, rules: RuleConfig, tiles: Tile[] | null): Map<Tile, WinOdds> | null {
  const key = view && tiles ? positionKey(view, tiles) : null
  const [result, setResult] = useState<{ key: string; odds: WinOdds[] } | null>(null)

  useEffect(() => {
    if (!key || !view || !tiles) return
    const hit = cache.get(key)
    if (hit) {
      setResult({ key, odds: hit })
      return
    }
    let alive = true
    run(view, rules, tiles)
      .then((odds) => {
        cache.set(key, odds)
        if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value!)
        if (alive) setResult({ key, odds })
      })
      .catch((e) => console.error('胡牌機率模擬失敗', e))
    return () => {
      alive = false
    }
    // key 已經包含 view 和 tiles 的內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!result || result.key !== key) return null
  return new Map(result.odds.map((o) => [o.tile, o]))
}

// ─────────────────────────── 吃碰 ───────────────────────────

/** 吃碰的選擇通常只有兩三種，每種模擬這麼多次。 */
export const CLAIM_TRIALS = 1000
const claimCache = new Map<string, ClaimOdds[]>()

function runClaim(view: PlayerView, rules: RuleConfig, claim: ClaimAnalysis): Promise<ClaimOdds[]> {
  const id = nextId++
  const w = getWorker()
  if (!w) {
    return new Promise((resolve) =>
      setTimeout(
        () =>
          resolve(
            simulateClaimOdds(view, rules, claim, {
              trials: CLAIM_TRIALS,
              seed: id,
            }),
          ),
        0,
      ),
    )
  }
  return new Promise((resolve, reject) => {
    waiting.set(id, (r) => ('claimOdds' in r ? resolve(r.claimOdds) : reject(new Error('error' in r ? r.error : '回應格式不對'))))
    const req: WinOddsRequest = {
      id,
      view,
      rules,
      claim,
      trials: CLAIM_TRIALS,
    }
    w.postMessage(req)
  })
}

/** 吃碰每一種選擇的胡牌機率（和 claim.options 同順序）；還在算或 claim 為 null 時回傳 null。 */
export function useClaimOdds(view: PlayerView | null, rules: RuleConfig, claim: ClaimAnalysis | null): ClaimOdds[] | null {
  const key = view && claim ? `claim|${positionKey(view, [claim.tile])}|${claim.options.map((o) => o.kind + o.chowTiles.join('.')).join(',')}` : null
  const [result, setResult] = useState<{
    key: string
    odds: ClaimOdds[]
  } | null>(null)

  useEffect(() => {
    if (!key || !view || !claim) return
    const hit = claimCache.get(key)
    if (hit) {
      setResult({ key, odds: hit })
      return
    }
    let alive = true
    runClaim(view, rules, claim)
      .then((odds) => {
        claimCache.set(key, odds)
        if (claimCache.size > CACHE_LIMIT) claimCache.delete(claimCache.keys().next().value!)
        if (alive) setResult({ key, odds })
      })
      .catch((e) => console.error('吃碰的胡牌機率模擬失敗', e))
    return () => {
      alive = false
    }
    // key 已經包含 view 和 claim 的內容
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  if (!result || result.key !== key) return null
  return result.odds
}
