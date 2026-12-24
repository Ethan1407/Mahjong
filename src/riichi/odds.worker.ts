/// <reference lib="webworker" />
/**
 * 在背景執行緒跑日麻的和了率模擬，不會卡住畫面。
 * 打牌：收到 { id, view, kinds, trials }，回傳 { id, odds }；
 * 鳴牌：收到 { id, view, claim, trials }，回傳 { id, claimOdds }；出錯時回傳 { id, error }。
 */
import type { Tile } from '../engine'
import type { RiichiClaimAdvice } from './claimAdvice'
import { simulateRiichiClaimOdds, simulateRiichiOdds, type RiichiOdds, type RiichiSimOdds } from './odds'
import type { RView } from './view'

export type RiichiOddsRequest =
  | { id: number; view: RView; kinds: Tile[]; trials: number }
  | { id: number; view: RView; claim: RiichiClaimAdvice; trials: number }

export type RiichiOddsResponse =
  | { id: number; odds: RiichiOdds[] }
  | { id: number; claimOdds: (RiichiSimOdds | null)[] }
  | { id: number; error: string }

self.onmessage = (e: MessageEvent<RiichiOddsRequest>) => {
  const req = e.data
  let msg: RiichiOddsResponse
  try {
    msg =
      'claim' in req
        ? { id: req.id, claimOdds: simulateRiichiClaimOdds(req.view, req.claim, { trials: req.trials, seed: req.id }) }
        : { id: req.id, odds: simulateRiichiOdds(req.view, req.kinds, { trials: req.trials, seed: req.id }) }
  } catch (err) {
    msg = { id: req.id, error: (err as Error).message }
  }
  self.postMessage(msg)
}
