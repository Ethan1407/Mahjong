import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { explainAnyStep } from '../../explain/service'
import { checkRiichiExplanation, playOutRiichiRound, reviewRiichiRound, riichiBot, riichiFactsFromRecord, riichiRecordOf, riichiTemplate, startRiichiRound } from '..'

const bots = [riichiBot('easy'), riichiBot('normal'), riichiBot('normal'), riichiBot('hard')]
const s = playOutRiichiRound(startRiichiRound({ seed: 7, dealer: 0, roundWind: 0, handIndex: 0, honba: 0, kyoutaku: 0, scores: [25000, 25000, 25000, 25000] }), bots, createRng(7))
const record = riichiRecordOf(s)
const step = reviewRiichiRound(record, 0).decisions[0].stepIndex

describe('日麻 AI 解說', () => {
  it('伺服器自己重播整理事實，模板解說只用事實裡的牌和數字', () => {
    const f = riichiFactsFromRecord(record, step, 0)
    expect(f.variant).toBe('riichi')
    expect(f.hand.length).toBeGreaterThan(0)
    expect(checkRiichiExplanation(riichiTemplate(f), f).ok).toBe(true)
  })

  it('AI 編造數字就改用模板；沒有 AI 也有模板', async () => {
    const f = riichiFactsFromRecord(record, step, 0)
    const good = await explainAnyStep({ record, stepIndex: step }, async () => `你打的是${f.options[0]?.tile ?? ''}，進張 ${f.options[0]?.effective ?? 0} 張。`)
    expect(good.source).toBe('ai')
    const bad = await explainAnyStep({ record, stepIndex: step }, async () => '這手有 987 種變化。')
    expect(bad.source).toBe('template')
    const none = await explainAnyStep({ record, stepIndex: step }, null)
    expect(none.source).toBe('template')
  })

  it('不是自己的決定、或牌譜不正確，回傳輸入錯誤', async () => {
    await expect(explainAnyStep({ record, stepIndex: 99999 }, null)).rejects.toThrow()
    await expect(explainAnyStep({ record: { ...record, config: { ...record.config, dealer: 9 } }, stepIndex: 0 }, null)).rejects.toThrow()
  })
})
