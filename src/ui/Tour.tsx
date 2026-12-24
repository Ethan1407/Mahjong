/**
 * 首次進入導覽的畫面：把要介紹的元素框起來（其他地方變暗），旁邊放說明卡。
 * 步驟內容在 src/tour.ts。
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { TOURS, findStep, markTourSeen, tourSeen, type TourId } from '../tour'

const targetEl = (target: string) => document.querySelector<HTMLElement>(`[data-tour="${target}"]`)
const exists = (target: string) => {
  const el = targetEl(target)
  if (!el) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

/** 說明卡和框框之間的距離、框框比元素大多少。 */
const GAP = 12
const PAD = 6
const CARD_W = 340

/**
 * 導覽的狀態。ready 為 true 時（畫面準備好了），沒看過的導覽會自動開始；start() 可以重看。
 */
export function useTour(id: TourId, ready: boolean) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!ready || tourSeen(id)) return
    // 等畫面排好再開始（例如發牌動畫結束、元素量得到大小）
    const t = setTimeout(() => setOpen(true), 400)
    return () => clearTimeout(t)
  }, [id, ready])
  const start = useCallback(() => setOpen(true), [])
  const close = useCallback(() => {
    markTourSeen(id)
    setOpen(false)
  }, [id])
  return { open, start, close }
}

interface Box {
  top: number
  left: number
  width: number
  height: number
}

export function Tour({ id, onClose }: { id: TourId; onClose: () => void }) {
  const steps = TOURS[id]
  const [idx, setIdx] = useState(() => findStep(steps, 0, 1, exists) ?? 0)
  const [box, setBox] = useState<Box | null>(null)
  const cardRef = useRef<HTMLDivElement>(null)
  const step = steps[idx]

  // 量出要框起來的元素位置；捲動或改變視窗大小時重新量
  useLayoutEffect(() => {
    if (!step.target) {
      setBox(null)
      return
    }
    const el = targetEl(step.target)
    if (!el) {
      setBox(null)
      return
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const measure = () => {
      const r = el.getBoundingClientRect()
      setBox({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 })
    }
    measure()
    // 元素大小改變（例如發牌動畫剛結束、排版還在調整）時也重新量
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    const late = setTimeout(measure, 350)
    window.addEventListener('resize', measure)
    window.addEventListener('scroll', measure, true)
    return () => {
      ro.disconnect()
      clearTimeout(late)
      window.removeEventListener('resize', measure)
      window.removeEventListener('scroll', measure, true)
    }
  }, [step])

  useEffect(() => {
    cardRef.current?.focus()
  }, [idx])

  const go = (dir: 1 | -1) => {
    const next = findStep(steps, idx + dir, dir, exists)
    if (next === null) {
      if (dir === 1) onClose()
      return
    }
    setIdx(next)
  }
  // 畫面上找得到的步驟（進度用這個算，跳過的步驟不算）
  const shown = steps.flatMap((s, i) => (s.target === undefined || exists(s.target) ? [i] : []))
  const isLast = findStep(steps, idx + 1, 1, exists) === null
  const isFirst = findStep(steps, idx - 1, -1, exists) === null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  // 說明卡：放在框框下面，放不下就放上面；左右不超出畫面。沒有框框時放正中間。
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(CARD_W, vw - 24)
  let cardStyle: React.CSSProperties
  if (box) {
    const left = Math.max(12, Math.min(vw - width - 12, box.left + box.width / 2 - width / 2))
    const below = box.top + box.height + GAP
    cardStyle = below + 180 < vh ? { top: below, left, width } : { bottom: Math.max(12, vh - box.top + GAP), left, width }
  } else {
    cardStyle = { top: '50%', left: '50%', width, transform: 'translate(-50%, -50%)' }
  }

  return (
    <div className="tour-layer">
      {box ? (
        <div className="tour-spot" style={{ top: box.top, left: box.left, width: box.width, height: box.height }} aria-hidden="true" />
      ) : (
        <div className="tour-dim" aria-hidden="true" />
      )}
      <div className="tour-card" style={cardStyle} role="dialog" aria-modal="true" aria-labelledby="tour-title" tabIndex={-1} ref={cardRef}>
        <span className="tour-progress">
          {shown.indexOf(idx) + 1} / {shown.length}
        </span>
        <h2 id="tour-title">{step.title}</h2>
        <p>{step.text}</p>
        <div className="tour-actions">
          <button type="button" className="link-button" onClick={onClose}>
            跳過導覽
          </button>
          <span className="tour-nav">
            {!isFirst && (
              <button type="button" onClick={() => go(-1)}>
                上一步
              </button>
            )}
            <button type="button" className="primary" onClick={() => go(1)}>
              {isLast ? '開始吧' : '下一步'}
            </button>
          </span>
        </div>
      </div>
    </div>
  )
}
