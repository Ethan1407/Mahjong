/**
 * 日麻的規則設定。預設是「雀魂式」，其他常見規則用預設組合（RIICHI_PRESETS）切換。
 * 規則存在每一場的設定裡，一局裡的計分、流局、結束條件都看這份設定。
 */

export interface RiichiRules {
  /** 人數：4 = 四人麻將、3 = 三人麻將（拿掉 2–8 萬，不能吃）。 */
  players: 3 | 4
  /** 東風戰（東場 4 局）或半莊戰（東、南場各 4 局）。 */
  length: 'tonpuu' | 'hanchan'
  /** 起始點數。 */
  startPoints: number
  /** 返點：結束時用來算成績（低於這個數字的人得分是負的）。 */
  returnPoints: number
  /** 順位馬：第一名到最後一名額外加減的分數（以千點為單位），長度和人數一樣。 */
  uma: number[]
  /** 赤寶牌張數：0、2（三麻：筒條各一張）、3（萬筒條各一張）、4（筒子兩張）。 */
  akaDora: 0 | 2 | 3 | 4
  /** 喰斷：副露也算斷么九。 */
  kuitan: boolean
  /** 一炮雙響：兩家同時榮和都算；關掉就是頭跳（只算打牌者之後最近的一家）。 */
  doubleRon: boolean
  /** 三家和了：三家同時榮和時流局（關掉就三家都算，或頭跳時只算一家）。 */
  tripleRonDraw: boolean
  /** 累計役滿：13 翻以上算役滿。 */
  kazoeYakuman: boolean
  /** 雙倍役滿：國士十三面、四暗刻單騎、純正九蓮寶燈、大四喜算兩倍役滿。 */
  doubleYakuman: boolean
  /** 切上滿貫：4 翻 30 符、3 翻 60 符算滿貫。 */
  kiriage: boolean
  /** 途中流局：九種九牌、四風連打、四槓散了、四家立直。 */
  abortiveDraws: boolean
  /** 流局滿貫。 */
  nagashiMangan: boolean
  /** 擊飛：點數低於 0 就結束。 */
  tobi: boolean
  /** 最後一局莊家和了或聽牌、而且是第一名時，結束（和了止め、聽牌止め）。 */
  agariYame: boolean
  /** 連風牌（自風又是場風）當雀頭算 4 符；關掉算 2 符。 */
  doubleWindPair4: boolean
  /** 拔北（三麻）：北可以拿出來放在旁邊當寶牌（北寶），再從嶺上補一張。 */
  kita: boolean
  /** 自摸損（三麻）：自摸時不付缺席那一家的份，拿得比榮和少；關掉就由另外兩家平分那一份（折半）。 */
  tsumoLoss: boolean
  /** 每一本場加多少點（總額）：榮和由放銃者付，自摸時其他家平分。四麻 300、雀魂三麻 1000。 */
  honbaPoints: number
  /** 荒牌流局的不聽罰符總額：四麻 3000、三麻 2000。 */
  notenPenalty: number
  /**
   * 包牌（責任支付）：已經副露兩組三元牌（或三組風牌）的人，碰（明槓）了別人打的第三組三元牌（第四組風牌），
   * 大三元（大四喜）成立的話，打出那張的人要負責：自摸時他一個人付全部，別人放銃時他和放銃者各付一半。
   */
  pao: boolean
  /** 四槓子也算包牌（第四個槓是明槓別人打的牌）。 */
  paoSuukantsu: boolean
}

export const MAJSOUL_RULES: RiichiRules = {
  length: 'hanchan',
  startPoints: 25000,
  returnPoints: 30000,
  uma: [15, 5, -5, -15],
  akaDora: 3,
  kuitan: true,
  doubleRon: true,
  tripleRonDraw: true,
  kazoeYakuman: true,
  doubleYakuman: true,
  kiriage: false,
  abortiveDraws: true,
  nagashiMangan: true,
  tobi: true,
  agariYame: true,
  doubleWindPair4: true,
  players: 4,
  kita: false,
  tsumoLoss: false,
  honbaPoints: 300,
  notenPenalty: 3000,
  pao: true,
  paoSuukantsu: false,
}

/**
 * 雀魂式三人麻將：108 張（拿掉 2–8 萬）、不能吃、拔北、赤寶牌 2 張（筒條各一）、
 * 起始 35000 點、返點 40000、順位馬 +15／0／−15、自摸折半（沒有自摸損）、每本場 1000 點、不聽罰符 2000。
 */
export const SANMA_RULES: RiichiRules = {
  ...MAJSOUL_RULES,
  players: 3,
  startPoints: 35000,
  returnPoints: 40000,
  uma: [15, 0, -15],
  akaDora: 2,
  kita: true,
  tsumoLoss: false,
  honbaPoints: 1000,
  notenPenalty: 2000,
}

export const DEFAULT_RIICHI_RULES = MAJSOUL_RULES

export interface RiichiPreset {
  id: string
  name: string
  note: string
  rules: RiichiRules
}

export const RIICHI_PRESETS: readonly RiichiPreset[] = [
  { id: 'majsoul', name: '雀魂式（預設）', note: '赤寶牌 3 張、一炮雙響、累計役滿、雙倍役滿', rules: MAJSOUL_RULES },
  {
    id: 'tenhou',
    name: '天鳳式',
    note: '赤寶牌 3 張、頭跳、沒有雙倍役滿、連風雀頭 2 符',
    rules: { ...MAJSOUL_RULES, doubleRon: false, tripleRonDraw: true, doubleYakuman: false, doubleWindPair4: false, uma: [20, 10, -10, -20] },
  },
  {
    id: 'pro',
    name: '競技（無赤）',
    note: '沒有赤寶牌、頭跳、沒有累計役滿、沒有雙倍役滿、沒有流局滿貫、切上滿貫',
    rules: {
      ...MAJSOUL_RULES,
      akaDora: 0,
      doubleRon: false,
      kazoeYakuman: false,
      doubleYakuman: false,
      kiriage: true,
      nagashiMangan: false,
      doubleWindPair4: false,
      uma: [15, 5, -5, -15],
    },
  },
]

export const SANMA_PRESETS: readonly RiichiPreset[] = [
  { id: 'majsoul-sanma', name: '雀魂式三麻（預設）', note: '拔北、赤寶牌 2 張、自摸折半、每本場 1000 點', rules: SANMA_RULES },
  {
    id: 'sanma-tsumoson',
    name: '有自摸損',
    note: '和雀魂式一樣，但自摸時缺席那家的份不付（自摸拿得比榮和少）',
    rules: { ...SANMA_RULES, tsumoLoss: true },
  },
]

/** 規則裡的人數（舊的牌譜沒有這個欄位，當作四人）。 */
export const playersOf = (rules: Partial<RiichiRules> | undefined): 3 | 4 => (rules?.players === 3 ? 3 : 4)
