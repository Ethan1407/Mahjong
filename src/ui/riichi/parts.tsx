/**
 * 日麻畫面共用的小元件：牌（含赤五）、副露、座位名稱。牌桌和復盤畫面都用。
 */
import { isRed, kindOf, tileName, type RMeld, type Tile as TileId } from '../../riichi'
import { Tile, type TileSize } from '../Tile'
import { HUMAN } from './useRiichiGame'

const REL_NAMES4 = ['你', '下家', '對家', '上家']
const REL_NAMES3 = ['你', '下家', '上家']
/** 座位相對於你的稱呼。players：人數（三麻沒有對家）。 */
export const seatName = (seat: number, players = 4) => (players === 3 ? REL_NAMES3 : REL_NAMES4)[(seat - HUMAN + players) % players]
/** 座位在畫面上的位置：四麻 下右上左；三麻 下右左。 */
export const seatPos = (seat: number, players = 4) =>
  (players === 3 ? (['bottom', 'right', 'left'] as const) : (['bottom', 'right', 'top', 'left'] as const))[(seat - HUMAN + players) % players]

/** 日麻的牌（實體牌，可能是赤五）。 */
export function RTile({ t, size = 'sm', ...rest }: { t: TileId; size?: TileSize } & Omit<React.ComponentProps<typeof Tile>, 'tile' | 'size'>) {
  return <Tile tile={kindOf(t)} red={isRed(t)} size={size} title={tileName(t)} {...rest} />
}

export function MeldView({ m, owner, size, players = 4 }: { m: RMeld; owner: number; size: TileSize; players?: number }) {
  if (m.type === 'ankan') {
    return (
      <span className="meld" title="暗槓">
        {m.tiles.map((t, i) => (i === 0 || i === 3 ? <Tile key={i} back size={size} /> : <RTile key={i} t={t} size={size} />))}
      </span>
    )
  }
  const fromRel = m.from === undefined ? 0 : (m.from - owner + players) % players
  const label = `${{ chi: '吃', pon: '碰', minkan: '明槓', kakan: '加槓' }[m.type]}（${m.from !== undefined ? seatName(m.from, players) : ''}的牌）`
  return (
    <span className="meld" title={label} aria-label={label}>
      {m.tiles.map((t, i) => (
        <RTile key={i} t={t} size={size} sideways={m.called !== undefined && t === m.called && i === m.tiles.indexOf(m.called) && fromRel !== 0} />
      ))}
    </span>
  )
}

/** 拔出來的北（三麻）。 */
export function KitaView({ tiles, size }: { tiles: TileId[]; size: TileSize }) {
  if (tiles.length === 0) return null
  const label = `拔北 ${tiles.length} 張（北寶 ${tiles.length} 翻）`
  return (
    <span className="meld kita-meld" title={label} aria-label={label}>
      {tiles.map((t, i) => (
        <RTile key={i} t={t} size={size} />
      ))}
    </span>
  )
}
