/**
 * Pul yaxlitligi tekshiruvi (0A) — sof mantiq testlari. SQL yo'q: agregat qatorlar qo'lda beriladi.
 * Har tekshiruv uchun kamida bitta IJOBIY (topilma bor) va bitta SALBIY (hammasi joyida) holat.
 */
import {
  ALL_CHECKS,
  CHECK_LABELS,
  CHECK_SEVERITY,
  checkAbsurdAmounts,
  checkChargePaid,
  checkChargeStatus,
  checkDebtTriangle,
  checkPaymentWithoutCharge,
  checkReceiptGroups,
  checkReceiptNumbers,
  checkTalonPaidWithoutPayment,
  checkTalonState,
  buildIntegrityDigest,
  missingNumbers,
  pickSample,
  summarize,
  type IntegrityFinding,
} from './integrity'

const ORG = 'org-1'

describe('A1 — charge_paid_mismatch (hisobdagi to\'langan ≠ to\'lovlar yig\'indisi)', () => {
  it('farq bo\'lsa topilma: kutilgan = to\'lovlar yig\'indisi, haqiqiy = hisobdagi qiymat', () => {
    const out = checkChargePaid(ORG, [
      { chargeId: 'c1', entityId: 'e1', month: '2026-10', paidAmount: 500_000, paymentsSum: 300_000, billingMode: 'monthly_fixed' },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({
      check: 'charge_paid_mismatch', severity: 'money', orgId: ORG, entityId: 'e1', month: '2026-10',
      ref: 'c1', expected: 300_000, actual: 500_000,
    })
  })

  it('detailda tashkilotning JORIY rejimi yoziladi (rejimdan qat\'i nazar tekshiriladi)', () => {
    const out = checkChargePaid(ORG, [
      { chargeId: 'c1', entityId: 'e1', month: '2026-10', paidAmount: 0, paymentsSum: 100_000, billingMode: 'talon' },
    ])
    expect(out).toHaveLength(1)
    expect(out[0].detail).toContain('talon')
  })

  it('teng bo\'lsa topilma yo\'q', () => {
    expect(checkChargePaid(ORG, [
      { chargeId: 'c1', entityId: 'e1', month: '2026-10', paidAmount: 300_000, paymentsSum: 300_000, billingMode: 'monthly_fixed' },
    ])).toEqual([])
  })
})

describe('A2 — payment_without_charge', () => {
  it('monthly_fixed tashkilotda to\'lov bor, hisob yo\'q — topilma', () => {
    const out = checkPaymentWithoutCharge(ORG, [
      { entityId: 'e1', month: '2026-11', paymentsSum: 200_000, hasCharge: false, billingMode: 'monthly_fixed' },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'payment_without_charge', severity: 'money', entityId: 'e1', month: '2026-11', actual: 200_000 })
  })

  it('hisob bor, yoki rejim monthly_fixed emas, yoki summa 0 — topilma yo\'q', () => {
    expect(checkPaymentWithoutCharge(ORG, [
      { entityId: 'e1', month: '2026-11', paymentsSum: 200_000, hasCharge: true, billingMode: 'monthly_fixed' },
      { entityId: 'e2', month: '2026-11', paymentsSum: 200_000, hasCharge: false, billingMode: 'talon' },
      { entityId: 'e3', month: '2026-11', paymentsSum: 200_000, hasCharge: false, billingMode: 'variable' },
      { entityId: 'e4', month: '2026-11', paymentsSum: 0, hasCharge: false, billingMode: 'monthly_fixed' },
    ])).toEqual([])
  })
})

describe('A3 — charge_status_mismatch', () => {
  it('holat summalarga mos kelmasa topilma (to\'langan > 0, lekin "open")', () => {
    const out = checkChargeStatus(ORG, [
      { chargeId: 'c1', entityId: 'e1', month: '2026-10', expectedAmount: 100_000, paidAmount: 40_000, status: 'open' },
    ])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'charge_status_mismatch', severity: 'data', ref: 'c1' })
    expect(out[0].detail).toContain('open')
    expect(out[0].detail).toContain('partial')
  })

  it('uchala to\'g\'ri holat (open/partial/paid) topilma bermaydi', () => {
    expect(checkChargeStatus(ORG, [
      { chargeId: 'a', entityId: 'e1', month: '2026-08', expectedAmount: 100_000, paidAmount: 0, status: 'open' },
      { chargeId: 'b', entityId: 'e1', month: '2026-09', expectedAmount: 100_000, paidAmount: 40_000, status: 'partial' },
      { chargeId: 'c', entityId: 'e1', month: '2026-10', expectedAmount: 100_000, paidAmount: 100_000, status: 'paid' },
      { chargeId: 'd', entityId: 'e1', month: '2026-11', expectedAmount: 100_000, paidAmount: 150_000, status: 'paid' },
    ])).toEqual([])
  })
})

describe('B1 — talon_state', () => {
  const t = (over: Partial<Parameters<typeof checkTalonState>[1][number]>) => ({
    talonId: 't1', entityId: 'e1', date: new Date('2026-10-05T00:00:00Z'), amount: 100_000, paid: false, paidAmount: 0, ...over,
  })

  it('paidAmount manfiy — topilma', () => {
    expect(checkTalonState(ORG, [t({ paidAmount: -1 })])).toHaveLength(1)
  })
  it('paidAmount > amount — topilma', () => {
    const out = checkTalonState(ORG, [t({ paidAmount: 100_001 })])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'talon_state', severity: 'money', month: '2026-10', ref: 't1', expected: 100_000, actual: 100_001 })
  })
  it('paid=false, lekin paidAmount ≥ amount — topilma', () => {
    expect(checkTalonState(ORG, [t({ paid: false, paidAmount: 100_000 })])).toHaveLength(1)
  })
  it('normal holatlar topilma bermaydi (to\'lanmagan, qisman, to\'liq, amount=0)', () => {
    expect(checkTalonState(ORG, [
      t({ paid: false, paidAmount: 0 }),
      t({ talonId: 't2', paid: false, paidAmount: 40_000 }),
      t({ talonId: 't3', paid: true, paidAmount: 100_000 }),
      t({ talonId: 't4', paid: true, paidAmount: 0 }), // eski yozuvlar: paidAmount ustuni yo'q edi
      t({ talonId: 't5', amount: 0, paid: false, paidAmount: 0 }),
    ])).toEqual([])
  })
})

describe('B2 — talon_paid_without_payment', () => {
  it('talonlarda to\'langan qism to\'lovlardan ko\'p — topilma (kutilgan = to\'lovlar, haqiqiy = talon)', () => {
    const out = checkTalonPaidWithoutPayment(ORG, [{ entityId: 'e1', month: '2026-10', talonPaid: 300_000, paymentsSum: 100_000 }])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'talon_paid_without_payment', severity: 'money', expected: 100_000, actual: 300_000 })
  })
  it('to\'lovlar teng yoki ko\'p (avans) bo\'lsa topilma yo\'q', () => {
    expect(checkTalonPaidWithoutPayment(ORG, [
      { entityId: 'e1', month: '2026-10', talonPaid: 100_000, paymentsSum: 100_000 },
      { entityId: 'e2', month: '2026-10', talonPaid: 100_000, paymentsSum: 250_000 },
      { entityId: 'e3', month: '2026-10', talonPaid: 0, paymentsSum: 0 },
    ])).toEqual([])
  })
})

describe('C — receipt_group', () => {
  const group = (over: Partial<Parameters<typeof checkReceiptGroups>[1][number]> = {}) => ({
    groupId: 'g1', entityId: 'e1', entities: 1, payments: 1, total: 100_000,
    liveCount: 1, liveSum: 100_000, voidedCount: 0, wrongRef: 0, firstPaidAt: new Date('2026-10-01T10:00:00Z'),
    receiptRef: 'r1', ...over,
  })
  const SINCE = new Date('2026-06-04T00:00:00Z')

  it('to\'g\'ri guruh (1 ta kvitansiya, summa teng) topilma bermaydi', () => {
    expect(checkReceiptGroups(ORG, [group()], [], SINCE)).toEqual([])
  })

  it('ESKI to\'lov (groupId = null): to\'lovning o\'zi guruh, bitta kvitansiya — topilma yo\'q', () => {
    // groupId null bo'lsa SQL guruh identifikatori sifatida to'lov id'sini qaytaradi
    expect(checkReceiptGroups(ORG, [group({ groupId: 'payment-id-77', payments: 1, total: 55_000, liveSum: 55_000 })], [], SINCE)).toEqual([])
  })

  it('ko\'p oylik guruh: bitta kvitansiya BUTUN summaga — topilma yo\'q', () => {
    expect(checkReceiptGroups(ORG, [group({ payments: 3, total: 300_000, liveSum: 300_000 })], [], SINCE)).toEqual([])
  })

  it('kvitansiya yo\'q (kvitansiya davridan keyingi to\'lov) — topilma', () => {
    const out = checkReceiptGroups(ORG, [group({ liveCount: 0, liveSum: 0, receiptRef: null })], [], SINCE)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'receipt_group', severity: 'data', entityId: 'e1', expected: 100_000, actual: 0 })
  })

  it('kvitansiya joriy etilishidan OLDINGI to\'lov (backfill bo\'lmagan) — topilma yo\'q', () => {
    const legacy = group({ liveCount: 0, liveSum: 0, receiptRef: null, firstPaidAt: new Date('2026-05-20T10:00:00Z') })
    expect(checkReceiptGroups(ORG, [legacy], [], SINCE)).toEqual([])
  })

  it('korxonada hech kvitansiya yo\'q (receiptsSince = null) — kvitansiyasiz to\'lov topilma emas', () => {
    expect(checkReceiptGroups(ORG, [group({ liveCount: 0, liveSum: 0, receiptRef: null })], [], null)).toEqual([])
  })

  it('bir guruhga 2 ta kvitansiya — topilma', () => {
    const out = checkReceiptGroups(ORG, [group({ liveCount: 2, liveSum: 200_000 })], [], SINCE)
    expect(out).toHaveLength(1)
    expect(out[0].detail).toMatch(/2 ta/)
  })

  it('kvitansiya summasi guruh yig\'indisiga teng emas — topilma', () => {
    const out = checkReceiptGroups(ORG, [group({ payments: 2, total: 300_000, liveSum: 100_000 })], [], SINCE)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ expected: 300_000, actual: 100_000 })
  })

  it('kvitansiya boshqa tashkilot/korxonaga tegishli — topilma', () => {
    expect(checkReceiptGroups(ORG, [group({ wrongRef: 1 })], [], SINCE)).toHaveLength(1)
  })

  it('to\'lov guruhi bir nechta tashkilotga tegishli — topilma', () => {
    expect(checkReceiptGroups(ORG, [group({ entities: 2 })], [], SINCE)).toHaveLength(1)
  })

  it('BEKOR QILINGAN kvitansiyalar hisobga olinmaydi: bitta faol + bitta bekor qilingan — topilma yo\'q', () => {
    // liveCount faqat bekor qilinmaganlarni sanaydi (SQL: FILTER voidedAt IS NULL); voidedCount faqat ma'lumot uchun
    expect(checkReceiptGroups(ORG, [group({ liveCount: 1, voidedCount: 2 })], [], SINCE)).toEqual([])
  })

  it('bekor qilinmagan, lekin to\'lovga bog\'lanmagan (paymentId = null) kvitansiya — topilma', () => {
    const out = checkReceiptGroups(ORG, [], [{ receiptId: 'r9', entityId: 'e5', receiptNumber: 'EKO-2026-00009', amount: 70_000 }], SINCE)
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'receipt_group', entityId: 'e5', ref: 'r9', actual: 70_000 })
    expect(out[0].detail).toContain('EKO-2026-00009')
  })
})

describe('D — debt_triangle', () => {
  const row = (over: Partial<Parameters<typeof checkDebtTriangle>[1][number]> = {}) => ({
    entityId: 'e1', billingMode: 'monthly_fixed',
    sql: { debt: 100_000, advance: 0 }, pure: { debt: 100_000, advance: 0 }, akt: { debt: 100_000, advance: 0 },
    paymentsTotal: 0, talonPaidTotal: 0, ...over,
  })

  it('uchala manba teng — topilma yo\'q', () => {
    expect(checkDebtTriangle(ORG, [row()])).toEqual([])
    expect(checkDebtTriangle(ORG, [row({ sql: { debt: 0, advance: 5 }, pure: { debt: 0, advance: 5 }, akt: { debt: 0, advance: 5 } })])).toEqual([])
  })

  it('SQL va pure farq qilsa — topilma', () => {
    const out = checkDebtTriangle(ORG, [row({ sql: { debt: 90_000, advance: 0 } })])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'debt_triangle', severity: 'money', entityId: 'e1' })
  })

  it('akt sverka saldosi boshqacha bo\'lsa — topilma (kutilgan = akt saldo, haqiqiy = SQL saldo)', () => {
    const out = checkDebtTriangle(ORG, [row({ akt: { debt: 0, advance: 20_000 } })])
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ expected: -20_000, actual: 100_000 })
  })

  it('avans farqi ham farq: debt teng, advance har xil', () => {
    expect(checkDebtTriangle(ORG, [row({ sql: { debt: 0, advance: 10 }, pure: { debt: 0, advance: 10 }, akt: { debt: 0, advance: 0 } })])).toHaveLength(1)
  })

  it('talon rejimida to\'lovlar talonga tatbiq etilganidan ko\'p bo\'lsa detailda `talon_advance?` belgisi bor', () => {
    const out = checkDebtTriangle(ORG, [row({
      billingMode: 'talon',
      sql: { debt: 0, advance: 0 }, pure: { debt: 0, advance: 0 }, akt: { debt: 0, advance: 50_000 },
      paymentsTotal: 250_000, talonPaidTotal: 200_000,
    })])
    expect(out).toHaveLength(1)
    expect(out[0].detail).toContain('talon_advance?')
  })

  it('talon_advance? belgisi faqat talon rejimida va to\'lov ortiqcha bo\'lsagina qo\'yiladi', () => {
    const base = { sql: { debt: 10, advance: 0 }, pure: { debt: 10, advance: 0 }, akt: { debt: 20, advance: 0 } }
    const noExcess = checkDebtTriangle(ORG, [row({ ...base, billingMode: 'talon', paymentsTotal: 100, talonPaidTotal: 100 })])
    const monthly = checkDebtTriangle(ORG, [row({ ...base, billingMode: 'monthly_fixed', paymentsTotal: 500, talonPaidTotal: 0 })])
    expect(noExcess[0].detail).not.toContain('talon_advance?')
    expect(monthly[0].detail).not.toContain('talon_advance?')
  })

  it('detailda ism va telefon yo\'q: faqat raqamlar va rejim', () => {
    const out = checkDebtTriangle(ORG, [row({ sql: { debt: 1, advance: 0 } })])
    expect(out[0].detail).not.toMatch(/\+?998\d{9}/)
  })
})

describe('pickSample — D uchun deterministik tanlov', () => {
  const ids = Array.from({ length: 1000 }, (_, i) => `entity-${i}`)

  it('bir xil urug\' va ro\'yxat — har safar bir xil natija', () => {
    expect(pickSample(ids, '2026-12-22', 200)).toEqual(pickSample(ids, '2026-12-22', 200))
  })

  it('kirish tartibiga bog\'liq emas (aralashtirilgan ro\'yxat — bir xil to\'plam, bir xil tartib)', () => {
    const shuffled = [...ids].reverse().sort((a, b) => (a.length === b.length ? (a < b ? 1 : -1) : b.length - a.length))
    expect(pickSample(shuffled, '2026-12-22', 200)).toEqual(pickSample(ids, '2026-12-22', 200))
  })

  it('urug\' (sana) o\'zgarsa tanlov ham o\'zgaradi', () => {
    const a = pickSample(ids, '2026-12-22', 200)
    const b = pickSample(ids, '2026-12-23', 200)
    expect(a).not.toEqual(b)
  })

  it('limitdan oshmaydi, takrorlarni olib tashlaydi, kichik ro\'yxatni to\'liq qaytaradi', () => {
    expect(pickSample(ids, 's', 200)).toHaveLength(200)
    expect(new Set(pickSample(ids, 's', 200)).size).toBe(200)
    expect(pickSample(['a', 'a', 'b'], 's', 200).sort()).toEqual(['a', 'b'])
    expect(pickSample([], 's', 200)).toEqual([])
  })

  it('tanlangan 200 ta barcha ro\'yxatdan (≈ hammasi emas)', () => {
    const picked = pickSample(ids, '2026-12-22', 200)
    expect(picked.every(id => ids.includes(id))).toBe(true)
  })
})

describe('E — receipt_number_gap', () => {
  it('missingNumbers: teshiklar ro\'yxati ≤ 20 ta, umumiy son aniq', () => {
    const r = missingNumbers([], 100, 20)
    expect(r.missing).toHaveLength(20)
    expect(r.missing[0]).toBe(1)
    expect(r.missing[19]).toBe(20)
    expect(r.total).toBe(100)
  })

  it('missingNumbers: takror va diapazondan tashqari raqamlar hisobga olinmaydi', () => {
    const r = missingNumbers([1, 1, 2, 4, 4, 5, 0, -3, 99], 5, 20)
    expect(r).toEqual({ missing: [3], total: 1 })
  })

  it('missingNumbers: teshik yo\'q bo\'lsa bo\'sh', () => {
    expect(missingNumbers([1, 2, 3], 3, 20)).toEqual({ missing: [], total: 0 })
  })

  it('teshik bor yil — bitta topilma, yo\'q raqamlar EKO-YYYY-NNNNN ko\'rinishida; sababi taxmin qilinmaydi', () => {
    const out = checkReceiptNumbers(ORG, {
      unparsable: [],
      years: [{ year: 2026, count: 4, max: 5, present: [1, 2, 4, 5] }],
    })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'receipt_number_gap', severity: 'data', expected: 5, actual: 4 })
    expect(out[0].detail).toContain('EKO-2026-00003')
    expect(out[0].detail).not.toMatch(/CASCADE|o'chirilgan|sababi: /i)
  })

  it('YIL CHEGARASI: 2025 to\'liq (1..100), 2026 yangidan 1 dan boshlanadi — teshik yo\'q', () => {
    const out = checkReceiptNumbers(ORG, {
      unparsable: [],
      years: [
        { year: 2025, count: 100, max: 100, present: null },
        { year: 2026, count: 3, max: 3, present: null },
      ],
    })
    expect(out).toEqual([])
  })

  it('YIL CHEGARASI: faqat teshigi bor yil haqida topilma beriladi', () => {
    const out = checkReceiptNumbers(ORG, {
      unparsable: [],
      years: [
        { year: 2025, count: 100, max: 100, present: null },
        { year: 2026, count: 2, max: 3, present: [1, 3] },
      ],
    })
    expect(out).toHaveLength(1)
    expect(out[0].detail).toContain('2026')
    expect(out[0].detail).toContain('EKO-2026-00002')
  })

  it('teshiklar ro\'yxati detailda ≤ 20 ta, umumiy soni yoziladi', () => {
    const out = checkReceiptNumbers(ORG, { unparsable: [], years: [{ year: 2026, count: 1, max: 101, present: [101] }] })
    expect(out).toHaveLength(1)
    const listed = out[0].detail.match(/EKO-2026-\d{5}/g) ?? []
    expect(listed.length).toBeLessThanOrEqual(20)
    expect(out[0].detail).toContain('100') // jami yo'q raqamlar soni
  })

  it('o\'qilmaydigan raqam — alohida topilma (ref = kvitansiya id)', () => {
    const out = checkReceiptNumbers(ORG, { unparsable: [{ receiptId: 'r5', number: 'KVT-77' }], years: [] })
    expect(out).toHaveLength(1)
    expect(out[0]).toMatchObject({ check: 'receipt_number_gap', ref: 'r5' })
    expect(out[0].detail).toContain('KVT-77')
  })

  it('hamma raqam o\'qiladi va teshik yo\'q — topilma yo\'q', () => {
    expect(checkReceiptNumbers(ORG, { unparsable: [], years: [{ year: 2026, count: 7, max: 7, present: null }] })).toEqual([])
  })
})

describe('F — absurd_amount', () => {
  const MAX = 500_000_000
  const empty = { payments: [], charges: [], talons: [] }

  it('to\'lov summasi 0 yoki manfiy yoki MAX dan katta — topilma', () => {
    const out = checkAbsurdAmounts(ORG, {
      ...empty,
      payments: [
        { id: 'p1', entityId: 'e1', month: '2026-10', amount: 0 },
        { id: 'p2', entityId: 'e1', month: '2026-10', amount: -5 },
        { id: 'p3', entityId: 'e1', month: '2026-10', amount: MAX + 1 },
      ],
    }, MAX)
    expect(out).toHaveLength(3)
    expect(out.every(f => f.check === 'absurd_amount' && f.severity === 'money')).toBe(true)
  })

  it('hisobning kutilgan summasi manfiy, talon summasi manfiy — topilma', () => {
    const out = checkAbsurdAmounts(ORG, {
      payments: [],
      charges: [{ id: 'c1', entityId: 'e1', month: '2026-10', expectedAmount: -1 }],
      talons: [{ id: 't1', entityId: 'e1', date: '2026-10-05', amount: -100 }],
    }, MAX)
    expect(out).toHaveLength(2)
    expect(out.map(f => f.ref).sort()).toEqual(['c1', 't1'])
  })

  it('oddiy qiymatlar (MAX ning o\'zi, 1 so\'m, 0 talon) topilma emas', () => {
    expect(checkAbsurdAmounts(ORG, {
      payments: [
        { id: 'p1', entityId: 'e1', month: '2026-10', amount: 1 },
        { id: 'p2', entityId: 'e1', month: '2026-10', amount: MAX },
      ],
      charges: [{ id: 'c1', entityId: 'e1', month: '2026-10', expectedAmount: 0 }],
      talons: [{ id: 't1', entityId: 'e1', date: '2026-10-05', amount: 0 }],
    }, MAX)).toEqual([])
  })
})

describe('severity va yorliqlar', () => {
  it('pulga ta\'sir qiluvchi: A1, A2, B1, B2, D, F; ma\'lumot: A3, C, E', () => {
    expect(CHECK_SEVERITY).toEqual({
      charge_paid_mismatch: 'money',
      payment_without_charge: 'money',
      charge_status_mismatch: 'data',
      talon_state: 'money',
      talon_paid_without_payment: 'money',
      receipt_group: 'data',
      debt_triangle: 'money',
      receipt_number_gap: 'data',
      absurd_amount: 'money',
    })
  })

  it('9 ta tekshiruv, har birining o\'zbekcha nomi bor; pul tekshiruvlari ro\'yxatda birinchi', () => {
    expect(ALL_CHECKS).toHaveLength(9)
    for (const c of ALL_CHECKS) expect(CHECK_LABELS[c].length).toBeGreaterThan(5)
    const firstData = ALL_CHECKS.findIndex(c => CHECK_SEVERITY[c] === 'data')
    const lastMoney = ALL_CHECKS.map(c => CHECK_SEVERITY[c]).lastIndexOf('money')
    expect(lastMoney).toBeLessThan(firstData)
  })
})

describe('buildIntegrityDigest — egaga xabar', () => {
  const zero = {} as Partial<Record<IntegrityFinding['check'], number>>

  it('farq ham, xato ham yo\'q — xabar yo\'q (null)', () => {
    expect(buildIntegrityDigest([{ status: 'ok', counts: zero }, { status: 'ok', counts: zero }])).toBeNull()
    expect(buildIntegrityDigest([])).toBeNull()
  })

  it('farq bor — korxonalar soni va farqlar turlar bo\'yicha yig\'ib ko\'rsatiladi', () => {
    const text = buildIntegrityDigest([
      { status: 'findings', counts: { charge_paid_mismatch: 3, receipt_group: 2 } },
      { status: 'findings', counts: { charge_paid_mismatch: 4 } },
      { status: 'ok', counts: zero },
    ])!
    expect(text).toContain('Korxonalar: 3 ta')
    expect(text).toContain('farq topilgan: 2 ta')
    expect(text).toContain(`${CHECK_LABELS.charge_paid_mismatch}: 7`)
    expect(text).toContain(`${CHECK_LABELS.receipt_group}: 2`)
    expect(text).not.toContain(CHECK_LABELS.talon_state) // nol bo'lgan tur ko'rsatilmaydi
  })

  it('faqat xato bo\'lsa ham xabar yuboriladi (tekshiruv ishlamagan — egaga ma\'lum bo\'lsin)', () => {
    const text = buildIntegrityDigest([{ status: 'error', counts: zero }])!
    expect(text).toContain('xato bilan tugagan: 1 ta')
  })

  it('xabarda ism, telefon yoki STIR yo\'q (faqat sonlar va tur nomlari)', () => {
    const text = buildIntegrityDigest([{ status: 'findings', counts: { debt_triangle: 1 } }])!
    expect(text).not.toMatch(/\d{9,}/)
  })
})

describe('summarize', () => {
  const f = (check: IntegrityFinding['check'], entityId: string, n = 1): IntegrityFinding[] =>
    Array.from({ length: n }, (_, i) => ({
      check, severity: CHECK_SEVERITY[check], orgId: ORG, entityId: `${entityId}-${i}`, month: '2026-10', detail: 'x',
    }))

  it('counts barcha 9 tekshiruvni o\'z ichiga oladi (nol ham), total yig\'indi', () => {
    const s = summarize([...f('charge_paid_mismatch', 'a', 2), ...f('receipt_group', 'b', 1)])
    expect(Object.keys(s.counts).sort()).toEqual([...ALL_CHECKS].sort())
    expect(s.counts.charge_paid_mismatch).toBe(2)
    expect(s.counts.receipt_group).toBe(1)
    expect(s.counts.talon_state).toBe(0)
    expect(s.total).toBe(3)
  })

  it('sample ≤ 200 ta va PUL tekshiruvlari ma\'lumotlilardan oldin keladi', () => {
    const s = summarize([...f('receipt_group', 'r', 150), ...f('charge_paid_mismatch', 'm', 150)])
    expect(s.sample).toHaveLength(200)
    expect(s.sample[0].check).toBe('charge_paid_mismatch')
    expect(s.sample.slice(0, 150).every(x => x.severity === 'money')).toBe(true)
    expect(s.sample[150].check).toBe('receipt_group')
  })

  it('tartib deterministik: kirish tartibi o\'zgarsa ham sample bir xil', () => {
    const list = [...f('charge_paid_mismatch', 'm', 5), ...f('absurd_amount', 'z', 5)]
    expect(summarize([...list].reverse()).sample).toEqual(summarize(list).sample)
  })

  it('SQL\'dan kelgan aniq jami (cheklangan qatorlar o\'rniga) counts\'ni oshiradi', () => {
    const s = summarize(f('charge_paid_mismatch', 'a', 3), { charge_paid_mismatch: 4500 })
    expect(s.counts.charge_paid_mismatch).toBe(4500)
    expect(s.total).toBe(4500)
  })

  it('aniq jami topilmalar sonidan KAM bo\'lsa e\'tiborga olinmaydi', () => {
    const s = summarize(f('charge_paid_mismatch', 'a', 3), { charge_paid_mismatch: 1 })
    expect(s.counts.charge_paid_mismatch).toBe(3)
  })

  it('topilma yo\'q — hammasi nol, sample bo\'sh', () => {
    const s = summarize([])
    expect(s.total).toBe(0)
    expect(s.sample).toEqual([])
    expect(Object.values(s.counts).every(v => v === 0)).toBe(true)
  })
})
