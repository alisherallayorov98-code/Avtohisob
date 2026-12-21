// Soxta EkoHisob API — testlar va 50 gaplik baholash skripti uchun (bazasiz, tarmoqsiz).
// Haqiqiy API kabi: faqat ruxsat etilgan tumanlar ko'rinadi, takror STIR rad etiladi, yozishlar qayd qilinadi.

import {
  CreateEntityInput, DebtorsResult, EkoApi, EkoApiError, EntityBrief, PaymentOutcome, RecordPaymentInput,
} from './ekoApi'
import { normalizeName } from './text'

export const FAKE_DISTRICTS = [
  { id: 'd-chust', name: 'Chust tumani' },
  { id: 'd-pop', name: 'Pop tumani' },
  { id: 'd-uychi', name: 'Uychi tumani' },
]

export function fakeEntities(): EntityBrief[] {
  const mk = (
    id: string, name: string, stir: string, districtId: string, fee: number, debt: number,
    unpaid: string[], status = 'active',
  ): EntityBrief => ({
    id, name, stir, phone: null, address: null, status, monthlyFee: fee, billingMode: 'monthly_fixed',
    districtId, districtName: FAKE_DISTRICTS.find(d => d.id === districtId)!.name,
    debtAmount: debt, unpaidMonths: unpaid, advance: 0,
  })
  return [
    mk('e-baraka', "Baraka do'koni", '200100100', 'd-chust', 200000, 400000, ['2026-11', '2026-12']),
    mk('e-baraka2', 'Baraka Savdo MChJ', '200100101', 'd-chust', 500000, 0, []),
    mk('e-nur', 'Nur Plast MChJ', '300200200', 'd-pop', 350000, 1050000, ['2026-10', '2026-11', '2026-12']),
    mk('e-oq', "Oq Yo'l Servis", '300200201', 'd-pop', 250000, 0, [], 'inactive'),
    mk('e-chinor', 'Chinor restorani', '400300300', 'd-uychi', 800000, 2400000, ['2026-10', '2026-11', '2026-12']),
    mk('e-sharq', 'Sharq Yulduzi MChJ', '400300301', 'd-chust', 300000, 300000, ['2026-12']),
  ]
}

export class FakeEkoApi implements EkoApi {
  entities: EntityBrief[]
  created: CreateEntityInput[] = []
  payments: RecordPaymentInput[] = []
  failNextPaymentWith: EkoApiError | null = null
  private seenKeys = new Map<string, PaymentOutcome>()

  /** `districtIds` — foydalanuvchining hududi (admin uchun hammasi). */
  constructor(public districtIds: string[] = FAKE_DISTRICTS.map(d => d.id), entities: EntityBrief[] = fakeEntities()) {
    this.entities = entities
  }

  private visible(): EntityBrief[] { return this.entities.filter(e => this.districtIds.includes(e.districtId)) }

  async searchEntities(query: string, limit = 8): Promise<EntityBrief[]> {
    const q = normalizeName(query)
    const digits = query.replace(/\D/g, '')
    return this.visible()
      .filter(e => normalizeName(e.name).includes(q) || (digits.length >= 4 && (e.stir ?? '').includes(digits)))
      .slice(0, limit)
  }

  async getEntity(id: string): Promise<EntityBrief> {
    const e = this.visible().find(x => x.id === id)
    if (!e) throw new EkoApiError(404, 'Tashkilot topilmadi')
    return e
  }

  async listDebtors(limit: number, districtId?: string): Promise<DebtorsResult> {
    const rows = this.visible()
      .filter(e => e.status === 'active' && e.debtAmount > 0 && (!districtId || e.districtId === districtId))
      .sort((a, b) => b.debtAmount - a.debtAmount)
    return {
      month: '2026-12',
      totalDebtors: rows.length,
      totalDebtAmount: rows.reduce((s, e) => s + e.debtAmount, 0),
      top: rows.slice(0, limit).map(e => ({
        id: e.id, name: e.name, mahallaName: '—', debtAmount: e.debtAmount, unpaidMonths: e.unpaidMonths,
      })),
      truncated: false,
    }
  }

  async listDistricts(): Promise<{ id: string; name: string }[]> {
    return FAKE_DISTRICTS.filter(d => this.districtIds.includes(d.id))
  }

  async createEntity(input: CreateEntityInput): Promise<{ id: string; name: string }> {
    if (!this.districtIds.includes(input.districtId)) throw new EkoApiError(403, 'Ushbu tumanga kirish taqiqlangan')
    if (this.entities.some(e => e.stir === input.stir)) {
      throw new EkoApiError(409, 'Bu STIR bilan tashkilot allaqachon kiritilgan', 'DUPLICATE_STIR')
    }
    this.created.push(input)
    const id = `e-new-${this.created.length}`
    this.entities.push({
      id, name: input.name, stir: input.stir, phone: input.phone ?? null, address: input.address ?? null,
      status: 'active', monthlyFee: input.monthlyFee ?? 0, billingMode: input.billingMode ?? 'variable',
      districtId: input.districtId, districtName: FAKE_DISTRICTS.find(d => d.id === input.districtId)?.name ?? null,
      debtAmount: 0, unpaidMonths: [], advance: 0,
    })
    return { id, name: input.name }
  }

  async recordPayment(input: RecordPaymentInput): Promise<PaymentOutcome> {
    if (this.failNextPaymentWith) {
      const e = this.failNextPaymentWith
      this.failNextPaymentWith = null
      throw e
    }
    const prev = this.seenKeys.get(input.idempotencyKey) // haqiqiy API kabi: bir kalit — bir to'lov
    if (prev) return prev
    const e = await this.getEntity(input.entityId)
    this.payments.push(input)
    const out: PaymentOutcome = {
      receiptNumber: `EKO-2026-${String(this.payments.length).padStart(5, '0')}`,
      remaining: Math.max(0, e.debtAmount - input.amount),
      advance: Math.max(0, input.amount - e.debtAmount),
      allocations: [{ month: input.month, amount: input.amount }],
    }
    this.seenKeys.set(input.idempotencyKey, out)
    return out
  }
}
