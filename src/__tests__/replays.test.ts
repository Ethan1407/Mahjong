import { beforeEach, describe, expect, it } from 'vitest'
import { REPLAY_LIMIT, clearReplays, loadReplays, saveReplay, type SavedReplay } from '../replays'

beforeEach(() => {
  const store = new Map<string, string>()
  globalThis.localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
    key: () => null,
    length: 0,
  } as Storage
})

const replay = (id: string): SavedReplay => ({
  id,
  at: 1,
  roundLabel: '東風東局',
  resultText: '流局',
  dealer: true,
  counts: { none: 3, minor: 1, medium: 0, major: 0 },
  record: { version: 1, config: { seed: 1, dealer: 0, dealerStreak: 0, roundWind: 0 }, steps: [] },
})

describe('最近的對局', () => {
  it('新的在前面，同一局再存會取代舊的', () => {
    saveReplay(replay('a'))
    saveReplay(replay('b'))
    saveReplay({ ...replay('a'), at: 2 })
    expect(loadReplays().map((r) => [r.id, r.at])).toEqual([
      ['a', 2],
      ['b', 1],
    ])
  })

  it(`只保留最近 ${REPLAY_LIMIT} 局`, () => {
    for (let i = 0; i < REPLAY_LIMIT + 3; i++) saveReplay(replay(`h${i}`))
    const list = loadReplays()
    expect(list).toHaveLength(REPLAY_LIMIT)
    expect(list[0].id).toBe(`h${REPLAY_LIMIT + 2}`)
  })

  it('壞掉的資料不會讓畫面當掉；可以清除', () => {
    localStorage.setItem('mahjong.replays', '{not json')
    expect(loadReplays()).toEqual([])
    localStorage.setItem('mahjong.replays', JSON.stringify([{ id: 'x' }, replay('ok')]))
    expect(loadReplays().map((r) => r.id)).toEqual(['ok'])
    clearReplays()
    expect(loadReplays()).toEqual([])
  })
})
