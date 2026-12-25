/**
 * 首次進入導覽：第一次打開開始畫面、第一次坐上牌桌時，用提示框一步一步介紹畫面上的東西。
 * 看完或按「跳過」就記在這台裝置（localStorage），之後不會再自動出現；可以從畫面上的「導覽」按鈕重看。
 *
 * 每一步用 target 指向畫面上 data-tour="…" 的元素；畫面上找不到那個元素（例如免費入場沒有籌碼按鈕）就自動跳過。
 */

export type TourId = 'home' | 'table'

export interface TourStep {
  /** 要框起來的元素（data-tour 的值）；省略就是畫面正中間的說明。 */
  target?: string
  title: string
  text: string
}

export const HOME_TOUR: readonly TourStep[] = [
  {
    title: '歡迎來到麻將教練',
    text: '你會和機器人打台灣十六張、日本麻將或三人麻將。打牌時系統會即時分析每一張牌：打哪張最快、哪張可能放槍、要不要吃碰。先花半分鐘認識一下畫面。',
  },
  {
    target: 'variant',
    title: '選擇玩法',
    text: '可以玩台灣十六張、日本麻將（立直麻將）和三人麻將。三種的規則和計分不一樣，選了之後下面會出現對應的規則設定。',
  },
  {
    target: 'difficulty',
    title: '第一次玩？選「教學」',
    text: '「教學」會一步步教你補花、吃、碰、槓、胡，學會規則後還有「打牌策略」課程：牌效、吃碰判斷、防守。熟悉之後再挑簡單、中等或困難的機器人。',
  },
  {
    target: 'assist',
    title: '輔助功能',
    text: '最佳出牌提示、聽牌提示、吃碰建議、台數提示……都可以在這裡開關，對局中也能從右上角隨時調整。剛開始建議全部打開。',
  },
  {
    target: 'tools',
    title: '個人中心與手牌分析',
    text: '每打完一局，系統會自動復盤，失誤統計和最近的牌譜都在「個人中心」。「手牌分析」可以上傳其他麻將遊戲的截圖，幫你看該打哪張。',
  },
  {
    target: 'start',
    title: '準備好了就開始',
    text: '選好之後按這裡開始。祝你胡大牌！',
  },
]

export const TABLE_TOUR: readonly TourStep[] = [
  {
    target: 'hand',
    title: '你的手牌',
    text: '輪到你時，點一張牌會浮起來並顯示分析（打完幾向聽、進張幾張、放槍風險）；再點一次、或按「打出」就打出去。標著「聽」的牌，打掉就能聽牌。',
  },
  {
    target: 'opponents',
    title: '對手與牌河',
    text: '三位機器人坐在你的右邊（下家）、對面（對家）和左邊（上家）。他們打出的牌排在桌子中間；只有上家打的牌可以吃，碰、槓、胡則誰打的都可以。',
  },
  {
    target: 'assist-menu',
    title: '隨時調整輔助功能',
    text: '想自己練習時可以關掉提示；打開「機器人思路」會在左邊分析每位對手可能聽什麼牌。有人打出你可以吃碰的牌時，「吃碰建議」會比較喊和不喊。',
  },
  {
    target: 'chips',
    title: '籌碼與台數加倍',
    text: '這裡顯示你的籌碼。開局前幾巡可以把這一局的台數加倍，牌好的時候試試看。',
  },
  {
    title: '打完一局之後',
    text: '結算畫面可以按「復盤」，逐手看你哪裡打得好、哪裡失誤，還能請 AI 用白話解說。開始打吧！',
  },
]

export const TOURS: Record<TourId, readonly TourStep[]> = { home: HOME_TOUR, table: TABLE_TOUR }

const KEY = (id: TourId) => `mahjong.tour.${id}`

/** 這個導覽看過了沒（看完或跳過都算）。 */
export function tourSeen(id: TourId): boolean {
  try {
    return localStorage.getItem(KEY(id)) === '1'
  } catch {
    // 無法讀取（例如瀏覽器封鎖儲存空間）：當作看過，免得每次都跳出來
    return true
  }
}

export function markTourSeen(id: TourId) {
  try {
    localStorage.setItem(KEY(id), '1')
  } catch {
    // 無法儲存就算了
  }
}

/**
 * 從第 from 步往 dir 方向（1 往後、-1 往前）找下一個「畫面上找得到」的步驟；沒有就回傳 null。
 * from 本身也算（dir 為 1 時從 from 開始找）。
 */
export function findStep(steps: readonly TourStep[], from: number, dir: 1 | -1, exists: (target: string) => boolean): number | null {
  for (let i = from; i >= 0 && i < steps.length; i += dir) {
    const t = steps[i].target
    if (t === undefined || exists(t)) return i
  }
  return null
}
