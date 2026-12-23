// Buxgalteriya / ETTN — yuk taqsimlash (AvtoETTN splitter.js porti, xatti-harakati bir xil).
// Qoida: avval ko'p mashina 1 reysdan, keyin kam mashina ko'p reysdan; eng kam reys
// bajargan mashinaga ustunlik — mashinalar teng yuklanadi. Kunlik reys limiti, ta'mirdagi
// (pausedUntil) mashina, mijozning o'z mashinasi va qopli/sochma moslik hisobga olinadi.

import { vehicleFits, packagingGroups, InvoiceLike, Packaging } from './cargoType'

export interface FleetVehicle {
  id: string
  maxCapacity: number | string | null
  maxDailyTrips?: number | string | null
  cargoType?: string | null
  isActive?: boolean | null
  /** 'YYYY-MM-DD' — shu kungacha (shu kun ham) ta'mirda */
  pausedUntil?: string | null
  /** Mijozning o'z mashinasi: faqat shu STIR fakturalarida ishlatiladi */
  customerTin?: string | null
  /** Didox mashina ma'lumotini rad etgan (sabab) — tuzatilguncha avtomatik taqsimotga kirmaydi */
  didoxBlocked?: string | null
}

export interface DispatchInvoice extends InvoiceLike { id: string; buyerTin?: string | null; quantity: number | string }

export interface Allocation { invoiceId: string; vehicleId: string; packaging: Packaging; tripIndex: number; quantity: number }
export interface Remaining { invoiceId: string; packaging?: Packaging; remainingQty: number; reason?: 'no_vehicle' | 'trip_limit' }

const cap = (v: FleetVehicle) => { const c = Number(v.maxCapacity); return c > 0 ? c : 0 }
const trips = (v: FleetVehicle) => parseInt(String(v.maxDailyTrips ?? '')) || 2
const r3 = (n: number) => Math.round(n * 1000) / 1000

/** Mashina shu kuni ishlay oladimi: faol va ta'mir muddati o'tgan */
export function isAvailable(v: FleetVehicle, today: string): boolean {
  if (v.isActive === false) return false
  if (v.didoxBlocked) return false
  return !(v.pausedUntil && String(v.pausedUntil) >= today)
}

/** Bitta hajmni tanlangan mashinalarga taqsimlash (round-robin: hamma 1-reys, keyin 2-reys) */
export function autoSplit(totalQuantity: number, vehicles: FleetVehicle[], today: string, packaging: Packaging = 'any') {
  const active = vehicles.filter(v => isAvailable(v, today) && cap(v) > 0 && vehicleFits(v, packaging))
  if (totalQuantity <= 0 || active.length === 0) return { allocations: [] as { vehicleId: string; quantity: number; tripIndex: number }[], remaining: totalQuantity }
  const maxTrips = Math.max(...active.map(trips))
  const slots: { v: FleetVehicle; trip: number }[] = []
  for (let trip = 1; trip <= maxTrips; trip++) {
    active.filter(v => trips(v) >= trip).sort((a, b) => cap(b) - cap(a)).forEach(v => slots.push({ v, trip }))
  }
  let remaining = totalQuantity
  const allocations: { vehicleId: string; quantity: number; tripIndex: number }[] = []
  for (const s of slots) {
    if (remaining <= 0.001) break
    const q = Math.min(remaining, cap(s.v))
    allocations.push({ vehicleId: s.v.id, quantity: r3(q), tripIndex: s.trip })
    remaining = r3(remaining - q)
  }
  return { allocations, remaining: r3(remaining) }
}

/**
 * Ko'p fakturani parkka taqsimlash. initialTrips — bugun allaqachon bajarilgan reyslar
 * (kunlik limitga qo'shiladi). otherTrips — shu mashinaning boshqa korxonadagi reyslari: limitga QO'SHILMAYDI,
 * faqat navbatda orqaroqqa suradi. Yuk bitta mashinaga sig'sa — eng kichik yetadigani olinadi (katta mashina katta yukka qolsin).
 */
export function bulkAutoDispatch(invoices: DispatchInvoice[], fleet: FleetVehicle[], initialTrips: Record<string, number>, today: string, otherTrips: Record<string, number> = {}) {
  const active = fleet.filter(v => isAvailable(v, today) && cap(v) > 0)
  if (invoices.length === 0 || active.length === 0) {
    return {
      allocations: [] as Allocation[],
      remainingInvoices: invoices.map(inv => ({ invoiceId: inv.id, remainingQty: Number(inv.quantity) || 0, reason: 'no_vehicle' as const })) as Remaining[],
    }
  }
  const tripCount: Record<string, number> = {}
  for (const v of active) tripCount[v.id] = Number(initialTrips[v.id]) || 0

  const allocations: Allocation[] = []
  const remainingInvoices: Remaining[] = []
  for (const inv of invoices) {
    const buyerVehicles = active.filter(v => v.customerTin && String(v.customerTin) === String(inv.buyerTin))
    const baseFleet = buyerVehicles.length > 0 ? buyerVehicles : active.filter(v => !v.customerTin)
    for (const group of packagingGroups(inv)) {
      const eligible = baseFleet.filter(v => vehicleFits(v, group.packaging))
      let left = group.quantity
      while (left > 0.001) {
        const available = eligible.filter(v => tripCount[v.id] < trips(v))
        if (available.length === 0) break
        const load = (v: FleetVehicle) => tripCount[v.id] + (otherTrips[v.id] || 0)
        available.sort((a, b) => (load(a) - load(b)) || (cap(b) - cap(a)))
        const free = available.filter(v => load(v) === load(available[0]) && cap(v) >= left - 0.0005)
        const v = free.length ? free[free.length - 1] : available[0]
        const q = Math.min(left, cap(v))
        allocations.push({ invoiceId: inv.id, vehicleId: v.id, packaging: group.packaging, tripIndex: tripCount[v.id] + 1, quantity: r3(q) })
        tripCount[v.id]++
        left = r3(left - q)
      }
      if (left > 0.001) {
        remainingInvoices.push({ invoiceId: inv.id, packaging: group.packaging, remainingQty: r3(left), reason: eligible.length === 0 ? 'no_vehicle' : 'trip_limit' })
      }
    }
  }
  return { allocations, remainingInvoices }
}
