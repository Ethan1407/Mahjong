import { useState } from 'react'
import { DIFFICULTIES, type Difficulty } from '../difficulty'
import { VARIANTS, type VariantId } from '../variants'
import {
  CUSTOM_LIMITS,
  DEFAULT_CUSTOM,
  STAKES,
  STARTING_BALANCE,
  cleanAmount,
  formatChips,
  formatMoney,
  loadWallet,
  netChips,
  type CustomStake,
  type StakeId,
} from '../wallet'
import { AssistToggles, useAssist } from './assist'
import { DecorMenu } from './DecorMenu'
import { RuleSettings } from './RuleSettings'
import { Tour, useTour } from './Tour'
import { diffTai, type TaiTable } from '../engine'
import { RIICHI_PRESETS, SANMA_PRESETS, type RiichiPreset } from '../riichi/rules'

export interface GameSettings {
  variant: VariantId
  difficulty: Difficulty
  stake: StakeId
  /** 自行設定的金額（選「自行設定」時才用）。 */
  custom: CustomStake
  /** 台數規則：只放和預設不同的台型。 */
  tai: Partial<TaiTable>
  /** 日麻的規則：預設組合與場數。 */
  riichi: RiichiSettings
  /** 三麻的規則：預設組合與場數。 */
  sanma: RiichiSettings
}

export interface RiichiSettings {
  preset: string
  length: 'tonpuu' | 'hanchan'
}

export const DEFAULT_RIICHI_SETTINGS: RiichiSettings = { preset: 'majsoul', length: 'hanchan' }

/** 日麻設定 → 規則引擎的規則。 */
export function riichiRulesFrom(s: RiichiSettings) {
  const preset = RIICHI_PRESETS.find((p) => p.id === s.preset) ?? RIICHI_PRESETS[0]
  return { ...preset.rules, length: s.length }
}

export const DEFAULT_SANMA_SETTINGS: RiichiSettings = { preset: 'majsoul-sanma', length: 'hanchan' }

/** 三麻設定 → 規則引擎的規則。 */
export function sanmaRulesFrom(s: RiichiSettings) {
  const preset = SANMA_PRESETS.find((p) => p.id === s.preset) ?? SANMA_PRESETS[0]
  return { ...preset.rules, length: s.length }
}

/** 日麻類的玩法（四麻、三麻）：用點數計分，不算籌碼。 */
const isRiichiLike = (v: VariantId) => v === 'riichi' || v === 'sanma'

const STORAGE_KEY = 'mahjong.settings'

/** 記住上次的選擇（只是方便用，讀不到就用預設值）。 */
export function loadSettings(): GameSettings {
  const fallback: GameSettings = { variant: 'taiwan16', difficulty: 'normal', stake: 'free', custom: DEFAULT_CUSTOM, tai: {}, riichi: DEFAULT_RIICHI_SETTINGS, sanma: DEFAULT_SANMA_SETTINGS }
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<GameSettings> | null
    const variant = VARIANTS.find((v) => v.id === saved?.variant && v.available)?.id ?? fallback.variant
    const difficulty = DIFFICULTIES.find((d) => d.id === saved?.difficulty)?.id ?? fallback.difficulty
    const stake = STAKES.find((s) => s.id === saved?.stake)?.id ?? fallback.stake
    const custom = {
      base: cleanAmount(Number(saved?.custom?.base), DEFAULT_CUSTOM.base),
      perTai: cleanAmount(Number(saved?.custom?.perTai), DEFAULT_CUSTOM.perTai),
    }
    const tai = saved?.tai && typeof saved.tai === 'object' ? diffTai(saved.tai) : {}
    const riichi: RiichiSettings = {
      preset: RIICHI_PRESETS.find((p) => p.id === saved?.riichi?.preset)?.id ?? DEFAULT_RIICHI_SETTINGS.preset,
      length: saved?.riichi?.length === 'tonpuu' ? 'tonpuu' : 'hanchan',
    }
    const sanma: RiichiSettings = {
      preset: SANMA_PRESETS.find((p) => p.id === saved?.sanma?.preset)?.id ?? DEFAULT_SANMA_SETTINGS.preset,
      length: saved?.sanma?.length === 'tonpuu' ? 'tonpuu' : 'hanchan',
    }
    return { variant, difficulty, stake, custom, tai, riichi, sanma }
  } catch {
    return fallback
  }
}

function saveSettings(s: GameSettings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s))
  } catch {
    // 無痕模式等情況下無法儲存，忽略即可
  }
}

export function SetupScreen({
  onStart,
  onProfile,
  onShop,
  onHand,
}: {
  onStart: (s: GameSettings) => void
  onProfile: () => void
  onShop: () => void
  onHand: () => void
}) {
  const [settings, setSettings] = useState<GameSettings>(loadSettings)
  const [assist, updateAssist] = useAssist()
  // 第一次打開時自動介紹畫面；右上角的「導覽」可以重看
  const tour = useTour('home', true)
  const [wallet] = useState(loadWallet)
  const net = netChips(wallet)

  const start = () => {
    const clean = {
      ...settings,
      custom: {
        base: cleanAmount(settings.custom.base, DEFAULT_CUSTOM.base),
        perTai: cleanAmount(settings.custom.perTai, DEFAULT_CUSTOM.perTai),
      },
    }
    saveSettings(clean)
    onStart(clean)
  }

  return (
    <main className="setup">
      <header className="setup-header">
        <div className="header-tools" data-tour="tools">
          <button type="button" className="profile-link" onClick={tour.start}>
            導覽
          </button>
          <DecorMenu onShop={onShop} />
          <button type="button" className="profile-link" onClick={onHand}>
            手牌分析
          </button>
          <button type="button" className="profile-link" onClick={onShop}>
            商店
          </button>
          <button type="button" className="profile-link" onClick={onProfile}>
            個人中心
          </button>
        </div>
        <h1>麻將教練</h1>
        <p>和機器人打台灣麻將、日本麻將或三人麻將，每打一張牌都告訴你它的機會成本與放槍風險。</p>
      </header>

      <section aria-labelledby="variant-title" data-tour="variant">
        <h2 id="variant-title">選擇玩法</h2>
        <div className="option-grid variants" role="radiogroup" aria-labelledby="variant-title">
          {VARIANTS.map((v) => {
            const selected = settings.variant === v.id
            return (
              <button
                key={v.id}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={!v.available}
                className={`option-card${selected ? ' selected' : ''}`}
                onClick={() => setSettings((s) => ({ ...s, variant: v.id }))}
              >
                <span className="option-title">
                  {v.name}
                  <span className="option-subtitle">{v.subtitle}</span>
                  {!v.available && <span className="badge">即將推出</span>}
                </span>
                <span className="option-desc">{v.description}</span>
                <ul className="option-points">
                  {v.highlights.map((h) => (
                    <li key={h}>{h}</li>
                  ))}
                </ul>
              </button>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="difficulty-title" data-tour="difficulty">
        <h2 id="difficulty-title">機器人模式</h2>
        <p className="section-note">難度只改變機器人的打法；發牌和摸牌一律隨機，不會因為選簡單就拿到比較好的牌。</p>
        <div className="option-grid difficulties" role="radiogroup" aria-labelledby="difficulty-title">
          {DIFFICULTIES.map((d) => {
            const selected = settings.difficulty === d.id
            return (
              <button
                key={d.id}
                type="button"
                role="radio"
                aria-checked={selected}
                className={`option-card${selected ? ' selected' : ''}`}
                onClick={() => setSettings((s) => ({ ...s, difficulty: d.id }))}
              >
                <span className="option-title">{d.name}</span>
                <span className="option-desc">{d.description}</span>
              </button>
            )
          })}
        </div>
      </section>

      {settings.difficulty !== 'tutorial' && settings.variant === 'riichi' && (
        <RiichiRuleSection value={settings.riichi} onChange={(riichi) => setSettings((s) => ({ ...s, riichi }))} />
      )}
      {settings.difficulty !== 'tutorial' && settings.variant === 'sanma' && (
        <RiichiRuleSection sanma value={settings.sanma} onChange={(sanma) => setSettings((s) => ({ ...s, sanma }))} />
      )}

      {settings.difficulty !== 'tutorial' && !isRiichiLike(settings.variant) && (
        <section aria-labelledby="stake-title">
          <h2 id="stake-title">打多少錢</h2>
          <div className="wallet-box">
            <div>
              <span className="wallet-label">我的籌碼</span>
              <strong className={`wallet-balance${wallet.balance < 0 ? ' neg' : ''}`}>{formatChips(wallet.balance)}</strong>
              <span className={`wallet-diff${net < 0 ? ' neg' : net > 0 ? ' pos' : ''}`}>
                （累計 {formatMoney(net)}
                {(wallet.refills ?? 0) > 0 && `，自動補充過 ${wallet.refills} 次`}）
              </span>
            </div>
            {wallet.records.length > 0 && (
              <details className="wallet-records">
                <summary>最近 {Math.min(wallet.records.length, 10)} 將的紀錄</summary>
                <ul>
                  {wallet.records.slice(0, 10).map((r) => (
                    <li key={r.id}>
                      <span>{new Date(r.startedAt).toLocaleString('zh-TW', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                      <span>{r.stakeName ?? STAKES.find((x) => x.id === r.stake)?.name}</span>
                      <span>{r.hands} 局</span>
                      <strong className={r.delta < 0 ? 'neg' : r.delta > 0 ? 'pos' : ''}>{formatMoney(r.delta)}</strong>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
          <p className="section-note">
            每位玩家一開始有 {formatChips(STARTING_BALANCE)} 籌碼，輸光會自動補充 {formatChips(STARTING_BALANCE)}。籌碼是遊戲用的虛擬金額，只記在這台裝置的瀏覽器裡，不會上傳；每打完一局就會記帳，中途離開也算。
          </p>
          <div className="option-grid stakes" role="radiogroup" aria-labelledby="stake-title">
            {STAKES.map((st) => {
              const selected = settings.stake === st.id
              return (
                <button
                  key={st.id}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  className={`option-card${selected ? ' selected' : ''}`}
                  onClick={() => setSettings((s) => ({ ...s, stake: st.id }))}
                >
                  <span className="option-title">{st.name}</span>
                  <span className="option-desc">{st.description}</span>
                </button>
              )
            })}
          </div>
          {settings.stake === 'custom' && (
            <div className="custom-stake">
              <label>
                底
                <input
                  type="number"
                  inputMode="numeric"
                  onFocus={(e) => e.target.select()}
                  min={CUSTOM_LIMITS.min}
                  max={CUSTOM_LIMITS.max}
                  value={settings.custom.base}
                  onChange={(e) => setSettings((s) => ({ ...s, custom: { ...s.custom, base: Number(e.target.value) } }))}
                  onBlur={() => setSettings((s) => ({ ...s, custom: { ...s.custom, base: cleanAmount(s.custom.base, DEFAULT_CUSTOM.base) } }))}
                />
              </label>
              <label>
                每台
                <input
                  type="number"
                  inputMode="numeric"
                  onFocus={(e) => e.target.select()}
                  min={CUSTOM_LIMITS.min}
                  max={CUSTOM_LIMITS.max}
                  value={settings.custom.perTai}
                  onChange={(e) => setSettings((s) => ({ ...s, custom: { ...s.custom, perTai: Number(e.target.value) } }))}
                  onBlur={() =>
                    setSettings((s) => ({ ...s, custom: { ...s.custom, perTai: cleanAmount(s.custom.perTai, DEFAULT_CUSTOM.perTai) } }))
                  }
                />
              </label>
              <span className="section-note">
                範圍 {CUSTOM_LIMITS.min}–{formatChips(CUSTOM_LIMITS.max)}。例如底 {cleanAmount(settings.custom.base, 100)}、每台{' '}
                {cleanAmount(settings.custom.perTai, 20)}：胡 3 台時放槍的人付 {cleanAmount(settings.custom.base, 100) + 3 * cleanAmount(settings.custom.perTai, 20)}。
              </span>
            </div>
          )}
        </section>
      )}

      {settings.difficulty !== 'tutorial' && !isRiichiLike(settings.variant) && (
        <section aria-labelledby="rules-title">
          <h2 id="rules-title">台數規則</h2>
          <p className="section-note">每個地方的家規不同。選一種常見的，或逐項調整；打牌分析、復盤和 AI 解說都會用同一套規則。</p>
          <RuleSettings value={settings.tai} onChange={(tai) => setSettings((s) => ({ ...s, tai }))} />
        </section>
      )}

      {settings.difficulty !== 'tutorial' && !isRiichiLike(settings.variant) && (
        <section aria-labelledby="assist-title" data-tour="assist">
          <h2 id="assist-title">輔助功能</h2>
          <p className="section-note">學習用的提示，對局中也可以從右上角的「輔助功能」隨時開關。</p>
          <div className="assist-panel">
            <AssistToggles settings={assist} update={updateAssist} />
          </div>
        </section>
      )}

      <div className="setup-actions">
        <button type="button" className="primary" onClick={start} data-tour="start">
          開始對局
        </button>
      </div>
      {tour.open && <Tour id="home" onClose={tour.close} />}
    </main>
  )
}

function RiichiRuleSection({ value, onChange, sanma = false }: { value: RiichiSettings; onChange: (v: RiichiSettings) => void; sanma?: boolean }) {
  const hands = sanma ? 3 : 4
  const lengths = [
    { id: 'hanchan', name: '半莊戰', description: `東場、南場各 ${hands} 局（連莊另計），最常見的長度。` },
    { id: 'tonpuu', name: '東風戰', description: `只打東場 ${hands} 局，大約半莊的一半時間。` },
  ] as const
  const presets: readonly RiichiPreset[] = sanma ? SANMA_PRESETS : RIICHI_PRESETS
  return (
    <section aria-labelledby="riichi-rules-title">
      <h2 id="riichi-rules-title">{sanma ? '三麻規則' : '日麻規則'}</h2>
      <p className="section-note">
        {sanma
          ? '三麻和日麻一樣用點數計分（起始 35000 點、返點 40000），不算籌碼。規則細節見「三人麻將規則」說明文件；打牌建議會用同一套規則。'
          : '日麻用點數計分（起始 25000 點），不算籌碼。規則細節見「日本麻將規則」說明文件；打牌建議會用同一套規則。'}
      </p>
      <div className="option-grid stakes" role="radiogroup" aria-label="對局長度">
        {lengths.map((l) => (
          <button
            key={l.id}
            type="button"
            role="radio"
            aria-checked={value.length === l.id}
            className={`option-card${value.length === l.id ? ' selected' : ''}`}
            onClick={() => onChange({ ...value, length: l.id })}
          >
            <span className="option-title">{l.name}</span>
            <span className="option-desc">{l.description}</span>
          </button>
        ))}
      </div>
      <div className="option-grid stakes" role="radiogroup" aria-label="規則組合">
        {presets.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={value.preset === p.id}
            className={`option-card${value.preset === p.id ? ' selected' : ''}`}
            onClick={() => onChange({ ...value, preset: p.id })}
          >
            <span className="option-title">{p.name}</span>
            <span className="option-desc">{p.note}</span>
          </button>
        ))}
      </div>
    </section>
  )
}
