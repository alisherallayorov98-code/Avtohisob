// Inventarizatsiya (jismoniy sanash) tuzatish hisob-kitobi — pure funksiya.
// Ortiqcha (surplus) qatlam qo'shilganda qaysi tannarxda qo'shilishini
// aniqlaydi: mavjud ochiq qatlamlarning og'irlikli o'rtachasi (mavjud bo'lmasa 0).

const round2 = (n: number): number => Math.round(n * 100) / 100

export interface CostLayerLike {
  unitCost: number
  remainingQty: number
}

export function computeAverageCost(layers: CostLayerLike[]): number {
  const totalQty = layers.reduce((sum, l) => sum + l.remainingQty, 0)
  if (totalQty <= 0) return 0
  const totalValue = layers.reduce((sum, l) => sum + l.remainingQty * l.unitCost, 0)
  return round2(totalValue / totalQty)
}

export interface CountDiffResult {
  diffQty: number
  unitCost: number
  diffValue: number
}

/** Sanalgan miqdor va tizim qoldig'idan farq va uning qiymatini hisoblaydi. */
export function computeCountDiff(systemQty: number, countedQty: number, layers: CostLayerLike[]): CountDiffResult {
  const diffQty = Math.round((countedQty - systemQty) * 1000) / 1000
  const unitCost = computeAverageCost(layers)
  const diffValue = round2(diffQty * unitCost)
  return { diffQty, unitCost, diffValue }
}

/**
 * Qoralama sanog'i tasdiqlanayotganda: sanash paytidan beri tizimdagi qoldiq o'zgargan bo'lsa (sotuv, kirim,
 * ko'chirish), sanalgan miqdor shu farqqa suriladi — aks holda oradagi sotuvlar "kamomad" bo'lib chiqardi.
 * Natija = sanalgan + (hozirgi tizim − sanash paytidagi tizim), manfiy bo'lmaydi.
 */
export function adjustCountForDrift(countedQty: number, systemAtCount: number, systemNow: number): number {
  const v = countedQty + (systemNow - systemAtCount)
  return Math.max(0, Math.round(v * 1000) / 1000)
}
