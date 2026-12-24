/**
 * 日麻畫面共用的小元件：牌（含赤五）、副露、座位名稱。牌桌和復盤畫面都用。
 */
import { isRed, kindOf, tileName, type RMeld, type Tile as TileId } from '../../riichi'
import { Tile, type TileSize } from '../Tile'
import { HUMAN } from './useRiichiGame'

const REL_NAMES = ['你', '下家', '對家', '上家']
export const seatName = (seat: number) => REL_NAMES[(seat - HUMAN + 4) % 4]

/** 日麻的牌（實體牌，可能是赤五）。 */
export function RTile({ t, size = 'sm', ...rest }: { t: TileId; size?: TileSize } & Omit<React.ComponentProps<typeof Tile>, 'tile' | 'size'>) {
  return <Tile tile={kindOf(t)} red={isRed(t)} size={size} title={tileName(t)} {...rest} />
}

export function MeldView({ m, owner, size }: { m: RMeld; owner: number; size: TileSize }) {
  if (m.type === 'ankan') {
    return (
      <span className="meld" title="暗槓">
        {m.tiles.map((t, i) => (i === 0 || i === 3 ? <Tile key={i} back size={size} /> : <RTile key={i} t={t} size={size} />))}
      </span>
    )
  }
  const fromRel = m.from === undefined ? 0 : (m.from - owner + 4) % 4
  const label = `${{ chi: '吃', pon: '碰', minkan: '明槓', kakan: '加槓' }[m.type]}（${m.from !== undefined ? seatName(m.from) : ''}的牌）`
  return (
    <span className="meld" title={label} aria-label={label}>
      {m.tiles.map((t, i) => (
        <RTile key={i} t={t} size={size} sideways={m.called !== undefined && t === m.called && i === m.tiles.indexOf(m.called) && fromRel !== 0} />
      ))}
    </span>
  )
}
