// EkoHisob AI agent — mavjud EkoHisob API klienti.
//
// Agent bazaga TO'G'RIDAN-TO'G'RI tegmaydi: hamma amal foydalanuvchining o'z tokeni bilan
// `/api/ekohisob/*` orqali o'tadi. Shuning uchun mavjud tekshiruvlar (tenant, tuman doirasi,
// rol, STIR takrori, to'lov qorovuli, audit jurnali) o'zgarishsiz ishlaydi.
//
// Token: `mintUserApiToken` — faqat xotirada, so'rov uchun; DB'dagi tokenVersion bilan.

import { signEkoJwt } from '../lib/ekoJwt'
import type { AgentUser } from './types'

export class EkoApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public data?: unknown) {
    super(message)
    this.name = 'EkoApiError'
  }
}

export interface EntityBrief {
  id: string
  name: string
  stir: string | null
  phone: string | null
  address: string | null
  status: string
  monthlyFee: number
  billingMode: string
  districtId: string
  districtName: string | null
  debtAmount: number
  unpaidMonths: string[]
  advance: number
}

export interface DebtorBrief {
  id: string
  name: string
  mahallaName: string
  debtAmount: number
  unpaidMonths: string[]
}

export interface DebtorsResult {
  month: string
  totalDebtors: number
  totalDebtAmount: number
  top: DebtorBrief[]
  truncated: boolean
}

export interface CreateEntityInput {
  name: string
  stir: string
  districtId: string
  address?: string
  phone?: string
  monthlyFee?: number
  billingMode?: 'monthly_fixed' | 'variable'
  entityType?: 'legal' | 'ip'
}

export interface RecordPaymentInput {
  entityId: string
  month: string
  amount: number
  method?: string
  idempotencyKey: string
}

export interface PaymentOutcome {
  receiptNumber: string | null
  remaining: number
  advance: number
  allocations: { month: string; amount: number }[]
}

/** Agent ishlatadigan API yuzasi. Testlarda va baholash skriptida soxta nusxa beriladi. */
export interface EkoApi {
  searchEntities(query: string, limit?: number): Promise<EntityBrief[]>
  getEntity(id: string): Promise<EntityBrief>
  listDebtors(limit: number, districtId?: string): Promise<DebtorsResult>
  listDistricts(): Promise<{ id: string; name: string }[]>
  createEntity(input: CreateEntityInput): Promise<{ id: string; name: string }>
  recordPayment(input: RecordPaymentInput): Promise<PaymentOutcome>
}

/** Foydalanuvchi uchun qisqa muddatli API tokeni (rol/tuman API tomonida bazadan qayta o'qiladi). */
export function mintUserApiToken(
  user: { id: string; email: string; role: string; orgId: string; tokenVersion: number },
  districtIds: string[],
): string {
  return signEkoJwt({
    id: user.id, email: user.email, role: user.role, orgId: user.orgId,
    districtIds, tv: user.tokenVersion ?? 0,
  })
}

type FetchLike = (url: string, init: any) => Promise<{ status: number; json(): Promise<any> }>

const TIMEOUT_MS = 20_000

export class HttpEkoApi implements EkoApi {
  constructor(
    private baseUrl: string,
    private token: string,
    private fetchImpl: FetchLike = (u, i) => fetch(u, i) as any,
  ) {}

  private async call(method: 'GET' | 'POST', path: string, body?: unknown, extraHeaders: Record<string, string> = {}) {
    let res: { status: number; json(): Promise<any> }
    try {
      res = await this.fetchImpl(this.baseUrl + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
          ...extraHeaders,
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (e: any) {
      throw new EkoApiError(0, `EkoHisob API'ga ulanib bo'lmadi: ${e?.message ?? e}`, 'NETWORK')
    }
    let json: any = null
    try { json = await res.json() } catch { /* bo'sh javob */ }
    if (res.status < 200 || res.status >= 300 || json?.success === false) {
      throw new EkoApiError(res.status, String(json?.error ?? `API xatosi (${res.status})`), json?.code, json?.data)
    }
    return json
  }

  private toBrief(e: any): EntityBrief {
    return {
      id: e.id, name: e.name, stir: e.stir ?? null, phone: e.phone ?? null, address: e.address ?? null,
      status: e.status, monthlyFee: e.monthlyFee ?? 0, billingMode: e.billingMode ?? 'variable',
      districtId: e.districtId, districtName: e.district?.name ?? null,
      debtAmount: e.debtAmount ?? 0, unpaidMonths: e.unpaidMonths ?? [], advance: e.advance ?? 0,
    }
  }

  async searchEntities(query: string, limit = 8): Promise<EntityBrief[]> {
    const q = encodeURIComponent(query.trim().slice(0, 100))
    const j = await this.call('GET', `/entities?search=${q}&limit=${Math.min(Math.max(limit, 1), 20)}`)
    return (j.data ?? []).map((e: any) => this.toBrief(e))
  }

  async getEntity(id: string): Promise<EntityBrief> {
    const j = await this.call('GET', `/entities/${encodeURIComponent(id)}`)
    return this.toBrief(j.data)
  }

  async listDebtors(limit: number, districtId?: string): Promise<DebtorsResult> {
    const qs = new URLSearchParams({ limit: String(Math.min(Math.max(limit, 1), 100)) })
    if (districtId) qs.set('districtId', districtId)
    const j = await this.call('GET', `/dashboard/daily?${qs}`)
    const d = j.data ?? {}
    const rows: DebtorBrief[] = []
    for (const g of d.groups ?? []) {
      for (const e of g.entities ?? []) {
        rows.push({
          id: e.id, name: e.name, mahallaName: g.mahallName ?? '',
          debtAmount: e.debtAmount ?? 0, unpaidMonths: e.unpaidMonths ?? [],
        })
      }
    }
    rows.sort((a, b) => b.debtAmount - a.debtAmount)
    return {
      month: d.month ?? '',
      totalDebtors: d.totalDebtors ?? rows.length,
      totalDebtAmount: d.totalDebtAmount ?? 0,
      top: rows.slice(0, limit),
      truncated: !!j.meta?.truncated,
    }
  }

  async listDistricts(): Promise<{ id: string; name: string }[]> {
    const j = await this.call('GET', '/districts')
    return (j.data ?? []).map((d: any) => ({ id: d.id, name: d.name }))
  }

  async createEntity(input: CreateEntityInput): Promise<{ id: string; name: string }> {
    const j = await this.call('POST', '/entities', input)
    return { id: j.data.id, name: j.data.name }
  }

  async recordPayment(input: RecordPaymentInput): Promise<PaymentOutcome> {
    const { idempotencyKey, ...body } = input
    const j = await this.call('POST', '/payments', { ...body, method: input.method ?? 'cash' }, { 'Idempotency-Key': idempotencyKey })
    const d = j.data ?? {}
    return {
      receiptNumber: d.receiptNumber ?? null,
      remaining: d.remaining ?? 0,
      advance: d.advance ?? 0,
      allocations: (d.allocations ?? []).map((a: any) => ({ month: a.month, amount: a.amount })),
    }
  }
}
