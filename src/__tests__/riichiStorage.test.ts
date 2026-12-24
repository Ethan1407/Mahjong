import { describe, expect, it } from 'vitest'
import { addRiichiReview, emptyRiichiStats, topRiichiIssues } from '../riichiStorage'
import type { RRoundReview } from '../riichi/review'

const review: RRoundReview = {
  seat: 0,
  counts: { none: 3, minor: 1, medium: 0, major: 1 },
  decisions: [
    { stepIndex: 0, kind: 'discard', action: { type: 'discard', seat: 0, tile: 1 }, severity: 'minor', issues: [{ code: 'fewer-tiles', severity: 'minor', text: '' }] },
    { stepIndex: 4, kind: 'claim', action: { type: 'pass', seat: 0 }, severity: 'major', issues: [{ code: 'missed-win', severity: 'major', text: '' }] },
    { stepIndex: 8, kind: 'discard', action: { type: 'discard', seat: 0, tile: 2 }, severity: 'none', issues: [] },
    { stepIndex: 9, kind: 'discard', action: { type: 'discard', seat: 0, tile: 3 }, severity: 'none', issues: [] },
    { stepIndex: 12, kind: 'discard', action: { type: 'discard', seat: 0, tile: 4 }, severity: 'none', issues: [] },
  ],
}

describe('日麻失誤統計', () => {
  it('累計一局，同一局不重複記', () => {
    let s = addRiichiReview(emptyRiichiStats(), 'a', review, true, 1)
    s = addRiichiReview(s, 'a', review, true, 2)
    expect(s.hands).toBe(1)
    expect(s.decisions).toBe(5)
    expect(s.bySeverity.major).toBe(1)
    s = addRiichiReview(s, 'b', review, false, 3)
    expect(s.hands).toBe(2)
    expect(s.byIssue['missed-win']).toBe(2)
    expect(topRiichiIssues(s).map(([c]) => c).sort()).toEqual(['fewer-tiles', 'missed-win'])
  })
})
