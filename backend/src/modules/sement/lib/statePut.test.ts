// PUT qoidalari: xavfsizlik va to'qnashuv (DB'siz).
import { computePut } from './statePut'

const hash = async (p: string) => `$2b$hashed(${p})`
const base = (over: any = {}) => ({
  oldState: {
    workers: [{ id: 1, name: 'Admin', role: 'admin', password: '$2b$old' }, { id: 2, name: 'Kassir', role: 'kassir', password: '$2b$k' }],
    app_settings: { a: 1 }, cash_rows: [{ id: 1, amount: 5 }], tickets: [{ id: 9, usedTonna: 7 }],
    __wipedAt: 0, __disabled: true,
  } as any,
  currentVersion: 100, body: {} as any, role: 'admin', hash, ...over,
})

describe('computePut', () => {
  test('obyekt bo\'lmagan body rad etiladi', async () => {
    const r = await computePut(base({ body: [1] }))
    expect(r.ok).toBe(false)
  })
  test('tozalashdan oldingi (stale) saqlash 409 + reload', async () => {
    const r: any = await computePut(base({ oldState: { workers: [], __wipedAt: 500 }, body: { __baseVersion: 400 } }))
    expect(r.ok).toBe(false)
    expect(r.status).toBe(409)
    expect(r.reload).toBe(true)
  })
  test("xodimlar kelmasa eskisi saqlanadi, '__' kalitlari clientdan olinmaydi", async () => {
    const r: any = await computePut(base({ body: { cash_rows: [], __disabled: false, __evil: 1 } }))
    expect(r.ok).toBe(true)
    expect(r.next.workers).toHaveLength(2)
    expect(r.next.__disabled).toBe(true)
    expect(r.next.__evil).toBeUndefined()
  })
  test('admin bo\'lmagan config/xodim/ochilishga tegolmaydi', async () => {
    const r: any = await computePut(base({
      role: 'kassir',
      body: { workers: [{ id: 2, name: 'Kassir', role: 'admin' }], app_settings: { a: 999 }, cash_opening: { amount: 1 }, cash_rows: [] },
    }))
    expect(r.next.workers[0].role).toBe('admin') // asl 'admin' (id 1) qoladi
    expect(r.next.workers).toHaveLength(2)
    expect(r.next.app_settings).toEqual({ a: 1 })
    expect(r.next.cash_opening).toBeUndefined()
  })
  test('admin: parol kelmasa eski hash, ochiq parol hash qilinadi', async () => {
    const r: any = await computePut(base({
      body: { workers: [{ id: 1, name: 'Admin', role: 'admin' }, { id: 2, name: 'Kassir', role: 'kassir', password: 'yangi123' }] },
    }))
    expect(r.next.workers[0].password).toBe('$2b$old')
    expect(r.next.workers[1].password).toBe('$2b$hashed(yangi123)')
  })
  test('tiket usedTonna clientdan olinmaydi', async () => {
    const r: any = await computePut(base({ body: { tickets: [{ id: 9, usedTonna: 0 }] } }))
    expect(r.next.tickets[0].usedTonna).toBe(7)
  })
  test('versiya farq qilsa birlashtiriladi', async () => {
    const r: any = await computePut(base({ body: { __baseVersion: 50, cash_rows: [{ id: 2, amount: 1 }] } }))
    expect(r.merged).toBe(true)
    expect(r.next.cash_rows.map((x: any) => x.id).sort()).toEqual([1, 2])
  })
  test('versiya bir xil bo\'lsa birlashtirilmaydi (o\'chirish ishlaydi)', async () => {
    const r: any = await computePut(base({ body: { __baseVersion: 100, cash_rows: [] } }))
    expect(r.merged).toBe(false)
    expect(r.next.cash_rows).toEqual([])
  })
})
