import { request, expect, type APIRequestContext, type Page } from '@playwright/test'

/** Staging API manzili (launcher: backend/scripts/eko-staging-server.ts, port 3101). */
export const API = process.env.E2E_API_URL ?? 'http://localhost:3101/api/ekohisob'
export const PASSWORD = process.env.E2E_EKO_PASSWORD ?? ''
export const LOGINS = {
  admin: process.env.E2E_EKO_ADMIN ?? 'admin1@staging.local',
  inspector: process.env.E2E_EKO_INSPECTOR ?? 'inspektor1@staging.local',
  supervisor: process.env.E2E_EKO_SUPERVISOR ?? 'boshliq1@staging.local',
}
export type Role = keyof typeof LOGINS

/** Himoya: production yoki tashqi manzilga E2E yuritilmaydi. */
export function assertLocalTarget(url: string = API): void {
  const host = new URL(url).hostname
  if (!['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)) {
    throw new Error(`E2E faqat local staging'ga qarshi yuritiladi (API=${host}). Production'ga ulanmang.`)
  }
}

export const stamp = () => `E2E-${new Date().toISOString().slice(0, 19).replace(/\D/g, '')}`
export const uniq = (p: string) => `${stamp()}-${p}-${Math.random().toString(36).slice(2, 6)}`

export function monthOffset(back: number): string {
  const d = new Date()
  d.setUTCDate(1)
  d.setUTCMonth(d.getUTCMonth() - back)
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export async function apiCtx(): Promise<APIRequestContext> {
  assertLocalTarget()
  if (!PASSWORD) throw new Error('E2E_EKO_PASSWORD o\'rnatilmagan (docs/ekohisob-staging.md)')
  return request.newContext({ baseURL: API.replace(/\/?$/, '/') })
}

export async function login(ctx: APIRequestContext, role: Role): Promise<string> {
  const r = await ctx.post('auth/login', { data: { email: LOGINS[role], password: PASSWORD } })
  expect(r.ok(), `${role} login: ${r.status()}`).toBeTruthy()
  return (await r.json()).data.token as string
}

export class Eko {
  constructor(private ctx: APIRequestContext, public token: string) {}
  private h(extra: Record<string, string> = {}) { return { Authorization: `Bearer ${this.token}`, ...extra } }
  async get(path: string) {
    const r = await this.ctx.get(path, { headers: this.h() })
    return { status: r.status(), body: await r.json().catch(() => ({})) }
  }
  async post(path: string, data: unknown, headers: Record<string, string> = {}) {
    const r = await this.ctx.post(path, { data, headers: this.h(headers) })
    return { status: r.status(), body: await r.json().catch(() => ({})) }
  }
  async del(path: string, data?: unknown) {
    const r = await this.ctx.delete(path, { headers: this.h(), data })
    return { status: r.status(), body: await r.json().catch(() => ({})) }
  }
  async put(path: string, data: unknown) {
    const r = await this.ctx.put(path, { headers: this.h(), data })
    return { status: r.status(), body: await r.json().catch(() => ({})) }
  }
  async patch(path: string, data: unknown) {
    const r = await this.ctx.patch(path, { headers: this.h(), data })
    return { status: r.status(), body: await r.json().catch(() => ({})) }
  }

  async districtId(): Promise<string> {
    const r = await this.get('districts')
    const list = (r.body.data ?? []) as Array<{ id: string }>
    expect(list.length, 'staging bazada kamida bitta tuman kerak').toBeGreaterThan(0)
    return list[0].id
  }

  /** Oylik belgilangan tashkilot + oylar uchun hisob (charge). startBack — necha oy oldin shartnoma boshlangan. */
  async createFixedEntity(opts: { fee: number; startBack?: number; name?: string }) {
    const districtId = await this.districtId()
    const startBack = opts.startBack ?? 0
    const r = await this.post('entities', {
      name: opts.name ?? uniq('tashkilot'), address: 'E2E manzil', districtId,
      monthlyFee: opts.fee, billingMode: 'monthly_fixed', entityType: 'legal',
      contractStartMonth: monthOffset(startBack),
    })
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300)
    const id = r.body.data.id as string
    for (let b = startBack; b >= 0; b--) {
      const g = await this.post('charges/generate', { month: monthOffset(b) })
      expect(g.status, JSON.stringify(g.body)).toBeLessThan(300)
    }
    return { id, name: r.body.data.name as string }
  }

  async createTalonEntity(cubicPrice: number) {
    const districtId = await this.districtId()
    const r = await this.post('entities', {
      name: uniq('talon'), address: 'E2E manzil', districtId,
      monthlyFee: 0, cubicPrice, billingMode: 'talon', entityType: 'legal',
    })
    expect(r.status, JSON.stringify(r.body)).toBeLessThan(300)
    return { id: r.body.data.id as string }
  }

  pay(entityId: string, month: string, amount: number, extra: Record<string, unknown> = {}, key?: string) {
    return this.post('payments', { entityId, month, amount, ...extra }, key ? { 'Idempotency-Key': key } : {})
  }

  async debt(entityId: string): Promise<number> {
    const r = await this.get(`entities/${entityId}/card`)
    expect(r.status).toBe(200)
    return Number(r.body.data.debt.totalDebt)
  }
}

export async function newEko(role: Role = 'admin'): Promise<Eko> {
  const ctx = await apiCtx()
  return new Eko(ctx, await login(ctx, role))
}

/** UI orqali kirish (login sahifasi). */
export async function uiLogin(page: Page, role: Role): Promise<void> {
  await page.goto('/ekohisob/login')
  await page.getByLabel('Email yoki telefon').fill(LOGINS[role])
  await page.getByLabel('Parol', { exact: true }).fill(PASSWORD)
  await page.getByRole('button', { name: 'Kirish' }).click()
  await page.waitForURL(/\/ekohisob\/(?!login)/)
}
