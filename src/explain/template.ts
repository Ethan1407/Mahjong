/**
 * 模板解說：不用 LLM，直接用固定句型把事實寫成白話。
 * 沒有 API 金鑰、連不上、或 LLM 的解說沒通過檢查時，都用這個。
 */
import type { ClaimFact, ExplainFacts, OptionFact } from './facts'

function optionText(o: OptionFact): string {
  const odds = o.winPct !== null ? `，模擬胡牌機率約 ${o.winPct}%` : ''
  const after = o.shanten <= 0 ? '就聽牌' : `是 ${o.shanten} 向聽`
  return `打${o.tile}之後${after}，有效進張 ${o.effective} 張，放槍風險${o.risk}${odds}`
}

function claimText(c: ClaimFact): string {
  const after = c.shanten <= 0 ? '就聽牌' : `是 ${c.shanten} 向聽`
  const then = c.thenDiscard ? `（再打${c.thenDiscard}）` : ''
  const tai = c.gainedTai.length > 0 ? `，有${c.gainedTai.join('、')}` : ''
  const menqing = c.losesMenqing ? '，但會失去門清' : ''
  const odds = c.winPct !== null ? `，模擬胡牌機率約 ${c.winPct}%` : ''
  return `${c.choice}${then}之後${after}，有效進張 ${c.effective} 張${tai}${menqing}${odds}`
}

function claimExplanation(f: ExplainFacts): string {
  const cl = f.claim!
  const parts: string[] = []
  const chosen = cl.choices.find((c) => c.chosen)
  const rec = cl.choices.find((c) => c.recommended)
  const what = chosen ? chosen.choice : '不喊'
  parts.push(
    `第 ${f.turn} 巡${cl.from}打出${cl.tile}，你選擇${what}，${f.severity === 'none' ? (f.defensive ? '這是防守' : '這樣判斷沒問題') : `算${f.severityName}`}。`,
  )
  for (const i of f.issues) parts.push(`${i}。`)
  if (chosen) parts.push(`你的選擇：${claimText(chosen)}。`)
  if (rec && rec !== chosen) parts.push(`建議${rec.choice}：${claimText(rec)}。`)
  if (f.defensive) parts.push('有人可能聽牌了，你還差很遠，不喊就不用多打一張牌，比較不會放槍。')
  for (const c of f.categories) parts.push(`這是「${c.name}」：${c.hint}。`)
  return parts.join('').replace(/。。/g, '。')
}

export function templateExplanation(f: ExplainFacts): string {
  if (f.kind === 'claim' && f.claim) return claimExplanation(f)
  const parts: string[] = []
  if (f.kind === 'pass-win') {
    parts.push(`第 ${f.turn} 巡：${f.issues[0] ?? '你放過了可以胡的牌'}。`)
    parts.push('能胡的時候就要胡，等下一張不一定等得到，別人也可能先胡。')
    return parts.join('')
  }
  const played = f.options.find((o) => o.played)
  const fastest = f.options.find((o) => o.fastest)
  const rec = f.recommendation
  if (f.severity === 'none') {
    parts.push(`第 ${f.turn} 巡你打${f.played}，這一手${f.defensive ? '是防守' : '打得不錯'}。`)
    if (f.defensive) parts.push('對手有威脅，你改打比較安全的牌，雖然慢一點，但不容易放槍。')
    if (played) parts.push(`${optionText(played)}。`)
    return parts.join('')
  }
  parts.push(`第 ${f.turn} 巡你打${f.played}，算${f.severityName}。`)
  for (const i of f.issues) parts.push(`${i}。`)
  if (played) parts.push(`你的打法：${optionText(played)}。`)
  if (fastest && fastest !== played) parts.push(`牌效最好的打法：${optionText(fastest)}。`)
  if (rec?.tile && rec.tile !== fastest?.tile && rec.tile !== f.played) parts.push(`綜合建議打${rec.tile}：${rec.reason}。`)
  for (const c of f.categories) parts.push(`這是「${c.name}」：${c.hint}。`)
  return parts.join('').replace(/。。/g, '。')
}
