// Buxgalteriya / ETTN — reyslar jurnalidan hisobot: yuk turi, mashina, mijoz bo'yicha.

export interface TripRow {
  date: string
  invoiceNumber?: string | null
  buyerTin?: string | null
  buyerName?: string | null
  packaging?: string | null
  vehicleId?: string | null
  plateNumber?: string | null
  quantity: number
  /** faktura TTY'ga necha kun kech tushdi (0 — o'z vaqtida) */
  lateDays?: number | null
}

const r3 = (n: number) => Math.round(n * 1000) / 1000

export function buildReport(log: TripRow[], from?: string | null, to?: string | null) {
  const rows = log.filter(r => (!from || r.date >= from) && (!to || r.date <= to))
  const byType: Record<string, { trips: number; tons: number }> = {}
  const byVehicle: Record<string, { plateNumber: string; trips: number; tons: number }> = {}
  const byBuyer: Record<string, { buyerTin: string; buyerName: string; trips: number; tons: number }> = {}
  const byDay: Record<string, { date: string; trips: number; tons: number }> = {}
  let totalTons = 0
  let lateTrips = 0
  for (const r of rows) {
    const q = Number(r.quantity) || 0
    if (Number(r.lateDays) > 0) lateTrips++
    totalTons += q
    const t = r.packaging || 'any'
    byType[t] = byType[t] || { trips: 0, tons: 0 }
    byType[t].trips++; byType[t].tons = r3(byType[t].tons + q)
    const vk = r.plateNumber || r.vehicleId || '—'
    byVehicle[vk] = byVehicle[vk] || { plateNumber: vk, trips: 0, tons: 0 }
    byVehicle[vk].trips++; byVehicle[vk].tons = r3(byVehicle[vk].tons + q)
    const bk = r.buyerTin || r.buyerName || '—'
    byBuyer[bk] = byBuyer[bk] || { buyerTin: r.buyerTin || '', buyerName: r.buyerName || '', trips: 0, tons: 0 }
    byBuyer[bk].trips++; byBuyer[bk].tons = r3(byBuyer[bk].tons + q)
    byDay[r.date] = byDay[r.date] || { date: r.date, trips: 0, tons: 0 }
    byDay[r.date].trips++; byDay[r.date].tons = r3(byDay[r.date].tons + q)
  }
  const desc = (a: { tons: number }, b: { tons: number }) => b.tons - a.tons
  return {
    totalTrips: rows.length,
    totalTons: r3(totalTons),
    lateTrips,
    byType,
    byVehicle: Object.values(byVehicle).sort(desc),
    byBuyer: Object.values(byBuyer).sort(desc),
    byDay: Object.values(byDay).sort((a, b) => a.date.localeCompare(b.date)),
  }
}

export const PACKAGING_LABEL: Record<string, string> = { bag: 'Qopli', bulk: 'Sochma (sementovoz)', any: 'Turi belgilanmagan' }
