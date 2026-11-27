import { DEFAULT_TAI, MAX_TAI, RULE_PRESETS, TAI_INFO, diffTai, matchPreset, resolveTai, type TaiInfo, type TaiTable } from '../engine'

const GROUPS: TaiInfo['group'][] = ['莊家', '基本', '組合', '大牌', '特殊']

/**
 * 台數規則設定：選一種常見家規，或逐項調整台數（0 = 不算）。
 * `value` 只放和預設不同的台型。
 */
export function RuleSettings({ value, onChange }: { value: Partial<TaiTable>; onChange: (v: Partial<TaiTable>) => void }) {
  const table = resolveTai(value)
  const preset = matchPreset(value)
  const changed = Object.keys(diffTai(value)).length

  const set = (key: keyof TaiTable, raw: string) => {
    const n = raw === '' ? 0 : Math.round(Number(raw))
    if (!Number.isFinite(n)) return
    onChange(diffTai({ ...table, [key]: Math.min(MAX_TAI, Math.max(0, n)) }))
  }

  return (
    <div className="rule-settings">
      <div className="option-grid stakes" role="radiogroup" aria-label="家規">
        {RULE_PRESETS.map((p) => {
          const selected = preset?.id === p.id
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`option-card${selected ? ' selected' : ''}`}
              onClick={() => onChange(diffTai(p.tai))}
            >
              <span className="option-title">{p.name}</span>
              <span className="option-desc">{p.description}</span>
            </button>
          )
        })}
      </div>
      <details className="rule-table">
        <summary>
          逐項調整台數{preset ? '' : '（自訂）'}
          {changed > 0 && <span className="section-note">　和預設不同：{changed} 項</span>}
        </summary>
        <p className="section-note">設成 0 就是不算這個台型；有「取代」關係的台型（例如大三元取代三元刻），大的設 0 時改算小的。</p>
        {GROUPS.map((g) => (
          <fieldset key={g}>
            <legend>{g}</legend>
            {TAI_INFO.filter((i) => i.group === g).map((i) => (
              <label key={i.key} className={table[i.key] !== DEFAULT_TAI[i.key] ? 'changed' : undefined} title={i.note}>
                <span>{i.name}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={MAX_TAI}
                  value={table[i.key]}
                  onFocus={(e) => e.target.select()}
                  onChange={(e) => set(i.key, e.target.value)}
                  aria-describedby={i.note ? `tai-note-${i.key}` : undefined}
                />
                {i.note && (
                  <small id={`tai-note-${i.key}`} className="rule-note">
                    {i.note}
                  </small>
                )}
              </label>
            ))}
          </fieldset>
        ))}
        {changed > 0 && (
          <button type="button" className="profile-link" onClick={() => onChange({})}>
            全部恢復預設
          </button>
        )}
      </details>
    </div>
  )
}
