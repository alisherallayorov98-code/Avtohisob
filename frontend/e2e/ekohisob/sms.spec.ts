import { test, expect } from '@playwright/test'
import { newEko, type Eko } from './helpers'

let eko: Eko
test.beforeAll(async () => { eko = await newEko('admin') })

// EKO_STAGING=1 da SMS HECH QACHON tashqariga chiqmaydi: provayder javobi "staging" bilan almashtiriladi.
test('SMS: staging rejimida haqiqiy yuborilmaydi (providerMsgId = "staging")', async () => {
  const e = await eko.createFixedEntity({ fee: 100_000 })
  const upd = await eko.put(`entities/${e.id}`, { phone: `99890${Math.floor(1000000 + Math.random() * 9000000)}` })
  expect(upd.status, JSON.stringify(upd.body)).toBeLessThan(300)
  const s = await eko.post('reminders/sms', { entityId: e.id })
  expect(s.status, JSON.stringify(s.body)).toBeLessThan(300)

  const logs = await eko.get('reminders/logs')
  const rows = ((logs.body.data ?? []) as Array<{ providerMsgId: string | null; status: string; entityId: string | null }>).filter(r => r.entityId === e.id)
  expect(rows.length).toBeGreaterThan(0)
  for (const r of rows.filter(r => r.status === 'sent')) {
    expect(r.providerMsgId, 'staging bazada haqiqiy provayder id bo\'lmasligi kerak').toBe('staging')
  }
})
