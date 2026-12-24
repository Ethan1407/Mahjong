# 台灣麻將教練

用來學習台灣十六張麻將的網頁：一位真人玩家對三個機器人，打牌時系統即時分析每一張牌的進攻效率與放槍風險。也可以打日本麻將（立直麻將）和三人麻將。

- 規則規格：[docs/RULES.md](docs/RULES.md)（台麻）、[docs/RULES_RIICHI.md](docs/RULES_RIICHI.md)（日麻）、[docs/RULES_SANMA.md](docs/RULES_SANMA.md)（三麻）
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

### 截圖辨識手牌

開始畫面的「手牌分析」可以上傳線上麻將遊戲的截圖，由 Claude（`server/recognize.ts`，打包成 `api/recognize.js`）讀出你自己的手牌、副露和花牌。
和 AI 解說一樣，**AI 只負責看牌，該打哪張由規則引擎計算**：辨識結果用 JSON schema 限定格式，再經過 `src/recognize/parse.ts` 檢查（牌名合法、每種牌不超過 4 張、張數合理），有疑問的地方會提醒你，辨識錯的牌可以直接在輸入框修改。沒有設定 `ANTHROPIC_API_KEY` 時仍可手動輸入手牌分析。每上傳一張圖就是一次 API 請求。

### 吃碰建議

別人打出你可以吃、碰、槓的牌時（輔助功能「吃碰建議」），比較每一種選擇和「不喊」：喊了之後幾向聽、有效進張、有沒有台、會不會失去門清、要再打哪張和它的放槍風險，以及蒙地卡羅模擬的胡牌機率與平均台數（`src/analysis/claimAnalysis.ts`，在 Web Worker 執行）。建議和打牌分析一樣用困難機器人的判斷。

復盤也會分級吃碰的決定（`src/analysis/review.ts` 的 `gradeClaim`）：能變快（尤其是直接聽牌）或碰出來有台卻不喊、喊了沒變快還失去門清、有人可能聽牌還喊、吃法選錯；有模擬結果時，把台數算進去（胡一次值「底 ÷ 每台 + 台數」），差不多就降成小失誤。錯誤統計多了「不划算的吃碰」「錯過好的吃碰」兩類，AI 解說也能解說吃碰。

### 新手教學

- **打牌策略課程**（教學裡的「打牌策略」）：牌效（向聽、有效進張、孤張先打哪張、聽牌選等得多的）、吃碰的判斷、防守與棄胡。每一題都由測試用規則引擎驗證答案（例如吃碰題會確認「吃了真的變快／沒變快」）。
- **首次進入導覽**（`src/tour.ts`、`src/ui/Tour.tsx`）：第一次打開開始畫面、第一次坐上牌桌時，把畫面上的元素框起來一一介紹；導覽顯示時機器人會暫停。看完或跳過就記在瀏覽器裡，可以從開始畫面的「導覽」、牌桌「輔助功能」選單裡的「重看牌桌導覽」再看一次。

### 日本麻將

開始畫面選「日本麻將」。預設雀魂式規則（半莊戰，可以改東風戰；也有天鳳式、競技無赤兩種規則組合），細節見 [docs/RULES_RIICHI.md](docs/RULES_RIICHI.md)。程式在 `src/riichi/`，和台麻的引擎分開，只共用牌的編號、拆牌與向聽數：

- 規則引擎：七對子、國士無雙、所有役（含役滿、雙倍役滿）、符、點數、本場與立直棒（`score.ts`，測試用常見的計分例子對答案）。
- 一局的流程：立直、一發、振聽（打過的牌、同巡、立直後見逃）、食替禁止、槓與嶺上牌、寶牌翻開時機、搶槓、一炮雙響、途中流局、聽牌費、流局滿貫（`round.ts`）；一場的流程：連莊、本場、擊飛、和了止め、最終成績（`match.ts`）。
- 機器人三種難度（`bots.ts`）：會看副露後有沒有役才吃碰；有人立直時用現物、筋、字牌張數估計危險度，困難的機器人依向聽數和手牌價值決定押或棄。
- 出牌建議（`advice.ts`）：每種打法的向聽、有效進張、危險度、會不會打掉寶牌；聽牌時列出每一種聽牌剩幾張、默聽有沒有役、立直和默聽各幾點、是否振聽。
- 教學（`src/tutorial/riichi.ts`）：日麻和台麻的差別、有役才能和、立直、振聽、寶牌、有人立直時的防守，每一步都用日麻引擎驗證。

第二版加上：
- 吃碰建議（`claimAdvice.ts`）：比較每一種喊法和不喊（之後幾向聽、進張、要再打哪張、還能做的役、會不會失去門前），喊了沒有役會特別標出來；建議用困難機器人的判斷。
- 牌譜與復盤（`record.ts`、`review.ts`）：每打完一局自動復盤，標出錯過和牌、打完變慢、進張變少、不必要的放銃風險、聽振聽的牌、沒役又不立直、喊了沒有役、不划算／錯過的鳴牌。復盤畫面可以逐步播放、跳到失誤、看每一手的比較表。
- 失誤統計（`src/riichiStorage.ts`）：和台麻分開記，個人中心顯示最常犯的錯誤、當莊與否的失誤率和最近 20 局的牌譜。
- AI 解說（`explain.ts`）：和台麻同一個 `/api/explain`，依牌譜的 `variant` 分流；伺服器自己重播、復盤後整理事實，解說一樣要通過牌名和數字的檢查，否則改用模板解說。

還沒有：日麻的胡牌機率模擬、包牌。

### 三人麻將

開始畫面選「三人麻將」。預設雀魂式三麻：108 張（拿掉 2–8 萬）、不能吃、拔北、赤寶牌 2 張、起始 35000 點、自摸折半（也可以選有自摸損），細節見 [docs/RULES_SANMA.md](docs/RULES_SANMA.md)。

三麻沒有另外寫一套程式：日麻的規則設定多了人數（`players: 3`），引擎、機器人、出牌與碰槓建議、復盤、失誤統計、AI 解說都直接支援三人：

- 規則引擎：三人的座位、風、局數；拔北（北寶、嶺上補牌、搶北）；兩家付錢的自摸（折半或自摸損）、每本場 1000 點、不聽罰符 2000（`round.ts`、`score.ts`）。
- 分析：有效進張和聽牌不算牌山裡沒有的 2–8 萬；能拔北時建議先拔；復盤多一種失誤「北沒有拔」。
- 牌桌：三個座位（沒有對家），北寶放在副露旁邊。
- 教學（`src/tutorial/sanma.ts`）：三麻和四麻的差別、不能吃、拔北、寶牌與手牌價值。
- 失誤統計和牌譜和四麻分開存，個人中心有自己的「三人麻將」區塊。

### 演算法的檢查

- **暴力窮舉對答案**（`src/engine/__tests__/bruteforce.test.ts`）：胡牌判定、拆法、向聽數各有一個寫法不同的慢版本（`reference.ts`），用大量隨機手牌對答案；小手牌的向聽數直接和「離所有胡牌手最近差幾張」比較。找到並修正了一個邊界情況：手上有 4 張相同時，公式會以為還能等第 5 張（現在聽牌判定完全正確；1 向聽那一層還有約 0.1% 的已知誤差，測試會守住不變多）。
- **模擬器合理性檢查**（`src/game/sanity.ts`）：牌數守恆、胡牌合法、台數等於各項加總、輸贏加總為 0……測試會用隨機機器人和各難度機器人跑上百局；`npm run simulate -- --check` 可以跑更多。

## 開發

```bash
npm install
npm run dev        # 本機開發伺服器
npm test           # 執行單元測試
npm run simulate   # 讓機器人自動打完整將，比較各難度的勝率（-- --bots hard,normal,easy,easy；-- --show 看一局過程與理由）
npm run simulate -- --check   # 同上，並對每一局做合理性檢查（牌數守恆、胡牌合法、輸贏平衡…）
npm run bench      # 效能比較：胡牌判定、向聽數、打牌分析的速度
npm run train      # 自我對打訓練出牌權重（交叉熵方法），再和困難機器人做配對比較（-- --eval 1000 只評估）
npm run calibrate  # 校準胡牌機率模擬：和機器人對局的實際結果比較（-- 400 0.5 指定局數與參數）
npm run eval:explain  # 評估 AI 解說：通過檢查的比例（會呼叫 Claude API、需要 ANTHROPIC_API_KEY、會花錢）
npm run build      # 建置到 dist/（也會產生 api/explain.js）
```

## 目錄

```
src/
  variants.ts      玩法清單（台麻、日麻、三麻；新增玩法在此登記）
  difficulty.ts    機器人難度清單
  riichi/          日本麻將與三人麻將（規則引擎、一局與一場的流程、機器人、出牌與吃碰建議、牌譜、復盤、AI 解說；畫面在 ui/riichi/）
  riichiStorage.ts 日麻的牌譜與失誤統計（localStorage）
  ui/              畫面元件：ReplayScreen（復盤：逐手播放、標出失誤）、SetupScreen（選玩法與難度）、TableScreen（牌桌）、ClaimHint（吃碰建議）、TutorialScreen（教學）、Tour（首次進入導覽）、Tile（牌面）
  tutorial/        教學模式劇本，各玩法分開（taiwan16.ts：入門、基本玩法、進階術語、打牌策略；riichi.ts：日麻；三麻之後加入），每一步都有測試驗證
  tour.ts          首次進入導覽的步驟（畫面在 ui/Tour.tsx）
  ai/              機器人
    learned.ts     自我對打學出來的機器人（權重在 learned.json，由 npm run train 產生）
    danger.ts      放槍危險度估計（對手聽牌機率、筋、壁、一色…；打牌分析也用它）
    brains.ts      三種難度的出牌與吃碰判斷，每個決定都附理由
  game/            對局流程（純 TypeScript）
    round.ts       單局狀態機：摸打、吃碰槓胡、搶槓、流局、結算
    view.ts        玩家視角（機器人只拿得到這個，看不到別人的牌）
    match.ts       一將：連莊、換莊、換圈、累計分數
    bots.ts        測試用的簡單機器人
    log.ts         對局事件的中文敘述
    record.ts      牌譜：記錄每一步決定，可以完整重播一局（存成 JSON）
    sanity.ts      合理性檢查：模擬大量牌局時找出不可能發生的結果
  replays.ts       最近 20 局的牌譜（個人中心可以打開來復盤）
  sound.ts         音效（Web Audio 即時合成，不需要音效檔）
  mistakeStats.ts  錯誤統計：每局結束自動復盤，累計各類型失誤（最近 20 局、當莊與否），顯示在個人中心
  explain/         AI 解說：事實、模板解說、提示詞、檢查、流程
  recognize/       截圖辨識手牌：AI 回傳格式與檢查（parse.ts）、單手牌分析（analyzeHand.ts）
  style.ts         玩家風格分析：從牌譜比較你和同桌機器人的攻守、吃碰、速度（個人中心）
  analysis/        打牌分析（discardAnalysis.ts：每張牌的效率、機會成本、放槍風險、他人需求）、吃碰建議（claimAnalysis.ts：喊和不喊的比較與模擬）、聽牌提示（tenpaiAnalysis.ts）、對局復盤、失誤分級與錯誤類型（review.ts）、復盤畫面的逐手格（replayFrames.ts）、蒙地卡羅胡牌機率（winOdds.ts，畫面上在 Web Worker 執行）、台數提示與台型說明（taiGlossary.ts）
  engine/          規則引擎（純 TypeScript，不依賴畫面）
    tiles.ts       牌的定義與工具
    rng.ts         可指定種子的亂數（重播、復盤用）
    wall.ts        牌牆、發牌、補花
    hand.ts        胡牌判定、拆牌、向聽數、聽牌、有效進張
    scoring.ts     台數與付款
    rules.ts       台數設定：所有台型的台數、常見家規（不寫死在計分程式裡）
    __tests__/     單元測試；bruteforce.test.ts 用暴力窮舉的慢版本（reference.ts）對答案
docs/RULES.md      規則規格（程式以此為準）
docs/RULES_RIICHI.md  日麻的規則規格
docs/RULES_SANMA.md   三麻的規則規格
scripts/simulate.ts  命令列模擬器
scripts/calibrateWinOdds.ts  胡牌機率模擬的校準
scripts/evalExplain.ts  AI 解說的評估
scripts/bench.ts     效能比較
scripts/train.ts     自我對打訓練
server/            Vercel 函式原始碼：AI 解說（api/explain.js）、截圖辨識（api/recognize.js）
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
| 6 | 對局復盤（牌譜、失誤分級、錯誤統計與圖表、復盤畫面、胡牌機率模擬、AI 解說）、吃碰建議、新手教學（打牌策略課程、首次進入導覽） | ✅ |
| 7 | 動畫、音效、手機版、部署（Vercel） | ✅ |
| 8 | 其他玩法：日本麻將（規則引擎、對局、機器人、牌桌、出牌建議、教學；吃碰建議、復盤、失誤統計、AI 解說）✅；三人麻將（拔北、三人計分，分析與教學都支援）✅ | ✅ |
| 9 | 進階：台數規則可調、暴力窮舉與模擬器檢查、截圖辨識手牌、自我對打學習、玩家風格分析 | ✅ |
