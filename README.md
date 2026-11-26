# 台灣麻將教練

用來學習台灣十六張麻將的網頁：一位真人玩家對三個機器人，打牌時系統即時分析每一張牌的進攻效率與放槍風險。

- 規則規格：[docs/RULES.md](docs/RULES.md)
- 技術：Vite + React + TypeScript。所有規則、機器人與分析都在瀏覽器執行，
  建置結果是純靜態檔案，可以免費部署到 Vercel / Netlify / Cloudflare Pages / GitHub Pages。
  唯一的伺服器端功能是復盤時的「AI 解說」（Vercel 函式 `api/explain.js`），沒有它其他功能照常運作。

部署：Vercel（連結 GitHub 倉庫，推送到 main 後自動部署）。

### AI 解說

復盤時可以請 AI 把某一手的分析改寫成白話。原則是 **AI 不判斷打哪張，只負責解釋**：

1. 前端只送「牌譜 + 第幾步」，伺服器自己重播、重算分析與胡牌機率（`src/explain/facts.ts`），不收任何分析結果或文字。
2. 把算好的事實交給 Claude（`server/claude.ts`，模型 `claude-opus-5-5`）改寫成白話（提示詞在 `src/explain/prompt.ts`）。
3. 檢查解說裡的牌名和數字都出現在事實裡（`src/explain/check.ts`），沒通過、拒答或連不上就改用模板解說（`src/explain/template.ts`）。

設定：在 Vercel 專案的環境變數加上 `ANTHROPIC_API_KEY`。沒設定時只會顯示模板解說。
每按一次「請 AI 用白話解說」就是一次 API 請求（同一手不會重複問）；這個端點沒有登入或流量限制，公開部署時請在 Anthropic Console 設定花費上限。

`api/explain.js` 是由 `server/explain.ts` 打包產生的（`npm run build:api`，`npm run build` 也會順便產生），改了伺服器端程式要重新產生再提交。
本機開發時 `npm run dev` 沒有 `/api`，要測 AI 解說請用 `vercel dev`。

## 開發

```bash
npm install
npm run dev        # 本機開發伺服器
npm test           # 執行單元測試
npm run simulate   # 讓機器人自動打完整將，比較各難度的勝率（-- --bots hard,normal,easy,easy；-- --show 看一局過程與理由）
npm run calibrate  # 校準胡牌機率模擬：和機器人對局的實際結果比較（-- 400 0.5 指定局數與參數）
npm run eval:explain  # 評估 AI 解說：通過檢查的比例（會呼叫 Claude API、需要 ANTHROPIC_API_KEY、會花錢）
npm run build      # 建置到 dist/（也會產生 api/explain.js）
```

## 目錄

```
src/
  variants.ts      玩法清單（台麻、日麻、三麻；新增玩法在此登記）
  difficulty.ts    機器人難度清單
  ui/              畫面元件：ReplayScreen（復盤：逐手播放、標出失誤）、SetupScreen（選玩法與難度）、TableScreen（牌桌）、TutorialScreen（教學）、Tile（牌面）
  tutorial/        教學模式劇本，各玩法分開（taiwan16.ts；日麻、三麻之後加入），每一步都有測試驗證
  ai/              機器人
    danger.ts      放槍危險度估計（對手聽牌機率、筋、壁、一色…；打牌分析也用它）
    brains.ts      三種難度的出牌與吃碰判斷，每個決定都附理由
  game/            對局流程（純 TypeScript）
    round.ts       單局狀態機：摸打、吃碰槓胡、搶槓、流局、結算
    view.ts        玩家視角（機器人只拿得到這個，看不到別人的牌）
    match.ts       一將：連莊、換莊、換圈、累計分數
    bots.ts        測試用的簡單機器人
    log.ts         對局事件的中文敘述
    record.ts      牌譜：記錄每一步決定，可以完整重播一局（存成 JSON）
  replays.ts       最近 20 局的牌譜（個人中心可以打開來復盤）
  sound.ts         音效（Web Audio 即時合成，不需要音效檔）
  mistakeStats.ts  錯誤統計：每局結束自動復盤，累計各類型失誤（最近 20 局、當莊與否），顯示在個人中心
  explain/         AI 解說：事實、模板解說、提示詞、檢查、流程
  analysis/        打牌分析（discardAnalysis.ts：每張牌的效率、機會成本、放槍風險、他人需求）、聽牌提示（tenpaiAnalysis.ts）、對局復盤、失誤分級與錯誤類型（review.ts）、復盤畫面的逐手格（replayFrames.ts）、蒙地卡羅胡牌機率（winOdds.ts，畫面上在 Web Worker 執行）、台數提示與台型說明（taiGlossary.ts）
  engine/          規則引擎（純 TypeScript，不依賴畫面）
    tiles.ts       牌的定義與工具
    rng.ts         可指定種子的亂數（重播、復盤用）
    wall.ts        牌牆、發牌、補花
    hand.ts        胡牌判定、拆牌、向聽數、聽牌、有效進張
    scoring.ts     台數與付款
    __tests__/     單元測試
docs/RULES.md      規則規格（程式以此為準）
scripts/simulate.ts  命令列模擬器
scripts/calibrateWinOdds.ts  胡牌機率模擬的校準
scripts/evalExplain.ts  AI 解說的評估
server/            AI 解說的 Vercel 函式原始碼（打包成 api/explain.js）
```

## 開發階段

| 階段 | 內容 | 狀態 |
|---|---|---|
| 0 | 規則規格 | ✅ |
| 1 | 規則引擎 + 測試 | ✅ |
| 2 | 對局狀態機（輪次、吃碰槓胡優先序、流局、連莊、結算） | ✅ |
| 3 | 牌桌畫面、教學模式畫面 | ✅ |
| 4 | 機器人 AI（簡單／中等／困難） | ✅ |
| 5 | 打牌分析：進攻效率、機會成本、放槍風險、他人需求、綜合建議 | ✅ |
| 6 | 對局復盤（牌譜、失誤分級、錯誤統計與圖表、復盤畫面、胡牌機率模擬、AI 解說）✅；吃碰建議、新手教學 ⬜ | 🚧 |
| 7 | 動畫、音效、手機版、部署（Vercel） | ✅ |
| 8 | 其他玩法：日本麻將、三人麻將（規則引擎已支援十三張牌型） | ⬜ |
