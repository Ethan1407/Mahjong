import { describe, expect, it } from 'vitest'
import { createRng } from '../../engine'
import { efficiencyBot, playOutRound, randomBot, recordOf, replayRound, startRound } from '../../game'
import { reviewRound } from '../../analysis/review'
import { checkExplanation } from '../check'
import { buildFacts, factsFromRecord } from '../facts'
import { EXPLAIN_SYSTEM_PROMPT, explainUserMessage } from '../prompt'
import { ExplainInputError, explainStep } from '../service'
import { templateExplanation } from '../template'

// 座位 0 隨機出牌，失誤很多，方便測試
function sampleRound(seed: number) {
  const s = playOutRound(startRound({ seed, dealer: 0, dealerStreak: 0, roundWind: 0 }), [randomBot, efficiencyBot, efficiencyBot, efficiencyBot], createRng(seed))
  const record = recordOf(s)
  return { record, states: replayRound(record), review: reviewRound(record, 0) }
}
const { record, states, review } = sampleRound(31)
const mistake = review.decisions.find((d) => d.severity === 'major' && d.kind === 'discard')!
const facts = factsFromRecord(record, mistake.stepIndex, 0)

describe('解說的事實', () => {
  it('包含你打的牌、等級、原因和比較表；你打的牌一定在比較表裡', () => {
    expect(facts.played).not.toBeNull()
    expect(facts.severity).toBe('major')
    expect(facts.issues.length).toBeGreaterThan(0)
    expect(facts.options.filter((o) => o.played)).toHaveLength(1)
    expect(facts.options.filter((o) => o.fastest)).toHaveLength(1)
    expect(facts.options.every((o) => o.winPct !== null)).toBe(true)
    expect(facts.hand).toHaveLength(states[mistake.stepIndex].players[0].hand.length)
  })

  it('不是要檢查的步驟會被拒絕', () => {
    const notMine = record.steps.findIndex((s) => s.type === 'action' && s.action.seat !== 0)
    expect(() => factsFromRecord(record, notMine, 0)).toThrow('不是要檢查的決定')
  })

  it('提示詞把事實放在 <facts> 裡', () => {
    expect(explainUserMessage(facts)).toContain('<facts>')
    expect(explainUserMessage(facts)).toContain(facts.played!)
    expect(EXPLAIN_SYSTEM_PROMPT).toContain('只能提到 <facts> 裡出現的牌和數字')
  })
})

describe('模板解說', () => {
  it('每一手的模板解說都能通過檢查（不會提到事實以外的牌或數字）', () => {
    for (const seed of [31, 32, 33]) {
      const r = sampleRound(seed)
      for (const d of r.review.decisions) {
        const f = buildFacts(d, r.states[d.stepIndex], 0, null)
        const text = templateExplanation(f)
        expect(text.length).toBeGreaterThan(10)
        expect(checkExplanation(text, f), text).toMatchObject({ ok: true })
      }
    }
  })

  it('含胡牌機率模擬的分級，模板解說也能通過檢查', () => {
    const full = reviewRound(record, 0, undefined, { odds: 'all' })
    for (const d of full.decisions) {
      const f = buildFacts(d, states[d.stepIndex], 0)
      const text = templateExplanation(f)
      expect(checkExplanation(text, f), text).toMatchObject({ ok: true })
    }
  })

  it('失誤的解說會說出等級、原因和牌效最好的打法', () => {
    const text = templateExplanation(facts)
    expect(text).toContain('大失誤')
    expect(text).toContain(facts.issues[0])
    expect(text).toContain(`打${facts.options.find((o) => o.fastest)!.tile}之後`)
  })
})

describe('解說檢查', () => {
  it('提到事實裡沒有的牌：不通過', () => {
    const notInHand = ['一萬', '九萬', '東風', '紅中', '白板', '九條'].find((t) => !facts.hand.includes(t) && !facts.options.some((o) => o.tile === t))!
    const r = checkExplanation(`你應該打${notInHand}。`, facts)
    expect(r.ok).toBe(false)
    expect(r.unknownTiles).toEqual([notInHand])
  })

  it('編造數字：不通過；事實裡的數字和兩個數字的差：通過', () => {
    const p = facts.options[0]
    const q = facts.options[1]
    expect(checkExplanation(`有效進張 ${p.effective} 張，比另一種多 ${Math.abs(p.effective - q.effective)} 張。`, facts).ok).toBe(true)
    const r = checkExplanation('胡牌機率會變成 987%。', facts)
    expect(r.ok).toBe(false)
    expect(r.unknownNumbers).toEqual(['987'])
  })
})

describe('AI 解說流程', () => {
  const body = { record, stepIndex: mistake.stepIndex }

  it('AI 的解說通過檢查就採用', async () => {
    const good = `第 ${facts.turn} 巡你打${facts.played}，慢了一步。`
    const r = await explainStep(body, async () => good)
    expect(r).toMatchObject({ source: 'ai', text: good })
  })

  it('AI 提到不存在的數字：改用模板解說', async () => {
    const r = await explainStep(body, async () => '打這張的胡牌機率是 987%。')
    expect(r.source).toBe('template')
    expect(r.check?.unknownNumbers).toEqual(['987'])
    expect(r.text).toBe(templateExplanation(r.facts))
  })

  it('AI 拒答、出錯或沒有設定：都改用模板解說', async () => {
    expect((await explainStep(body, async () => null)).source).toBe('template')
    expect((await explainStep(body, async () => Promise.reject(new Error('boom')))).note).toContain('暫時無法使用')
    expect((await explainStep(body, null)).note).toContain('沒有設定')
  })

  it('AI 收到的只有引擎算好的事實', async () => {
    let sent = ''
    await explainStep(body, async (_s, user) => ((sent = user), 'x'))
    expect(sent).toContain('"severity": "major"')
    expect(sent).toContain(facts.issues[0])
  })

  it('不正確的請求會被拒絕', async () => {
    await expect(explainStep({ record, stepIndex: -1 }, null)).rejects.toBeInstanceOf(ExplainInputError)
    await expect(explainStep({ record: { ...record, version: 9 }, stepIndex: 0 }, null)).rejects.toBeInstanceOf(ExplainInputError)
    await expect(explainStep({ record, stepIndex: 0, seat: 7 }, null)).rejects.toBeInstanceOf(ExplainInputError)
    await expect(explainStep('nope', null)).rejects.toBeInstanceOf(ExplainInputError)
  })
})

describe('吃碰的解說', () => {
  // 找一局座位 0 有吃碰選擇的牌譜
  const found = (() => {
    for (let seed = 1; seed < 200; seed++) {
      const r = sampleRound(seed)
      const d = r.review.decisions.find((x) => x.kind === 'claim')
      if (d) return { ...r, d }
    }
    throw new Error('找不到有吃碰選擇的牌局')
  })()
  const f = factsFromRecord(found.record, found.d.stepIndex, 0)

  it('事實列出每一種選擇，標出你的選擇和建議，並附上模擬', () => {
    expect(f.kind).toBe('claim')
    expect(f.claim).not.toBeNull()
    expect(f.claim!.choices.filter((c) => c.chosen)).toHaveLength(1)
    expect(f.claim!.choices.filter((c) => c.recommended)).toHaveLength(1)
    expect(f.claim!.choices.at(-1)!.choice).toBe('不喊')
    expect(f.claim!.choices.every((c) => c.winPct !== null)).toBe(true)
    expect(f.recommendation?.reason).toBeTruthy()
  })

  it('模板解說通過檢查', () => {
    const text = templateExplanation(f)
    expect(text).toContain(f.claim!.tile)
    expect(checkExplanation(text, f)).toMatchObject({ ok: true })
  })
})
