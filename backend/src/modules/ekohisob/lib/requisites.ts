// Hujjatga qaysi korxona rekvizitlari qo'yiladi: tumanniki yoki umumiy.
// Bloklar HECH QACHON aralashtirilmaydi — aks holda bir korxona nomi yoniga
// boshqasining hisob raqami tushib qoladi.

export const REQUISITE_KEYS = [
  'orgOfficialName', 'orgStir', 'orgAddress', 'orgPhone',
  'orgBankAccount', 'orgBankName', 'orgMfo', 'orgDirector', 'orgAccountant',
] as const
export type RequisiteKey = typeof REQUISITE_KEYS[number]
export type Requisites = Record<RequisiteKey, string | null>

/** Tuman rekvizitida shular bo'lmasa saqlanmaydi va ishlatilmaydi. */
export const REQUIRED_KEYS: RequisiteKey[] = ['orgOfficialName', 'orgStir', 'orgBankAccount']

export function cleanRequisites(input: any): Requisites {
  return Object.fromEntries(REQUISITE_KEYS.map(k => [
    k, typeof input?.[k] === 'string' && input[k].trim() ? input[k].trim().slice(0, 200) : null,
  ])) as Requisites
}

export function missingRequired(r: Partial<Requisites>): RequisiteKey[] {
  return REQUIRED_KEYS.filter(k => !r[k])
}

export function pickRequisites(general: Partial<Requisites>, district?: Partial<Requisites> | null): Requisites {
  return cleanRequisites(district && !missingRequired(district).length ? district : general)
}
