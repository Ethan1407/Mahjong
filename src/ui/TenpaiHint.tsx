/**
 * 聽牌提示卡（浮在手牌上方）：摸牌後打一張就能聽牌時，比較每一種聽法。
 * 點一列就選那張牌（再點一次手牌或按「打出」才會真的打出去）。
 */
import { useState } from 'react'
import { tileName, type Tile as TileId } from '../engine'
import type { TenpaiAnalysis, TenpaiOption, WaitInfo } from '../analysis/tenpaiAnalysis'
import { Tile } from './Tile'

/** 一開始列出幾種，其他的收起來。 */
const SHOW_FIRST = 3

const pct = (x: number) => (x <= 0 ? '0%' : x < 0.01 ? '不到 1%' : `約 ${Math.round(x * 100)}%`)

function chanceLevel(x: number): 'high' | 'mid' | 'low' {
  if (x >= 0.4) return 'high'
  if (x >= 0.2) return 'mid'
  return 'low'
}
const LEVEL_TEXT = { high: '機會高', mid: '機會中', low: '機會低' } as const

function waitNote(w: WaitInfo): string {
  if (w.left === 0) return `${tileName(w.tile)}：已經全部看得到了，等不到`
  const easy = w.outflow >= 0.6 ? '，別人比較常打出來' : w.outflow < 0.45 ? '，中張別人常自己留著用' : ''
  const tai = w.ronTai === w.tsumoTai ? `${w.ronTai} 台` : `胡別人 ${w.ronTai} 台／自摸 ${w.tsumoTai} 台`
  return `${tileName(w.tile)}：還剩 ${w.left} 張${easy}。胡這張 ${tai}（不含莊家）`
}

export function TenpaiHint({ analysis, onPick }: { analysis: TenpaiAnalysis; onPick: (t: TileId) => void }) {
  const [collapsed, setCollapsed] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const { options, best, bigger } = analysis
  const list = showAll ? options : options.slice(0, SHOW_FIRST)

  if (collapsed) {
    return (
      <button type="button" className="tenpai-hint collapsed" onClick={() => setCollapsed(false)} aria-expanded={false}>
        聽牌提示：打 {tileName(best.discard)} 最有機會 ▲
      </button>
    )
  }

  return (
    <div className="tenpai-hint" role="region" aria-label="聽牌提示" aria-live="polite">
      <div className="hint-head">
        <strong>打一張就聽牌！</strong>
        <span className="hint-muted tenpai-sub">
          有 {options.length} 種打法可以聽，點一列選那張牌
        </span>
        <button type="button" className="link-button tenpai-close" onClick={() => setCollapsed(true)} aria-label="收起聽牌提示">
          收起 ▼
        </button>
      </div>

      <ul className="tenpai-list">
        {list.map((o) => (
          <OptionRow key={o.discard} o={o} isBest={o === best} onPick={onPick} />
        ))}
      </ul>
      {options.length > SHOW_FIRST && (
        <button type="button" className="link-button hint-toggle" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}>
          {showAll ? '只看前幾種 ▲' : `看全部 ${options.length} 種 ▼`}
        </button>
      )}

      {bigger && (
        <p className="tenpai-bigger">
          想拚台數：打 {tileName(bigger.discard)} 最多可以胡 {bigger.maxTai} 台（比 {tileName(best.discard)} 多{' '}
          {bigger.maxTai - best.maxTai} 台），但機會比較低（{pct(bigger.chance)} 對 {pct(best.chance)}）。
        </p>
      )}
      <p className="hint-note">
        機會是粗估：看還剩幾張、別人容不容易打出來、牌牆還剩多少，也扣掉了被別人先胡走的可能。台數不含莊家。滑鼠移到聽的牌上看細節。
      </p>
    </div>
  )
}

function OptionRow({ o, isBest, onPick }: { o: TenpaiOption; isBest: boolean; onPick: (t: TileId) => void }) {
  const level = chanceLevel(o.chance)
  return (
    <li className={`tenpai-row${isBest ? ' best' : ''}`}>
      <button type="button" className="tenpai-pick" onClick={() => onPick(o.discard)} aria-label={`選 ${tileName(o.discard)}`}>
        <span className="tenpai-label">打</span>
        <Tile tile={o.discard} size="sm" />
      </button>
      <div className="tenpai-body">
        <div className="tenpai-waits">
          <span className="tenpai-label">聽</span>
          {o.waits.map((w) => (
            <span key={w.tile} className={`tenpai-wait${w.left === 0 ? ' dead' : ''}`}>
              <Tile tile={w.tile} size="xs" note={waitNote(w)} dim={w.left === 0} />
              <span className="tenpai-left">剩{w.left}</span>
            </span>
          ))}
        </div>
        <div className="tenpai-stats">
          <span className={`chance-chip ${level}`}>
            {LEVEL_TEXT[level]}（{pct(o.chance)}）
          </span>
          <span>共剩 {o.left} 張</span>
          <span>最多 {o.maxTai} 台</span>
          {isBest && <span className="tenpai-best">最有機會胡</span>}
        </div>
        {o.notes.length > 0 && <div className="tenpai-notes">{o.notes.join('；')}</div>}
      </div>
    </li>
  )
}
