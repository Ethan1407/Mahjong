import { beforeEach, describe, expect, it } from 'vitest'
import { loadSoundOn, saveSoundOn, soundsForEvents } from '../sound'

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

describe('音效', () => {
  it('打牌、吃碰槓、流局都有聲音；別人摸牌不出聲', () => {
    expect(soundsForEvents([{ type: 'discard', seat: 2, tile: 5 }], 0)).toEqual(['discard'])
    expect(soundsForEvents([{ type: 'draw', seat: 0, tile: 5, replacement: false }], 0)).toEqual(['draw'])
    expect(soundsForEvents([{ type: 'draw', seat: 1, tile: 5, replacement: false }], 0)).toEqual([])
    expect(soundsForEvents([{ type: 'ankan', seat: 3, tile: 5 }], 0)).toEqual(['call'])
    expect(soundsForEvents([{ type: 'exhaustive' }], 0)).toEqual(['exhaustive'])
  })

  it('你胡和別人胡是不同的聲音', () => {
    expect(soundsForEvents([{ type: 'win', seat: 0, from: 1, tile: 3 }], 0)).toEqual(['win'])
    expect(soundsForEvents([{ type: 'win', seat: 2, from: null, tile: 3 }], 0)).toEqual(['lose'])
  })

  it('同時發生好幾件事只播最重要的一個（碰完馬上摸牌 → 碰的聲音）', () => {
    const events = [
      { type: 'pung' as const, seat: 0, from: 1, tiles: [4, 4, 4], claimed: 4 },
      { type: 'draw' as const, seat: 0, tile: 9, replacement: false },
    ]
    expect(soundsForEvents(events, 0)).toEqual(['call'])
    expect(soundsForEvents([], 0)).toEqual([])
  })

  it('開關存在瀏覽器裡，預設開', () => {
    expect(loadSoundOn()).toBe(true)
    saveSoundOn(false)
    expect(loadSoundOn()).toBe(false)
  })
})
