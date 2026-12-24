import { useState } from 'react'
import { tileName, type Tile as TileId } from '../engine'
import { analyzeHand } from '../recognize/analyzeHand'
import { checkHand, formatTiles, tryParseTiles, type RecognizedHand } from '../recognize/parse'
import type { RecognizedRiichiHand } from '../recognize/riichiParse'
import { RiichiHandPanel } from './riichi/RiichiHandPanel'
import { DecorMenu } from './DecorMenu'
import { TileRow } from './Tile'

/** 圖片最多幾個位元組（Claude 單張圖片上限約 5 MB）。 */
const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const afterText = (s: number) => (s < 0 ? '胡牌' : s === 0 ? '聽牌' : `${s} 向聽`)

function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(new Error('讀不到圖片'))
    r.readAsDataURL(file)
  })
}

type HandVariant = 'taiwan16' | 'riichi' | 'sanma'

const HAND_VARIANTS: { id: HandVariant; name: string }[] = [
  { id: 'taiwan16', name: '台灣麻將' },
  { id: 'riichi', name: '日本麻將' },
  { id: 'sanma', name: '三人麻將' },
]

/**
 * 手牌分析：上傳線上麻將的截圖讓 AI 辨識手牌，或直接輸入，然後用規則引擎分析該打哪張。
 * AI 只負責「看牌」；分析一律由規則引擎計算，辨識錯了可以直接修改輸入框。
 * 台麻、日麻、三麻各用自己的辨識格式和規則引擎（日麻的部分在 RiichiHandPanel）。
 */
export function HandAnalysisScreen({ onBack }: { onBack: () => void }) {
  const [handText, setHandText] = useState('')
  const [meldText, setMeldText] = useState('')
  const [flowerText, setFlowerText] = useState('')
  const [preview, setPreview] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [warnings, setWarnings] = useState<string[]>([])
  const [variant, setVariant] = useState<HandVariant>('taiwan16')
  const [riichiRecognized, setRiichiRecognized] = useState<{ data: RecognizedRiichiHand; nonce: number } | null>(null)

  const hand = tryParseTiles(handText)
  const meldGroups = meldText.split(/[,，、;；]/).map((g) => g.trim()).filter(Boolean)
  const melds = meldGroups.map(tryParseTiles)
  const flowers = tryParseTiles(flowerText)
  const parsedOk = hand !== null && melds.every((m) => m !== null) && flowers !== null
  const meldTiles = parsedOk ? (melds as TileId[][]) : []

  // 分析不到一毫秒，每次輸入直接重算
  const ready = parsedOk && hand!.length > 0
  const problems = ready ? checkHand(hand!, meldTiles, flowers!) : []
  const analysis = ready ? analyzeHand(hand!, meldTiles) : null

  const upload = async (file: File | undefined) => {
    if (!file) return
    setError(null)
    setWarnings([])
    if (!file.type.startsWith('image/')) return setError('請選擇圖片檔')
    if (file.size > MAX_IMAGE_BYTES) return setError('圖片太大（上限 5 MB），請裁切或壓縮後再試')
    setPreview((old) => {
      if (old) URL.revokeObjectURL(old)
      return URL.createObjectURL(file)
    })
    setBusy(true)
    try {
      const image = await readAsBase64(file)
      const res = await fetch('/api/recognize', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ image, mediaType: file.type, variant }),
      })
      const data = (await res.json().catch(() => null)) as ((RecognizedHand | RecognizedRiichiHand) & { error?: string }) | null
      if (!res.ok || !data || data.error) throw new Error(data?.error ?? (res.status === 404 ? '這個環境沒有辨識服務，請改用手動輸入' : '辨識失敗'))
      if (variant !== 'taiwan16') {
        setRiichiRecognized({ data: data as RecognizedRiichiHand, nonce: Date.now() })
        setWarnings(data.warnings)
        return
      }
      if (!('flowers' in data)) throw new Error('辨識結果格式不正確')
      setHandText(formatTiles(data.hand))
      setMeldText(data.melds.map(formatTiles).join('，'))
      setFlowerText(formatTiles(data.flowers))
      setWarnings(data.warnings)
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="setup hand-analysis">
      <header className="setup-header">
        <div className="header-tools">
          <DecorMenu />
        </div>
        <button type="button" className="profile-back" onClick={onBack}>
          ← 返回
        </button>
        <h1>手牌分析</h1>
        <p>上傳線上麻將的截圖，AI 會讀出你的手牌；也可以直接輸入。該打哪張由規則引擎計算，不是 AI 猜的。</p>
      </header>

      <section aria-labelledby="ha-variant">
        <h2 id="ha-variant">玩法</h2>
        <div className="option-grid stakes" role="radiogroup" aria-label="玩法">
          {HAND_VARIANTS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={variant === v.id}
              className={`option-card${variant === v.id ? ' selected' : ''}`}
              onClick={() => {
                setVariant(v.id)
                setRiichiRecognized(null)
                setWarnings([])
                setError(null)
              }}
              disabled={busy}
            >
              <span className="option-title">{v.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section aria-labelledby="ha-upload">
        <h2 id="ha-upload">截圖辨識</h2>
        <label className="upload-box">
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" disabled={busy} onChange={(e) => upload(e.target.files?.[0])} />
          <span>{busy ? '辨識中…（大約 10–30 秒）' : '選擇截圖（PNG／JPEG，5 MB 以內）'}</span>
        </label>
        <p className="section-note">圖片會傳到伺服器交給 Claude 辨識，不會儲存。辨識不一定完全正確，請對照截圖檢查下面的牌。</p>
        {preview && <img className="upload-preview" src={preview} alt="上傳的截圖" />}
        {error && (
          <p className="shop-message no" role="alert">
            {error}
          </p>
        )}
        {warnings.length > 0 && (
          <ul className="ha-warnings" role="status">
            {warnings.map((w) => (
              <li key={w}>⚠ {w}</li>
            ))}
          </ul>
        )}
      </section>

      {variant !== 'taiwan16' && <RiichiHandPanel key={variant} players={variant === 'sanma' ? 3 : 4} recognized={riichiRecognized} />}

      {variant === 'taiwan16' && (
        <section aria-labelledby="ha-input">
          <h2 id="ha-input">手牌</h2>
          <p className="section-note">
            簡寫：m 萬、p 筒、s 條、z 字（1–7 = 東南西北中發白）、f 花（1–8 = 春夏秋冬梅蘭竹菊）。例如 <code>123m 456p 789s 11z</code>。副露每組用逗號分開。
          </p>
          <div className="ha-fields">
            <label>
              暗手
              <input value={handText} onChange={(e) => setHandText(e.target.value)} placeholder="123m 456p 789s 1122z …" aria-invalid={hand === null} />
            </label>
            <label>
              副露
              <input value={meldText} onChange={(e) => setMeldText(e.target.value)} placeholder="555z，789m" aria-invalid={melds.some((m) => m === null)} />
            </label>
            <label>
              花牌
              <input value={flowerText} onChange={(e) => setFlowerText(e.target.value)} placeholder="1f 5f" aria-invalid={flowers === null} />
            </label>
          </div>
          {!parsedOk && <p className="shop-message no">有看不懂的牌，請檢查格式（例如 1–9m、1–7z）。</p>}
          {parsedOk && hand!.length > 0 && (
            <div className="ha-tiles">
              <TileRow tiles={hand!} size="md" />
              {meldTiles.map((m, i) => (
                <TileRow key={i} tiles={m} size="sm" />
              ))}
              {flowers!.length > 0 && <TileRow tiles={flowers!} size="xs" />}
            </div>
          )}
          {problems.length > 0 && (
            <ul className="ha-warnings">
              {problems.map((p) => (
                <li key={p}>⚠ {p}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {variant === 'taiwan16' && analysis && (
        <section aria-labelledby="ha-result">
          <h2 id="ha-result">分析</h2>
          {analysis.kind === 'invalid' && <p>{analysis.reason}</p>}
          {analysis.kind === 'win' && <p className="ha-win">已經胡牌了！</p>}
          {analysis.kind === 'wait' && (
            <div>
              <p>
                目前 <strong>{afterText(analysis.shanten)}</strong>
                {analysis.shanten === 0
                  ? `，聽 ${analysis.waits.map(tileName).join('、')}（還剩 ${analysis.effectiveCount} 張）`
                  : `，有效進張 ${analysis.effective.length} 種、${analysis.effectiveCount} 張`}
              </p>
              <TileRow tiles={analysis.effective} size="sm" />
            </div>
          )}
          {analysis.kind === 'discard' && (
            <table className="stat-table ha-table">
              <thead>
                <tr>
                  <th>打</th>
                  <th>打完</th>
                  <th>進張</th>
                  <th>摸到這些會前進</th>
                </tr>
              </thead>
              <tbody>
                {analysis.options.slice(0, 8).map((o, i) => (
                  <tr key={o.tile} className={i === 0 ? 'best' : undefined}>
                    <td>
                      <TileRow tiles={[o.tile]} size="sm" />
                      {i === 0 && <span className="badge">建議</span>}
                    </td>
                    <td>{afterText(o.shanten)}</td>
                    <td>
                      {o.effective.length} 種 {o.effectiveCount} 張
                    </td>
                    <td>{o.shanten === 0 ? `聽 ${o.waits.map(tileName).join('、')}` : <TileRow tiles={o.effective} size="xs" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="section-note">只看得到這一手牌，所以只算進攻效率（向聽數、進張）；放槍風險要看牌河，請在對局中用「打牌分析」。</p>
        </section>
      )}
    </main>
  )
}
