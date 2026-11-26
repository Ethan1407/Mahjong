/**
 * 音效：用 Web Audio 即時合成，不需要任何音效檔。
 * 開關存在瀏覽器裡（localStorage）。瀏覽器規定要使用者點過畫面才能出聲，第一次點擊之後才會有聲音。
 */
import type { GameEvent, Seat } from './game'

export type SoundName = 'discard' | 'draw' | 'call' | 'win' | 'lose' | 'exhaustive'

const KEY = 'mahjong.sound'

export function loadSoundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

export function saveSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    // 無痕模式等情況無法儲存，這次有效就好
  }
}

/**
 * 新發生的事件要播哪些聲音。viewer：你的座位。
 * 別人摸牌不出聲（太吵）；補花算摸牌；胡牌分成你胡（win）和別人胡（lose）。
 */
export function soundsForEvents(events: readonly GameEvent[], viewer: Seat): SoundName[] {
  const out: SoundName[] = []
  for (const e of events) {
    switch (e.type) {
      case 'discard':
        out.push('discard')
        break
      case 'draw':
        if (e.seat === viewer) out.push('draw')
        break
      case 'chow':
      case 'pung':
      case 'minkan':
      case 'ankan':
      case 'kakan':
        out.push('call')
        break
      case 'win':
        out.push(e.seat === viewer ? 'win' : 'lose')
        break
      case 'exhaustive':
        out.push('exhaustive')
        break
    }
  }
  // 同一刻發生好幾件事（例如碰完馬上摸牌）只播最重要的一個，免得聲音疊在一起
  const priority: SoundName[] = ['win', 'lose', 'exhaustive', 'call', 'discard', 'draw']
  const top = priority.find((p) => out.includes(p))
  return top ? [top] : []
}

// ─────────────────────────── 合成 ───────────────────────────

let ctx: AudioContext | null = null

function audio(): AudioContext | null {
  try {
    ctx ??= new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null // 不支援 Web Audio 的環境
  }
}

/** 一個音：頻率、開始時間（秒，相對現在）、長度、音量、波形。 */
function tone(a: AudioContext, freq: number, start: number, dur: number, gain: number, type: OscillatorType = 'sine') {
  const t = a.currentTime + start
  const osc = a.createOscillator()
  const g = a.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  g.gain.setValueAtTime(0.0001, t)
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01)
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(g).connect(a.destination)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}

/** 牌碰到桌面的「喀」：很短的雜訊經過帶通濾波。 */
function click(a: AudioContext, freq: number, gain: number, dur = 0.06) {
  const t = a.currentTime
  const len = Math.floor(a.sampleRate * dur)
  const buf = a.createBuffer(1, len, a.sampleRate)
  const data = buf.getChannelData(0)
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3
  const src = a.createBufferSource()
  src.buffer = buf
  const bp = a.createBiquadFilter()
  bp.type = 'bandpass'
  bp.frequency.value = freq
  bp.Q.value = 3
  const g = a.createGain()
  g.gain.value = gain
  src.connect(bp).connect(g).connect(a.destination)
  src.start(t)
}

export function playSound(name: SoundName) {
  const a = audio()
  if (!a) return
  switch (name) {
    case 'discard':
      click(a, 1800, 0.9)
      tone(a, 220, 0, 0.08, 0.08, 'triangle')
      break
    case 'draw':
      click(a, 3200, 0.35, 0.03)
      break
    case 'call':
      tone(a, 523, 0, 0.12, 0.15, 'triangle')
      tone(a, 784, 0.08, 0.18, 0.15, 'triangle')
      break
    case 'win':
      ;[523, 659, 784, 1047].forEach((f, i) => tone(a, f, i * 0.09, 0.35, 0.16, 'triangle'))
      tone(a, 1568, 0.36, 0.5, 0.06, 'sine')
      break
    case 'lose':
      tone(a, 392, 0, 0.25, 0.12, 'triangle')
      tone(a, 311, 0.18, 0.4, 0.12, 'triangle')
      break
    case 'exhaustive':
      tone(a, 440, 0, 0.2, 0.1, 'sine')
      tone(a, 440, 0.22, 0.3, 0.08, 'sine')
      break
  }
}

/** 第一次點擊時先建立音訊（瀏覽器規定要使用者操作後才能出聲）。 */
export function unlockAudio() {
  audio()
}
