/**
 * 在背景執行緒（Web Worker）跑胡牌機率的蒙地卡羅模擬。
 * 回傳每張牌的結果；還在算的時候是 null。同一個局面只會算一次。
 */
import { useEffect, useState } from 'react'
import type { RuleConfig, Tile } from '../engine'
import type { PlayerView } from '../game'
import { simulateWinOdds, type WinOdds } from '../analysis/winOdds'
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
    return new Promise((resolve) => setTimeout(() => resolve(simulateWinOdds(view, rules, tiles, { trials: trialsFor(tiles.length), seed: id })), 0))
  }
  return new Promise((resolve, reject) => {
    waiting.set(id, (r) => ('odds' in r ? resolve(r.odds) : reject(new Error(r.error))))
    const req: WinOddsRequest = { id, view, rules, tiles, trials: trialsFor(tiles.length) }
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
