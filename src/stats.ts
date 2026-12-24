/** 風格分析共用的統計（台麻、日麻）。 */

/**
 * 兩個比例的差距是不是夠明顯：差 minDiff 以上，而且超過 2.5 個標準誤（局數少時的偶然差距不算）。
 * sign = 1 看「你比較高」，-1 看「你比較低」。
 * 同一局裡的好幾次選擇彼此相關（例如棄牌時連打好幾張安全牌），這時用 meEff、botEff（局數）估計誤差。
 */
export function clearlyDifferent(meN: number, meD: number, botN: number, botD: number, minDiff: number, sign: 1 | -1 = 1, meEff = meD, botEff = botD): boolean {
  if (meD === 0 || botD === 0) return false
  const a = meN / meD
  const b = botN / botD
  const diff = (a - b) * sign
  const pooled = (meN + botN) / (meD + botD)
  if (meEff === 0 || botEff === 0) return false
  const se = Math.sqrt(Math.max(pooled * (1 - pooled), 1e-9) * (1 / meEff + 1 / botEff))
  return diff >= minDiff && diff >= 2.5 * se
}
