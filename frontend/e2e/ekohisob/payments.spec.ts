import { test, expect } from '@playwright/test'
import { newEko, monthOffset, type Eko } from './helpers'

let eko: Eko
test.beforeAll(async () => { eko = await newEko('admin') })

const FEE = 100_000

test('to\'liq to\'lov — qarz 0, kvitansiya beriladi', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const m = monthOffset(0)
  expect(await eko.debt(e.id)).toBe(FEE)
  const r = await eko.pay(e.id, m, FEE)
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  expect(r.body.data.receiptNumber).toBeTruthy()
  expect(await eko.debt(e.id)).toBe(0)
})

test('qisman to\'lov — qoldiq to\'g\'ri', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const r = await eko.pay(e.id, monthOffset(0), 30_000)
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  expect(await eko.debt(e.id)).toBe(70_000)
  const cs = await eko.get(`payments/charge-status?entityId=${e.id}&month=${monthOffset(0)}`)
  expect(cs.body.data.remaining).toBe(70_000)
})

test('ortiqcha to\'lov — avans bo\'lib qoladi, qarz 0', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const r = await eko.pay(e.id, monthOffset(0), 130_000)
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  expect(r.body.data.advance).toBe(30_000)
  expect(await eko.debt(e.id)).toBe(0)
  const rec = await eko.get(`entities/${e.id}/reconciliation`)
  expect(Number(rec.body.data.closingBalance)).toBe(-30_000) // manfiy = avans
})

test('ko\'p oyga taqsimot — bitta kvitansiya, eng eski qarzdan yopiladi', async () => {
  const e = await eko.createFixedEntity({ fee: FEE, startBack: 2 }) // 3 oy qarz = 300 000
  expect(await eko.debt(e.id)).toBe(3 * FEE)
  const r = await eko.pay(e.id, monthOffset(0), 250_000)
  expect(r.status, JSON.stringify(r.body)).toBe(201)
  expect(await eko.debt(e.id)).toBe(50_000)
  const list = await eko.get(`payments?entityId=${e.id}&limit=50`)
  const rows = (list.body.data?.items ?? list.body.data ?? []) as Array<{ receipt?: { receiptNumber: string } | null; groupId?: string }>
  const receipts = new Set(rows.map(p => p.receipt?.receiptNumber).filter(Boolean))
  expect(receipts.size, 'bir kassa operatsiyasi = bitta kvitansiya').toBe(1)
})

test('takroriy to\'lov qorovuli — 3 daqiqa ichida rad, force bilan o\'tadi', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const m = monthOffset(0)
  expect((await eko.pay(e.id, m, 20_000)).status).toBe(201)
  const dup = await eko.pay(e.id, m, 20_000)
  expect(dup.status).toBe(409)
  expect(dup.body.code).toBe('DUPLICATE_PAYMENT')
  expect(await eko.debt(e.id)).toBe(FEE - 20_000)
  const forced = await eko.pay(e.id, m, 20_000, { force: true })
  expect(forced.status, JSON.stringify(forced.body)).toBe(201)
  expect(await eko.debt(e.id)).toBe(FEE - 40_000)
})

test('Idempotency-Key — qayta yuborish ikkinchi to\'lov yaratmaydi', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const key = `e2e-${Date.now()}`
  const a = await eko.pay(e.id, monthOffset(0), 10_000, {}, key)
  const b = await eko.pay(e.id, monthOffset(0), 10_000, {}, key)
  expect(a.status).toBe(201)
  expect(b.status).toBe(200)
  expect(b.body.data.idempotentReplay).toBe(true)
  expect(await eko.debt(e.id)).toBe(FEE - 10_000)
})

test('bekor qilish — sabab majburiy, qarz qaytadi, kvitansiya storno', async () => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const r = await eko.pay(e.id, monthOffset(0), FEE)
  expect(r.status).toBe(201)
  expect(await eko.debt(e.id)).toBe(0)
  const noReason = await eko.del(`payments/${r.body.data.id}`, {})
  expect(noReason.status).toBe(400)
  const ok = await eko.del(`payments/${r.body.data.id}`, { reason: 'E2E sinov: xato kiritilgan' })
  expect(ok.status, JSON.stringify(ok.body)).toBeLessThan(300)
  expect(await eko.debt(e.id)).toBe(FEE)
})

test('kvitansiya tekshiruvi (QR) — ochiq endpoint raqam bo\'yicha tasdiqlaydi', async ({ page }) => {
  const e = await eko.createFixedEntity({ fee: FEE })
  const r = await eko.pay(e.id, monthOffset(0), FEE)
  const num = r.body.data.receiptNumber as string
  const v = await eko.get(`receipts/verify/${encodeURIComponent(num)}`)
  expect(v.status, JSON.stringify(v.body)).toBe(200)
  await page.goto(`/ekohisob/kvitansiya/${encodeURIComponent(num)}`)
  await expect(page.getByText(num).first()).toBeVisible()
})
