import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { TOURS, findStep, type TourStep } from '../tour'

const STEPS: TourStep[] = [
  { title: 'a', text: '' },
  { target: 'x', title: 'b', text: '' },
  { target: 'y', title: 'c', text: '' },
  { title: 'd', text: '' },
]

describe('首次進入導覽', () => {
  it('畫面上找不到的步驟會跳過', () => {
    const only = (...ok: string[]) => (t: string) => ok.includes(t)
    expect(findStep(STEPS, 1, 1, only('y'))).toBe(2)
    expect(findStep(STEPS, 1, 1, only())).toBe(3)
    expect(findStep(STEPS, 2, -1, only())).toBe(0)
    expect(findStep(STEPS, 4, 1, only())).toBeNull()
    expect(findStep(STEPS, -1, -1, only())).toBeNull()
  })

  it('每個導覽都有好幾步', () => {
    for (const steps of Object.values(TOURS)) expect(steps.length).toBeGreaterThan(2)
  })

  it('每一步指向的元素都真的在畫面程式裡（data-tour）', () => {
    const dir = join(__dirname, '..', 'ui')
    const source = readdirSync(dir)
      .filter((f) => f.endsWith('.tsx'))
      .map((f) => readFileSync(join(dir, f), 'utf8'))
      .join('\n')
    for (const [id, steps] of Object.entries(TOURS)) {
      for (const s of steps) if (s.target) expect(source, `${id}：${s.target}`).toContain(`data-tour="${s.target}"`)
    }
  })
})
