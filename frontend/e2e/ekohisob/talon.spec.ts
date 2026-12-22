import { test, expect } from '@playwright/test'
import { newEko, type Eko } from './helpers'

let eko: Eko
test.beforeAll(async () => { eko = await newEko('admin') })

test('talon: yaratish → qarz = kub × narx; to\'langan deb belgilash; qaytarish (sabab majburiy)', async () => {
  const e = await eko.createTalonEntity(50_000)
  const t = await eko.post('talons', { entityId: e.id, volume: 2 })
  expect(t.status, JSON.stringify(t.body)).toBeLessThan(300)
  const talonId = t.body.data.id as string
  expect(await eko.debt(e.id)).toBe(100_000)

  const paid = await eko.patch(`talons/${talonId}`, { paid: true })
  expect(paid.status, JSON.stringify(paid.body)).toBeLessThan(300)
  expect(await eko.debt(e.id)).toBe(0)

  const noReason = await eko.patch(`talons/${talonId}`, { paid: false })
  expect(noReason.status).toBe(400)
  const back = await eko.patch(`talons/${talonId}`, { paid: false, reason: 'E2E sinov: xato belgilangan' })
  expect(back.status, JSON.stringify(back.body)).toBeLessThan(300)
  expect(await eko.debt(e.id)).toBe(100_000)
})

test('talon: noto\'g\'ri hajm rad etiladi', async () => {
  const e = await eko.createTalonEntity(50_000)
  const t = await eko.post('talons', { entityId: e.id, volume: -1 })
  expect(t.status).toBe(400)
})
