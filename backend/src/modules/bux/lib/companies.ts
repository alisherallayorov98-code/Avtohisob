// Buxgalteriya — bir hisobdagi bir nechta korxona (pure qoidalar).
// Har korxona o'z "orgId"siga ega: faktura, TTY, mijoz, mashina ro'yxati va sozlama alohida, hech narsa qo'shilmaydi.

const digits = (v: unknown) => String(v ?? '').replace(/\D/g, '')
const same = (a: unknown, b: unknown) => String(a ?? '') === String(b ?? '')

export const MAX_COMPANIES = 20

export interface CarrierInfo { ownerType: string; carrierName: string | null; carrierTin: string | null; customerTin: string | null }

/**
 * Mashina boshqa korxonaga biriktirilganda TTY'da kim tashuvchi bo'ladi.
 * mode: 'owner' — mashina egasi (manba korxona); 'self' — mashinadan foydalanayotgan korxonaning o'zi (ijara va h.k.).
 * Yollangan va mijoz mashinasining egasi o'zgarmaydi. Xato bo'lsa — matn qaytadi.
 */
export function attachedCarrier(v: CarrierInfo, source: { name?: string | null; tin?: string | null }, targetTin: string | null | undefined, mode: 'owner' | 'self'): CarrierInfo | string {
  const own: CarrierInfo = { ownerType: 'own', carrierName: null, carrierTin: null, customerTin: null }
  const target = digits(targetTin)
  if (digits(v.customerTin)) return target && digits(v.customerTin) === target ? own : { ownerType: v.ownerType, carrierName: v.carrierName, carrierTin: v.carrierTin, customerTin: v.customerTin }
  if (v.ownerType === 'third_party') return target && digits(v.carrierTin) === target ? own : { ownerType: 'third_party', carrierName: v.carrierName, carrierTin: v.carrierTin, customerTin: null }
  if (mode === 'self') return own
  const tin = digits(source.tin)
  if (![9, 14].includes(tin.length)) return "Mashina egasi bo'lgan korxonaning STIR'i Sozlamalarda kiritilmagan"
  return { ownerType: 'third_party', carrierName: source.name || null, carrierTin: tin, customerTin: null }
}

/** Mashinaning o'ziga tegishli maydonlar — hamma korxonada bir xil. Egalik, reys limiti va faollik har korxonada alohida. */
export const SHARED_FIELDS = ['plateNumber', 'vehicleModel', 'trailerPlate', 'trailerModel', 'driverName', 'driverPinfl', 'driverPhone', 'maxCapacity', 'cargoType', 'pausedUntil'] as const
const DIDOX_FIELDS = ['plateNumber', 'vehicleModel', 'trailerPlate', 'trailerModel', 'driverPinfl']

/** Tahrirda haqiqatan o'zgargan umumiy maydonlar (boshqa korxonalardagi nusxaga ham yoziladi) */
export function sharedChanges(before: Record<string, any>, after: Record<string, any>): Record<string, any> {
  const out: Record<string, any> = {}
  for (const k of SHARED_FIELDS) {
    const eq = k === 'maxCapacity' ? Number(before[k]) === Number(after[k]) : same(before[k], after[k])
    if (!eq) out[k] = after[k] ?? null
  }
  if (DIDOX_FIELDS.some(k => k in out)) { out.didoxBlocked = null; out.didoxBlockedAt = null }
  return out
}

/** Hujjatdagi sotuvchi shu korxona emasmi (ikkala STIR ham ma'lum bo'lsagina) */
export function isForeignSeller(sellerTin: unknown, companyTin: unknown): boolean {
  const s = digits(sellerTin), c = digits(companyTin)
  return Boolean(s && c && s !== c)
}
