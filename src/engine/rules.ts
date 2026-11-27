/**
 * 規則設定：台數與特殊牌型都在這裡，不寫死在計分程式裡。
 *
 * 台灣麻將各地「家規」不同，所以每一種台型的台數都可以調整，設成 0 就是「不算這個台型」。
 * 有「取代」關係的台型（例如大三元取代三元刻），大的那個設成 0 時會改算小的那個。
 *
 * 規則存在每一局的設定裡（RoundConfig.rules），所以牌譜重播、復盤、AI 解說都會用同一套規則。
 */

export type TaiKey =
  | 'dealer'
  | 'streak'
  | 'menqing'
  | 'selfDrawn'
  | 'menqingTsumo'
  | 'allBegged'
  | 'singleWait'
  | 'pinghu'
  | 'seatWind'
  | 'roundWind'
  | 'dragonPung'
  | 'ownFlower'
  | 'flowerKong'
  | 'kongBloom'
  | 'lastDraw'
  | 'lastDiscard'
  | 'robKong'
  | 'threeConcealed'
  | 'fourConcealed'
  | 'fiveConcealed'
  | 'allPungs'
  | 'straight'
  | 'halfFlush'
  | 'fullFlush'
  | 'allHonors'
  | 'smallDragons'
  | 'bigDragons'
  | 'smallWinds'
  | 'bigWinds'
  | 'liguligu'
  | 'heavenly'
  | 'earthly'
  | 'humanly'
  | 'eightFlowers'
  | 'sevenRobOne'

export type TaiTable = Record<TaiKey, number>

export interface TaiInfo {
  key: TaiKey
  name: string
  /** 設定畫面的分組。 */
  group: '莊家' | '基本' | '組合' | '大牌' | '特殊'
  /** 說明（設定畫面顯示）。 */
  note?: string
}

/** 所有台型，順序就是設定畫面的順序。 */
export const TAI_INFO: readonly TaiInfo[] = [
  { key: 'dealer', name: '莊家', group: '莊家', note: '和莊家有關的那一份另加' },
  { key: 'streak', name: '連莊（每連一次）', group: '莊家', note: '連 n 拉 n：連 n 次加 n × 這個台數' },
  { key: 'menqing', name: '門清', group: '基本' },
  { key: 'selfDrawn', name: '自摸', group: '基本', note: '有吃碰時自摸' },
  { key: 'menqingTsumo', name: '門清自摸', group: '基本', note: '設 0 改算「門清」＋「自摸」' },
  { key: 'allBegged', name: '全求人', group: '基本' },
  { key: 'singleWait', name: '獨聽', group: '基本' },
  { key: 'pinghu', name: '平胡', group: '基本' },
  { key: 'seatWind', name: '門風刻', group: '基本' },
  { key: 'roundWind', name: '圈風刻', group: '基本' },
  { key: 'dragonPung', name: '三元刻', group: '基本' },
  { key: 'ownFlower', name: '正花', group: '基本' },
  { key: 'flowerKong', name: '花槓', group: '基本', note: '設 0 改算正花' },
  { key: 'kongBloom', name: '槓上開花', group: '基本' },
  { key: 'lastDraw', name: '海底撈月', group: '基本' },
  { key: 'lastDiscard', name: '河底撈魚', group: '基本' },
  { key: 'robKong', name: '搶槓', group: '基本' },
  { key: 'threeConcealed', name: '三暗刻', group: '組合' },
  { key: 'fourConcealed', name: '四暗刻', group: '組合' },
  { key: 'fiveConcealed', name: '五暗刻', group: '組合' },
  { key: 'allPungs', name: '碰碰胡', group: '組合' },
  { key: 'straight', name: '一條龍', group: '組合', note: '台麻原本沒有；預設採用國際麻將「清龍」的 16 台' },
  { key: 'halfFlush', name: '混一色', group: '組合' },
  { key: 'fullFlush', name: '清一色', group: '大牌' },
  { key: 'allHonors', name: '字一色', group: '大牌' },
  { key: 'smallDragons', name: '小三元', group: '大牌' },
  { key: 'bigDragons', name: '大三元', group: '大牌' },
  { key: 'smallWinds', name: '小四喜', group: '大牌' },
  { key: 'bigWinds', name: '大四喜', group: '大牌' },
  { key: 'liguligu', name: '嚦咕嚦咕', group: '特殊', note: '設 0 = 不承認這個牌型' },
  { key: 'heavenly', name: '天胡', group: '特殊' },
  { key: 'earthly', name: '地胡', group: '特殊' },
  { key: 'humanly', name: '人胡', group: '特殊' },
  { key: 'eightFlowers', name: '八仙過海', group: '特殊' },
  { key: 'sevenRobOne', name: '七搶一', group: '特殊' },
]

export const DEFAULT_TAI: TaiTable = {
  dealer: 1,
  streak: 2,
  menqing: 1,
  selfDrawn: 1,
  menqingTsumo: 3,
  allBegged: 2,
  singleWait: 1,
  pinghu: 2,
  seatWind: 1,
  roundWind: 1,
  dragonPung: 1,
  ownFlower: 1,
  flowerKong: 2,
  kongBloom: 1,
  lastDraw: 1,
  lastDiscard: 1,
  robKong: 1,
  threeConcealed: 2,
  fourConcealed: 5,
  fiveConcealed: 8,
  allPungs: 4,
  straight: 16,
  halfFlush: 4,
  fullFlush: 8,
  allHonors: 16,
  smallDragons: 4,
  bigDragons: 8,
  smallWinds: 8,
  bigWinds: 16,
  liguligu: 8,
  heavenly: 24,
  earthly: 16,
  humanly: 16,
  eightFlowers: 8,
  sevenRobOne: 8,
}

/** 單一台型的台數上限（設定畫面用，避免打錯字變成 9999 台）。 */
export const MAX_TAI = 99

export interface RulePreset {
  id: string
  name: string
  description: string
  tai: Partial<TaiTable>
}

/** 常見的幾種家規。只列出和預設不同的台型。 */
export const RULE_PRESETS: readonly RulePreset[] = [
  { id: 'default', name: '本遊戲預設', description: '常見台灣規則，加上一條龍 16 台。', tai: {} },
  {
    id: 'classic',
    name: '傳統台麻',
    description: '不算一條龍；門清自摸 3 台、嚦咕嚦咕 8 台。',
    tai: { straight: 0 },
  },
  {
    id: 'simple',
    name: '簡化（新手）',
    description: '不算一條龍、嚦咕嚦咕、平胡、獨聽，台型比較少、比較好記。',
    tai: { straight: 0, liguligu: 0, pinghu: 0, singleWait: 0 },
  },
  {
    id: 'big',
    name: '大牌加倍',
    description: '一色、碰碰胡、三元、四喜等大牌台數提高，鼓勵做大牌。',
    tai: { halfFlush: 6, fullFlush: 12, allPungs: 6, smallDragons: 6, bigDragons: 12, smallWinds: 12, bigWinds: 24 },
  },
]

/** 合併預設值與自訂值，並把不合法的數字修正成 0–MAX_TAI 的整數。 */
export function resolveTai(custom?: Partial<TaiTable>): TaiTable {
  const out = { ...DEFAULT_TAI }
  if (!custom) return out
  for (const { key } of TAI_INFO) {
    const v = custom[key]
    if (v === undefined) continue
    const n = Math.round(Number(v))
    out[key] = Number.isFinite(n) ? Math.min(MAX_TAI, Math.max(0, n)) : DEFAULT_TAI[key]
  }
  return out
}

/** 只留下和預設不同的台型（存檔、寫進牌譜時用，比較短）。 */
export function diffTai(table: Partial<TaiTable>): Partial<TaiTable> {
  const full = resolveTai(table)
  const out: Partial<TaiTable> = {}
  for (const { key } of TAI_INFO) if (full[key] !== DEFAULT_TAI[key]) out[key] = full[key]
  return out
}

/** 目前的台數設定符合哪一種家規；都不符合回傳 null（自訂）。 */
export function matchPreset(table: Partial<TaiTable>): RulePreset | null {
  const diff = diffTai(table)
  return (
    RULE_PRESETS.find((p) => {
      const pd = diffTai(p.tai)
      const keys = new Set([...Object.keys(diff), ...Object.keys(pd)]) as Set<TaiKey>
      return [...keys].every((k) => diff[k] === pd[k])
    }) ?? null
  )
}
