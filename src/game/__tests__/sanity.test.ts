/**
 * 用模擬器跑大量牌局，檢查有沒有不合理的結果（牌數不守恆、沒胡卻算胡、輸贏不平衡…）。
 * 隨機機器人會做各種奇怪的吃碰槓，最容易踩到少見的情況。
 */
import { describe, expect, it } from 'vitest'
import { botFor, learnedBrain } from '../../ai'
import { createRng } from '../../engine'
import { randomBot, type Bot } from '../bots'
import { playOutRound, startMatch, nextHand } from '../match'
import { checkRound } from '../sanity'
import { applyAction, startRound } from '../round'

function runMatches(bots: Bot[], matches: number, seed: number, rules?: Parameters<typeof startMatch>[0]['rules']) {
  const problems: string[] = []
  let hands = 0
  let draws = 0
  let tai = 0
  let wins = 0
  for (let k = 0; k < matches; k++) {
    const rng = createRng(seed + k)
    let m = startMatch({ seed: seed + k, winds: 1, rules })
    while (!m.finished) {
      const round = playOutRound(m.round!, bots, rng)
      for (const p of checkRound(round)) problems.push(`第 ${k} 將第 ${m.handNumber} 局（種子 ${round.config.seed}）：${p}`)
      hands++
      if (round.result?.type === 'exhaustive') draws++
      else if (round.result?.type === 'win') {
        wins++
        tai += round.result.score.tai
      }
      m = nextHand({ ...m, round })
    }
    const sum = m.scores.reduce((a, b) => a + b, 0)
    if (sum !== 0) problems.push(`第 ${k} 將分數加總不是 0：${m.scores}`)
  }
  return { problems, hands, draws, wins, avgTai: tai / Math.max(1, wins) }
}

describe('模擬器合理性檢查', { timeout: 30_000 }, () => {
  it('隨機機器人：各種吃碰槓都不會產生不合理的結果', () => {
    const r = runMatches([randomBot, randomBot, randomBot, randomBot], 12, 9000)
    expect(r.problems).toEqual([])
    expect(r.hands).toBeGreaterThan(100)
  })

  it('三種難度的機器人：結果合理、數據在正常範圍', () => {
    const bots = (['hard', 'normal', 'easy', 'hard'] as const).map(botFor)
    const r = runMatches(bots, 6, 4200)
    expect(r.problems).toEqual([])
    // 台灣麻將流局大約一到三成；平均台數幾台；數字離譜代表規則或機器人有問題
    expect(r.draws / r.hands).toBeLessThan(0.5)
    expect(r.wins).toBeGreaterThan(r.hands * 0.4)
    expect(r.avgTai).toBeGreaterThan(0.5)
    expect(r.avgTai).toBeLessThan(15)
  })

  it('自我對打學出來的機器人：只做合法的動作', () => {
    const learned = learnedBrain()
    const bot: Bot = (v, r) => learned(v, r).action
    const r = runMatches([bot, botFor('hard'), bot, botFor('normal')], 3, 6100)
    expect(r.problems).toEqual([])
  })

  it('改過的台數規則也通過檢查', () => {
    const r = runMatches([randomBot, randomBot, randomBot, randomBot], 6, 7100, { tai: { liguligu: 0, straight: 0, pinghu: 5, dealer: 3 } })
    expect(r.problems).toEqual([])
  })

  it('檢查本身會抓到問題（被竄改的狀態）', () => {
    const s = startRound({ seed: 1, dealer: 0, dealerStreak: 0, roundWind: 0 })
    expect(checkRound(s)).toEqual([])
    const broken = applyAction(s, { type: 'discard', seat: 0, tile: s.players[0].hand[0] })
    broken.players[1].hand.push(broken.players[1].hand[0])
    expect(checkRound(broken).some((p) => p.includes('牌數不守恆'))).toBe(true)
  })
})
