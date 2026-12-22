// PUT qoidalari: xavfsizlik va to'qnashuv (DB'siz).
import { computePut, stripPasswords } from './statePut'
import { diffState, hidePasswords } from './audit'
import { isWeakPassword } from './password'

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
  test("oson parol qabul qilinmaydi: eskisi qoladi, yangi xodim parolsiz qoladi", async () => {
    const r: any = await computePut(base({
      body: { workers: [{ id: 1, name: 'Admin', password: '1234', hasPassword: true }, { id: 3, name: 'Yangi', password: '1234' }, { id: 4, name: 'Nodir' }] },
    }))
    expect(r.next.workers[0].password).toBe('$2b$old')
    expect(r.next.workers[0].hasPassword).toBeUndefined()
    expect(r.next.workers[1].password).toBeUndefined()
    expect(r.next.workers[2].password).toBeUndefined()
    expect(stripPasswords(r.next).workers).toEqual([
      { id: 1, name: 'Admin', hasPassword: true }, { id: 3, name: 'Yangi', hasPassword: false }, { id: 4, name: 'Nodir', hasPassword: false },
    ])
  })
  test('parol qoidasi', () => {
    for (const p of ['', '1234', '12345', '111111', '123456', 'Qwerty', 'Sardor', null]) expect(isWeakPassword(p, 'sardor')).toBe(true)
    for (const p of ['sement77', '482913']) expect(isWeakPassword(p, 'sardor')).toBe(false)
  })
  test("parol hash'i jurnalga tushmaydi", () => {
    const [e] = diffState({ workers: [{ id: 1, name: 'A', password: '$2b$x' }] }, { workers: [{ id: 1, name: 'A', password: '$2b$y' }] })
    expect(e.changes).toEqual([{ field: 'password', from: '', to: '' }])
    expect(hidePasswords({ changes: [{ field: 'password', from: '$2b$x', to: '$2b$y' }, { field: 'role', from: 'a', to: 'b' }] }).changes)
      .toEqual([{ field: 'password', from: '', to: '' }, { field: 'role', from: 'a', to: 'b' }])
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

describe('ombor sanash va yangi bo\'limlar', () => {
  const old = () => ({ workers: [], cash_rows: [], count_rows: [{ id: 1, actual: 5, book: 7, fixTons: null }, { id: 2, actual: 9, book: 7, fixTons: 2 }] })
  test("eski versiyadagi client bo'limni yubormasa, yozuvlar yo'qolmaydi", async () => {
    const r: any = await computePut(base({ oldState: old(), body: { workers: [], cash_rows: [{ id: 3 }] } }))
    expect(r.next.count_rows).toHaveLength(2)
    expect(r.next.cash_rows).toHaveLength(1)
  })
  test("omborchi: yangisini qo'shadi, eskisini o'zgartirolmaydi, o'chirolmaydi, to'g'rilay olmaydi", async () => {
    const r: any = await computePut(base({
      role: 'omborchi', oldState: old(),
      body: { __deleted: [{ key: 'count_rows', id: 2 }], count_rows: [{ id: 1, actual: 7, book: 7, fixTons: -2 }, { id: 5, actual: 3, book: 4, fixTons: -1 }] },
    }))
    expect(r.next.count_rows.map((x: any) => [x.id, x.actual, x.fixTons])).toEqual([[1, 5, null], [2, 9, 2], [5, 3, null]])
    expect(r.next.__deleted).toBeUndefined()
  })
  test("admin to'g'rilaydi va jurnalga tushadi", async () => {
    const o = old(), r: any = await computePut(base({ oldState: o, body: { workers: [], count_rows: [{ id: 1, actual: 5, book: 7, fixTons: -2 }] } }))
    expect(r.next.count_rows).toHaveLength(1)
    const log = diffState(o, r.next, { name: 'Admin', role: 'admin' }).filter(e => e.coll === 'count_rows')
    expect(log.map(e => e.action).sort()).toEqual(['delete', 'update'])
    expect(log.find(e => e.action === 'update')!.changes[0].field).toBe('fixTons')
  })
})
