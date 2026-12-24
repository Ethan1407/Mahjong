/// <reference lib="webworker" />
/**
 * 在背景執行緒跑蒙地卡羅模擬，不會卡住畫面。
 * 打牌：收到 { id, view, rules, tiles, trials }，回傳 { id, odds }；
 * 吃碰：收到 { id, view, rules, claim, trials }，回傳 { id, claimOdds }；出錯時回傳 { id, error }。
 */
import type { RuleConfig, Tile } from '../engine'
import type { PlayerView } from '../game'
import { simulateClaimOdds, type ClaimAnalysis, type ClaimOdds } from './claimAnalysis'
import { simulateWinOdds, type WinOdds } from './winOdds'

export type WinOddsRequest =
  | { id: number; view: PlayerView; rules: RuleConfig; tiles: Tile[]; trials: number }
  | { id: number; view: PlayerView; rules: RuleConfig; claim: ClaimAnalysis; trials: number }

export type WinOddsResponse = { id: number; odds: WinOdds[] } | { id: number; claimOdds: ClaimOdds[] } | { id: number; error: string }

self.onmessage = (e: MessageEvent<WinOddsRequest>) => {
  const req = e.data
  let msg: WinOddsResponse
  try {
    msg =
      'claim' in req
        ? { id: req.id, claimOdds: simulateClaimOdds(req.view, req.rules, req.claim, { trials: req.trials, seed: req.id }) }
        : { id: req.id, odds: simulateWinOdds(req.view, req.rules, req.tiles, { trials: req.trials, seed: req.id }) }
  } catch (err) {
    msg = { id: req.id, error: (err as Error).message }
  }
  self.postMessage(msg)
}
