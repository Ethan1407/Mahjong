/**
 * 數據表：桌面上是一般的表格；手機上（窄螢幕）每一列變成一張小卡片，
 * 第一欄當卡片標題，其他欄位兩兩一排，數值上方標欄位名稱（樣式在 styles.css 的 .stat-table.stack）。
 */
import type { ReactNode } from 'react'

export interface StatCell {
  content: ReactNode
  /** 例如 pos / neg（輸贏的顏色）。 */
  className?: string
}

export interface StatRow {
  key: string
  cells: (ReactNode | StatCell)[]
}

const isCell = (c: ReactNode | StatCell): c is StatCell => typeof c === 'object' && c !== null && 'content' in c

export function StatTable({ columns, rows }: { columns: string[]; rows: StatRow[] }) {
  return (
    <table className="stat-table stack">
      <thead>
        <tr>
          {columns.map((c, i) => (
            <th key={i} scope="col">
              {c}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.key}>
            {r.cells.map((c, i) => {
              const cell = isCell(c) ? c : { content: c }
              return (
                <td key={i} className={cell.className} data-label={columns[i]}>
                  {cell.content}
                </td>
              )
            })}
          </tr>
        ))}
      </tbody>
    </table>
  )
}
