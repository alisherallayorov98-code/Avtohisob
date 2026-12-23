// Mashina kuniga necha km yuradi va hozir harakatdami — hamma prognozning asosi.
import { type Ctx, DAY_MS, uzDay } from '../context'
import type { VehicleSnap } from '../types'

export interface KmRate { perDay: number; source: string }

/** Sutkalik km. GPS bo'lsa 30 va 7 kunlik sur'atning kattasi (tezlashgan bo'lsa ertaroq ogohlantiradi); bo'lmasa quyish odometrlari. */
export function kmRate(c: Ctx, v: VehicleSnap): KmRate | null {
  const d30 = c.kmBetween(v.id, c.ago(30), c.now)
  if (d30 != null) {
    // kmBetween ikkala chekka kunni ham oladi: 31 va 8 kalendar kun
    const d7 = c.kmBetween(v.id, c.ago(7), c.now) || 0
    return { perDay: Math.max(d30 / 31, d7 / 8), source: 'GPS, oxirgi 30 kun' }
  }
  const odo = (c.fuelByV.get(v.id) || []).filter(r => r.odometer > 0 && r.date >= c.ago(120))
  if (odo.length < 3) return null
  const a = odo[0], b = odo[odo.length - 1]
  const days = (b.date.getTime() - a.date.getTime()) / DAY_MS
  const perDay = (b.odometer - a.odometer) / days
  // Orqaga ketgan yoki aqlga sig'maydigan odometr — prognoz qilinmaydi
  if (days < 14 || !(perDay > 0) || perDay > 1200) return null
  return { perDay, source: "yoqilg'i yozuvlaridagi odometr" }
}

/** Oxirgi 3 kunda yurganmi: true/false, GPS bo'lmasa null (noma'lum) */
export function isMoving(c: Ctx, vid: string): boolean | null {
  const km = c.kmBetween(vid, c.ago(3), c.now)
  return km == null ? null : km >= 5
}

export const daysTo = (c: Ctx, d: Date): number =>
  Math.round((Date.parse(uzDay(d)) - Date.parse(uzDay(c.now))) / DAY_MS)

export const inDays = (c: Ctx, n: number): Date => new Date(c.now.getTime() + n * DAY_MS)

export function levelOf(daysLeft: number | null): 'week' | 'month' | 'later' {
  if (daysLeft == null || daysLeft > 30) return 'later'
  return daysLeft <= 7 ? 'week' : 'month'
}

/** "bugun", "3 kundan keyin", "5 kun oldin o'tgan" */
export function whenText(n: number): string {
  if (n === 0) return 'bugun'
  if (n < 0) return `${-n} kun oldin o'tgan`
  return n === 1 ? 'ertaga' : `${n} kundan keyin`
}

/** "Isuzu" + "ISUZU NPR" → "ISUZU NPR" (marka model ichida takrorlansa bir marta) */
export const modelName = (v: Pick<VehicleSnap, 'brand' | 'model'>): string =>
  (v.model.toLowerCase().startsWith(v.brand.toLowerCase()) ? v.model : `${v.brand} ${v.model}`).trim()
