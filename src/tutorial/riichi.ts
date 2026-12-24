/**
 * 日本麻將的教學課程。每一步都由 riichi.test.ts 用日麻規則引擎驗證。
 * 牌的簡寫和台麻相同（字牌 1z–7z = 東南西北中發白）；教學裡沒有赤寶牌。
 * 劇本裡你是南家（子家）、東場。
 */
import type { Lesson } from './types'

/** 聽 1s／4s 的門前平和手。 */
export const PINFU_TENPAI = '123m 456m 789p 23s 99s'

export const RIICHI_LESSONS: readonly Lesson[] = [
  // ─────────────────────────── 入門 ───────────────────────────
  {
    id: 'riichi-basics',
    level: 'intro',
    title: '日麻和台麻哪裡不一樣',
    summary: '13 張手牌、沒有花牌、用點數計分',
    steps: [
      {
        kind: 'info',
        title: '胡牌的形狀',
        explain: '日本麻將手上有 13 張，拿到第 14 張時湊成「4 組面子 + 1 對雀頭」就和牌（日麻說「和了」）。比台麻少一組面子，也沒有花牌。',
        tiles: '123m | 456p | 789s | 111z | 22s',
      },
      {
        kind: 'info',
        title: '兩種特殊的和牌',
        explain: '七對子：7 個不同的對子。國士無雙：13 種么九牌（1、9 和所有字牌）各一張，再多一張其中一種。',
        tiles: '11m 44m 77p 22s 55s 88s 33z | 19m 19p 19s 1234567z 1m',
      },
      {
        kind: 'info',
        title: '用點數計分',
        explain: '每人一開始有 25000 點。和了時，放銃的人（打出那張牌的人）付全部；自摸時三家分攤。點數由「翻」和「符」決定，翻越多點數越高，5 翻以上就是滿貫。',
      },
      {
        kind: 'info',
        title: '莊家與連莊',
        explain: '東家是莊家（日麻叫「親」），和了的點數是子家的 1.5 倍。莊家和了或流局時聽牌就連莊，每連一次多一「本場」，之後和了多拿 300 點。一場分東場、南場各 4 局（半莊戰），或只打東場（東風戰）。',
      },
    ],
  },
  {
    id: 'riichi-yaku',
    level: 'intro',
    title: '有役才能和',
    summary: '日麻最重要的規則：沒有役不能和牌',
    steps: [
      {
        kind: 'info',
        title: '什麼是役',
        explain: '「役」是日麻的牌型條件，就像台麻的台。日麻規定至少要有 1 個役才能和牌；只有形狀對了、沒有役，就算拿到也不能和。寶牌不算役。',
      },
      {
        kind: 'info',
        title: '最常見的役',
        explain: '立直（門前聽牌時宣告）、門前清自摸和（沒有吃碰，自摸）、斷么九（全部是 2–8 的數牌）、役牌（中發白，或自己的風、場風的刻子）、平和（門前、4 組順子、兩面聽、雀頭不是役牌）。',
        tiles: '234m 567p 345s 678s 55p | 555z',
      },
      {
        kind: 'action',
        title: '門前自摸一定有役',
        explain: '你沒有吃碰過，聽 1 條和 4 條。現在摸到 4 條。',
        hand: PINFU_TENPAI,
        event: { type: 'draw', tile: '4s' },
        expect: 'tsumo',
        success: '門前清自摸和 1 翻，再加上平和 1 翻。沒有吃碰時，自摸本身就是一個役。',
        hint: '你沒有吃碰過，摸到聽的牌就可以自摸。',
      },
      {
        kind: 'action',
        title: '吃了以後沒有役',
        explain: '你吃了上家的 789 筒，現在聽 1 條、4 條。上家打出 4 條，形狀是和牌了……',
        hand: '123m 456m 23s 99s',
        melds: ['789p'],
        event: { type: 'discard', from: 'upper', tile: '4s' },
        expect: 'pass',
        success: '這手吃過牌，不是門前；有 1、9，不是斷么九；也沒有役牌。沒有役就不能和，只能過。',
        hint: '先找找看這手有沒有役：吃過牌就不能立直、也沒有門前自摸，手上還有 1 和 9。',
      },
      {
        kind: 'action',
        title: '碰了役牌就有役',
        explain: '這次你碰了「中」，一樣聽 1 條、4 條。對家打出 1 條。',
        hand: '123m 456m 23s 99s',
        melds: ['555z'],
        event: { type: 'discard', from: 'opposite', tile: '1s' },
        expect: 'ron',
        success: '中的刻子是役牌，1 翻，所以可以榮和。想吃碰的時候，先確定手上有役。',
        hint: '碰出來的中是役牌，這手有役。',
      },
    ],
  },

  // ─────────────────────────── 基本玩法 ───────────────────────────
  {
    id: 'riichi-riichi',
    level: 'basic',
    title: '立直',
    summary: '門前聽牌就宣告立直，多 1 翻',
    steps: [
      {
        kind: 'info',
        title: '立直的條件',
        explain: '沒有吃碰（門前）、聽牌、點數至少 1000、牌山還剩 4 張以上，就能在打牌時宣告「立直」：付 1000 點當立直棒，這手多了立直 1 翻。',
      },
      {
        kind: 'info',
        title: '立直之後',
        explain: '立直後不能再換牌，摸到不要的就直接打掉。好處是：立直後一巡內和牌有「一發」，和了還能翻「裏寶牌」。第一巡就立直叫「雙立直」，2 翻。',
      },
      {
        kind: 'action',
        title: '宣告立直',
        explain: '你門前聽 1 條、4 條，摸到用不到的東。先按「立直」，再點東打出去。',
        hand: PINFU_TENPAI,
        event: { type: 'draw', tile: '1z' },
        expect: 'riichi',
        discard: '1z',
        success: '立直成立！之後摸到 1 條或 4 條就能和；就算沒有其他役，立直本身就是役。',
        hint: '先按「立直」，再點不要的那張東。',
      },
    ],
  },
  {
    id: 'riichi-furiten',
    level: 'basic',
    title: '振聽',
    summary: '自己打過的牌不能榮和',
    steps: [
      {
        kind: 'info',
        title: '什麼是振聽',
        explain: '如果你聽的牌裡，有一種是你自己打過的，就是「振聽」：不能榮和任何人，只能自摸。別人打出你聽的牌你沒和（見逃），到你下次打牌前也不能榮和；立直後見逃，之後都不能榮和。',
      },
      {
        kind: 'action',
        title: '打過 1 條',
        explain: '你聽 1 條、4 條，可是你之前打過 1 條。對家打出 4 條。',
        hand: PINFU_TENPAI,
        river: '1z 9m 1s',
        event: { type: 'discard', from: 'opposite', tile: '4s' },
        expect: 'pass',
        success: '你打過 1 條，所以整手都是振聽，4 條也不能榮和。要和只能自摸，或換成別的聽牌。',
        hint: '看看你打過的牌：裡面有你聽的牌嗎？',
      },
      {
        kind: 'action',
        title: '沒有振聽',
        explain: '一樣聽 1 條、4 條，這次你打過的牌裡沒有 1 條和 4 條。對家打出 4 條。',
        hand: PINFU_TENPAI,
        river: '1z 9m 5p',
        event: { type: 'discard', from: 'opposite', tile: '4s' },
        expect: 'ron',
        success: '沒有振聽，平和 1 翻可以榮和。',
        hint: '你打過的牌裡沒有聽的牌，這手又有平和，可以榮和。',
      },
    ],
  },
  {
    id: 'riichi-dora',
    level: 'basic',
    title: '寶牌',
    summary: '指示牌的下一張就是寶牌',
    steps: [
      {
        kind: 'info',
        title: '寶牌指示牌',
        explain: '牌山最後面翻開的那張是「寶牌指示牌」，它的下一張就是寶牌：手上每有一張寶牌多 1 翻。數牌 9 的下一張是 1；風牌依東南西北東；三元牌依白發中白。',
        tiles: '3m 4m | 9p 1p | 4z 1z | 7z 6z',
      },
      {
        kind: 'info',
        title: '赤寶牌與裏寶牌',
        explain: '紅色的五（萬、筒、條各一張）是赤寶牌，各算 1 翻。立直和了時再翻開指示牌下面那張，就是裏寶牌。有人槓了，會多翻一張寶牌指示牌。',
      },
      {
        kind: 'info',
        title: '寶牌不是役',
        explain: '手上就算有很多寶牌，沒有役一樣不能和。寶牌只是讓有役的手點數更高。',
      },
    ],
  },

  // ─────────────────────────── 打牌策略 ───────────────────────────
  {
    id: 'riichi-defense',
    level: 'strategy',
    title: '有人立直時的防守',
    summary: '現物、筋、字牌',
    steps: [
      {
        kind: 'info',
        title: '現物最安全',
        explain: '立直的人不能換牌，又受振聽限制：他自己打過的牌（現物），一定不會放銃給他；他立直後別人打過、他沒和的牌，這一巡也安全。手牌還差很遠時，先打現物。',
      },
      {
        kind: 'action',
        title: '打現物',
        explain: '對家立直了，你的手還差很遠。摸到 3 筒，要打哪張？',
        hand: '1m 4m 7m 1p 5p 8p 8p 2s 6s 9s 2z 3z 6z',
        event: { type: 'draw', tile: '3p' },
        threat: { seat: 'opposite', melds: [], river: '1z 9m 2p 7s 4m', riichi: true },
        expect: 'discard',
        discard: '4m',
        success: '4 萬是對家打過的牌，對他是現物，完全安全。',
        hint: '找找看你手上有沒有對家打過的牌。',
      },
      {
        kind: 'info',
        title: '筋',
        explain: '對手打過 4，他就不會是 1-4 或 4-7 的兩面聽（不然會振聽），所以 1 和 7 比較安全，叫「筋」。字牌如果場上已經出現 2、3 張，也比較安全。',
      },
      {
        kind: 'action',
        title: '沒有現物時打筋',
        explain: '對家立直了，你手上沒有他打過的牌。摸到 2 萬，要打哪張？',
        hand: '3m 5m 6m 7m 1p 5p 6p 3s 4s 6s 7s 8s 9s',
        event: { type: 'draw', tile: '2m' },
        threat: { seat: 'opposite', melds: [], river: '4p 1z 5s 8m', riichi: true },
        expect: 'discard',
        discard: '1p',
        success: '對家打過 4 筒，1 筒是筋，又是邊緣的牌，比中間的牌安全很多。',
        hint: '對家打過 4 筒，想想 4 的「筋」是哪些牌。',
      },
    ],
  },
]
