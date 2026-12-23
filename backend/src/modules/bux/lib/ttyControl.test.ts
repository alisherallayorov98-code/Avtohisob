import { ttyState, ttyGroup, waitingDays, fixTarget, reverseDidoxAddress, lookedAtTargets, tripGroup, tripIssues, waybillMismatch } from './ttyControl'
import { reconcileDidox, mergeRecon, Cell } from './didoxReconcile'
import { didoxDistrictId } from './didoxRows'

describe('TTY nazorati', () => {
  it('holat va guruh', () => {
    expect(ttyState({})).toBe('waiting')
    expect(ttyState({ didoxLookedAt: new Date() })).toBe('missing')
    expect(ttyState({ didoxStatus: 'sent', didoxLookedAt: new Date() })).toBe('sent')
    expect(ttyState({ didoxStatus: 'rejected' })).toBe('rejected')
    expect(['missing', 'draft', 'rejected'].map(s => ttyGroup(s as any))).toEqual(['problem', 'problem', 'problem'])
    expect(ttyGroup('waiting')).toBe('waiting')
  })
  it("kutish kuni — qayta yuborilgan bo'lsa shu sanadan", () => {
    expect(waitingDays({ createdAt: '2026-12-10T10:00:00Z' }, '2026-12-17')).toBe(7)
    expect(waitingDays({ createdAt: '2026-12-10T10:00:00Z', retriedAt: '2026-12-16T20:00:00Z' }, '2026-12-17')).toBe(0) // 20:00 UTC = 17-dekabr UZT
  })
  it('xato → tuzatish joyi', () => {
    expect(fixTarget('30 156 UBA: mashina modeli kiritilmagan (Mashinalar bo\'limi)')).toBe('vehicle')
    expect(fixTarget('Faktura № 15: tushirish manzilida uy raqami kiritilmagan')).toBe('customer')
    expect(fixTarget("IKPU 0440: o'lchov birligi kodi yo'q — Sozlamalarda kiriting")).toBe('settings')
    expect(fixTarget('Faktura № 15: shartnoma raqami yoki sanasi yo\'q')).toBe('invoice')
  })
  it('saqlangan fayl qatoridan manzil tiklanadi', () => {
    const ao = didoxDistrictId('1718', '2')!
    expect(reverseDidoxAddress(18, ao, 'Ингичка, 2')).toMatchObject({ oblastCode: '1718', rayonCode: '2', street: 'Ингичка', house: '2' })
    expect(reverseDidoxAddress('', 1, 'x')).toBeNull()
    // sayt yozgan "ko'cha, uy" — oxirgi vergul bo'yicha, uy raqami har qanday shaklda
    expect(reverseDidoxAddress(18, ao, 'Namuna tumani Bog\'ishamol MFY, 13-a-uy')).toMatchObject({ street: "Namuna tumani Bog'ishamol MFY", house: '13-a-uy' })
    expect(reverseDidoxAddress(18, ao, 'A.Navoiy, 15 uy')).toMatchObject({ street: 'A.Navoiy', house: '15 uy' })
    expect(reverseDidoxAddress(18, ao, 'Kattaqo\'rg\'on tumani Namuna qishlog\'i, 2')).toMatchObject({ house: '2' })
  })
  it("tekshirilgan TTY'lar — davr ichidagilar; davr bo'lmasa topilgan fayllar", () => {
    const trips = [{ id: 'a', date: '2026-12-10', batchId: 'B1' }, { id: 'b', date: '2026-12-12', batchId: 'B1' }, { id: 'c', date: '2026-12-20', batchId: 'B2' }]
    expect(lookedAtTargets(trips, {}, { from: '2026-12-10', to: '2026-12-12' })).toEqual(['a', 'b'])
    expect(lookedAtTargets(trips, { a: 'sent', b: 'missing', c: 'missing' }, null)).toEqual(['a', 'b'])
  })
  it("davr faqat bizning TTY'larga mos qatorlardan — eski begona hujjat cho'zmaydi", () => {
    const trips = [{ id: 't1', ttnNumber: '15-1', date: '2026-12-10', buyerTin: '305123456' }, { id: 't2', ttnNumber: '16-1', date: '2026-12-12', buyerTin: '305123456' }]
    const rows: Cell[][] = [['TTY raqami', 'Sana', 'Jo\'natuvchi', 'Qabul qiluvchi'],
      ['15-1', '2026-12-10', '300000001', '305123456'], ['99-9', '2025-01-01', '300000001', '305123456']]
    const r = reconcileDidox(rows, trips, '300000001')
    expect(r.coverage).toEqual({ from: '2026-12-10', to: '2026-12-10' })
    expect(mergeRecon([r, { ...r, coverage: { from: '2026-12-11', to: '2026-12-12' } }]).coverage).toEqual({ from: '2026-12-10', to: '2026-12-12' })
  })
})

describe('Didox miqdori va kamchiliklar', () => {
  const d = (localId: string, ...a: number[]) => ({ localId, products: a.map(amount => ({ amount })) })
  it('miqdor, hujjat soni, qatorlar', () => {
    expect(waybillMismatch(30, 1, [d('a', 30)])).toBeNull()
    expect(waybillMismatch(30, 3, [d('a', 10, 10, 10)])).toBeNull()
    expect(waybillMismatch(30, 3, [d('a', 10)])).toContain('10, saytda 30')
    expect(waybillMismatch(30, 3, [d('a', 10), d('b', 10), d('c', 10)])).toContain('3 ta TTY')
    expect(waybillMismatch(30, 1, [d('a', 30), d('a', 30)])).toBeNull()
    expect(waybillMismatch(30, 2, [d('a', 30)])).toContain('tovar qatori')
  })
  it('yuborilgan bo\'lsa ham muammoli', () => {
    const ok = { didoxStatus: 'sent', fileLayout: 2 }
    expect(tripGroup(ok, { didoxDocStatus: 'signed', itemRows: 3 })).toBe('sent')
    expect(tripGroup(ok, { didoxDocStatus: 'cancelled' })).toBe('problem')
    expect(tripGroup({ ...ok, didoxMismatch: 'x' })).toBe('problem')
    expect(tripIssues({ didoxStatus: 'sent', fileLayout: 1 }, { itemRows: 3 })).toHaveLength(1)
    expect(tripIssues({ didoxStatus: 'sent', fileLayout: 1, didoxQtyAt: new Date() }, { itemRows: 3 })).toHaveLength(0)
  })
})
