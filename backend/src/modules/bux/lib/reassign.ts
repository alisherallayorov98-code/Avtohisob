// Buxgalteriya / ETTN — Didox rad etgan TTY'dagi mashinani boshqasiga almashtirish tekshiruvlari (pure).
// Bloklovchi (blockers) — almashtirib bo'lmaydi; ogohlantirish (warnings) — tasdiq bilan o'tadi.

import { vehicleFits, Packaging } from './cargoType'

export interface RVehicle {
  id: string; plateNumber: string; maxCapacity: number; maxDailyTrips?: number | null; cargoType?: string | null
  isActive?: boolean | null; pausedUntil?: string | null; customerTin?: string | null; didoxBlocked?: string | null
}
export interface RTrip { id: string; ttnNumber: string; date: string; buyerTin: string; quantity: number; packaging?: string | null; vehicleId?: string | null; state: string }

export function reassignCheck(v: RVehicle, trips: RTrip[], tripsOnDay: Record<string, number>): { blockers: string[]; warnings: string[] } {
  const blockers: string[] = []
  const warnings: string[] = []
  if (v.isActive === false) blockers.push(`${v.plateNumber} faol emas`)
  if (v.didoxBlocked) blockers.push(`${v.plateNumber} — Didox rad etgan: ${v.didoxBlocked}. Avval mashinani tuzating`)
  for (const t of trips) {
    const tag = `TTY ${t.ttnNumber}`
    if (t.state === 'sent') blockers.push(`${tag}: Didox'da yuborilgan — mashinasi o'zgartirilmaydi`)
    if (t.vehicleId === v.id) blockers.push(`${tag}: shu mashinaning o'zi`)
    if (v.customerTin && v.customerTin !== t.buyerTin) blockers.push(`${tag}: ${v.plateNumber} — boshqa mijozning o'z mashinasi`)
    const pkg = (t.packaging === 'bag' || t.packaging === 'bulk' ? t.packaging : 'any') as Packaging
    if (!vehicleFits(v, pkg)) blockers.push(`${tag}: ${v.plateNumber} ${pkg === 'bulk' ? "sochma (sementovoz) yuk tashimaydi" : 'qopli yuk tashimaydi (sementovoz)'}`)
    if (v.pausedUntil && v.pausedUntil >= t.date) warnings.push(`${tag}: ${v.plateNumber} ${v.pausedUntil.split('-').reverse().join('.')} gacha ta'mirda`)
    if (v.maxCapacity > 0 && t.quantity > v.maxCapacity + 0.0005) warnings.push(`${tag}: ${t.quantity} t — ${v.plateNumber} sig'imi ${v.maxCapacity} t`)
  }
  // Kunlik reys limiti: o'sha kuni mavjud reyslar + yangi qo'shilayotganlar
  const add: Record<string, number> = {}
  for (const t of trips) if (t.vehicleId !== v.id) add[t.date] = (add[t.date] || 0) + 1
  const limit = v.maxDailyTrips || 2
  for (const [day, n] of Object.entries(add)) {
    const total = (tripsOnDay[day] || 0) + n
    if (total > limit) warnings.push(`${day.split('-').reverse().join('.')}: ${v.plateNumber} kuniga ${limit} reys, bu bilan ${total} ta bo'ladi`)
  }
  return { blockers: [...new Set(blockers)], warnings: [...new Set(warnings)] }
}
