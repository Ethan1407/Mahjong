/**
 * 評估 AI 解說：讓機器人打幾局，挑出座位 0 的失誤，請 Claude 解說，統計有多少解說通過檢查
 * （牌名、數字都和計算結果一致）。沒通過的會印出來，方便調整提示詞。
 *
 * 會呼叫 Claude API、需要 ANTHROPIC_API_KEY，而且會花錢（每一手一次請求）。
 * 用法：npm run eval:explain -- [幾手，預設 20]
 */
import { createRng } from '../src/engine'
import { efficiencyBot, playOutRound, randomBot, recordOf, startRound } from '../src/game'
import { reviewRound } from '../src/analysis/review'
import { explainStep } from '../src/explain/service'
import { EXPLAIN_MODEL, makeAsk } from '../server/claude'

const want = Number(process.argv[2] ?? 20)
const ask = makeAsk()
if (!ask) {
  console.error('沒有設定 ANTHROPIC_API_KEY')
  process.exit(1)
}

let tried = 0
let passed = 0
for (let seed = 100; tried < want; seed++) {
  // 座位 0 用隨機出牌，失誤比較多；每局最多挑 2 手
  const s = playOutRound(startRound({ seed, dealer: 0, dealerStreak: 0, roundWind: 0 }), [randomBot, efficiencyBot, efficiencyBot, efficiencyBot], createRng(seed))
  const record = recordOf(s)
  const picks = reviewRound(record, 0).decisions.filter((d) => d.severity !== 'none').slice(0, 2)
  for (const d of picks) {
    if (tried >= want) break
    tried++
    const r = await explainStep({ record, stepIndex: d.stepIndex }, ask)
    if (r.source === 'ai') passed++
    console.log(`\n#${tried} 第 ${r.facts.turn} 巡打${r.facts.played}（${r.facts.severityName}）→ ${r.source === 'ai' ? '通過' : `沒通過：${r.note}`}`)
    if (r.check && !r.check.ok) console.log('  多出的牌：', r.check.unknownTiles, '多出的數字：', r.check.unknownNumbers)
    console.log('  ' + r.text)
  }
}
console.log(`\n模型 ${EXPLAIN_MODEL}：${tried} 手中有 ${passed} 手通過檢查（${((passed / tried) * 100).toFixed(0)}%）`)
