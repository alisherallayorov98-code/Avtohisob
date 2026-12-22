import { test, expect } from '@playwright/test'
import { newEko, uniq, monthOffset, type Eko } from './helpers'

/**
 * "Uchburchak" — bitta tashkilot qarzi to'rt joyda bir xil bo'lishi shart:
 *  (1) kartochka  GET /entities/:id/card           -> debt.totalDebt
 *  (2) akt-sverka GET /entities/:id/reconciliation -> max(0, closingBalance)
 *  (3) ro'yxat    GET /entities?q=nom              -> debtAmount
 *  (4) mini ilova GET /dashboard/map               -> debtAmount (oddiy token bilan; /tg/auth Telegram imzosini talab qiladi)
 * Mos kelmasa — tashkilot id va to'rt raqam chop etiladi.
 */
let eko: Eko
test.beforeAll(async () => { eko = await newEko('admin') })

type Four = { id: string; card: number; recon: number; list: number | null; map: number | null }

async function four(id: string, name: string): Promise<Four> {
  const card = Number((await eko.get(`entities/${id}/card`)).body.data.debt.totalDebt)
  const closing = Number((await eko.get(`entities/${id}/reconciliation`)).body.data.closingBalance)
  const listRes = await eko.get(`entities?search=${encodeURIComponent(name)}&limit=50`)
  const listRows = (listRes.body.data?.items ?? listRes.body.data ?? []) as Array<{ id: string; debtAmount?: number }>
  const l = listRows.find(r => r.id === id)
  const mapRes = await eko.get('dashboard/map')
  const mapRows = (mapRes.body.data?.entities ?? mapRes.body.data ?? []) as Array<{ id: string; debtAmount?: number }>
  const m = Array.isArray(mapRows) ? mapRows.find(r => r.id === id) : undefined
  return { id, card, recon: Math.max(0, closing), list: l?.debtAmount ?? null, map: m?.debtAmount ?? null }
}

function same(f: Four): boolean {
  return f.list === f.card && f.recon === f.card && (f.map === null || f.map === f.card)
}

test('uchburchak: yangi tashkilotlar (qarz, qisman, avans, ko\'p oy)', async () => {
  const cases = [
    { fee: 100_000, startBack: 0, pay: 0 },
    { fee: 100_000, startBack: 0, pay: 40_000 },
    { fee: 100_000, startBack: 0, pay: 160_000 },
    { fee: 100_000, startBack: 3, pay: 250_000 },
  ]
  for (const c of cases) {
    const name = uniq('uchburchak')
    const e = await eko.createFixedEntity({ fee: c.fee, startBack: c.startBack, name })
    if (c.pay) expect((await eko.pay(e.id, monthOffset(0), c.pay)).status).toBe(201)
    const loc = await eko.put(`entities/${e.id}/location`, { lat: 41.3, lon: 69.25 })
    expect(loc.status, JSON.stringify(loc.body)).toBeLessThan(300)
    const f = await four(e.id, name)
    expect(f.map, `xaritada yo'q: ${JSON.stringify(f)}`).not.toBeNull()
    expect(same(f), `UCHBURCHAK MOS EMAS: ${JSON.stringify(f)}`).toBe(true)
  }
})

test('uchburchak: mavjud 20 ta tasodifiy tashkilot', async () => {
  const res = await eko.get('entities?limit=200')
  const rows = (res.body.data?.items ?? res.body.data ?? []) as Array<{ id: string; name: string }>
  const sample = [...rows].sort(() => Math.random() - 0.5).slice(0, 20)
  const bad: Four[] = []
  for (const r of sample) {
    const f = await four(r.id, r.name)
    if (!same(f)) bad.push(f)
  }
  expect(bad, `MOS KELMAGANLAR: ${JSON.stringify(bad)}`).toEqual([])
})
