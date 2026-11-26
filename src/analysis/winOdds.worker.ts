/// <reference lib="webworker" />
/**
 * 在背景執行緒跑蒙地卡羅模擬，不會卡住畫面。
 * 收到 { id, view, rules, tiles, trials }，回傳 { id, odds } 或 { id, error }。
 */
import type { RuleConfig, Tile } from '../engine'
import type { PlayerView } from '../game'
import { simulateWinOdds, type WinOdds } from './winOdds'

export interface WinOddsRequest {
  id: number
  view: PlayerView
  rules: RuleConfig
  tiles: Tile[]
  trials: number
}

export type WinOddsResponse = { id: number; odds: WinOdds[] } | { id: number; error: string }

self.onmessage = (e: MessageEvent<WinOddsRequest>) => {
  const { id, view, rules, tiles, trials } = e.data
  let msg: WinOddsResponse
  try {
    msg = { id, odds: simulateWinOdds(view, rules, tiles, { trials, seed: id }) }
  } catch (err) {
    msg = { id, error: (err as Error).message }
  }
  self.postMessage(msg)
}
