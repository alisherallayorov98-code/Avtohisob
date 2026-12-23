// Robot o'z gapini tekshiradi: oldindan aytgan xavfi nima bilan tugadi. PURE.
import type { RiskKind } from './types'

export type Outcome = 'prevented' | 'late' | 'happened' | 'cleared' | 'dropped'

export interface ForecastRow { kind: string; dueAt: Date | null; firstDueAt: Date | null; firstSeenAt: Date }

/**
 * Sikl tugadi (moy almashtirildi, sug'urta yangilandi, qism keldi) — vaqtidami?
 * prevented — muddatdan oldin; late — muddat o'tgach; happened — dvigatel baribir buzildi;
 * cleared — belgilar yo'qoldi yoki eslatma edi (yutuq deb SANALMAYDI); dropped — mashina ishdan chiqarilgan.
 */
export function decideOutcome(r: ForecastRow, ctx: { /** Qachon bajarilgan (null — bajarilgani tasdiqlanmadi) */ doneAt: Date | null; vehicleActive: boolean; engineEvent: boolean }): Outcome {
  if (!ctx.vehicleActive) return 'dropped'
  const kind = r.kind as RiskKind
  if (kind === 'engine') return ctx.engineEvent ? 'happened' : 'cleared'
  if (!ctx.doneAt) return 'cleared'
  if (kind === 'safety') return 'prevented'
  if (kind === 'warranty' || kind === 'tire' || !r.dueAt) return 'cleared'
  // Aytilganda allaqachon o'tib ketgan bo'lsa — oldindan aytilmagan, yutuq emas
  if (r.firstDueAt && r.firstDueAt.getTime() < r.firstSeenAt.getTime() - 86400000) return 'late'
  return ctx.doneAt.getTime() <= r.dueAt.getTime() + 86400000 ? 'prevented' : 'late'
}

export interface TrackRecord { prevented: number; late: number; happened: number; open: number; avgLeadDays: number | null; sinceDays: number }

export function trackRecord(rows: Array<{ status: string; firstSeenAt: Date; closedAt: Date | null }>, sinceDays: number): TrackRecord {
  const n = (s: string) => rows.filter(r => r.status === s).length
  const lead = rows.filter(r => r.status === 'prevented' && r.closedAt).map(r => (r.closedAt!.getTime() - r.firstSeenAt.getTime()) / 86400000)
  return {
    prevented: n('prevented'), late: n('late'), happened: n('happened'), open: n('open'), sinceDays,
    avgLeadDays: lead.length ? Math.round(lead.reduce((a, b) => a + b, 0) / lead.length) : null,
  }
}
