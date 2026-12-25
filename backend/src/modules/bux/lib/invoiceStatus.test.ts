import { docStatus, parseInvoiceList, matchListRow, ttyBlockReason, ttyStatusWarning, resolveStatuses, listAsOf, ListRow } from './invoiceStatus'

const CO = '300000001'

describe('Didox faktura holati', () => {
  it('ru / uz / lotin matnlari', () => {
    expect(docStatus('Отклонен')).toBe('rejected')
    expect(docStatus('Rad etilgan')).toBe('rejected')
    expect(docStatus('Аннулирован')).toBe('cancelled')
    expect(docStatus('Бекор қилинган')).toBe('cancelled')
    expect(docStatus('Отозван')).toBe('cancelled')
    expect(docStatus('Подписан')).toBe('signed')
    expect(docStatus('Не подписан')).toBe('pending')
    expect(docStatus('Ожидает подписи контрагента')).toBe('pending')
    expect(docStatus('Черновик')).toBe('draft')
    expect(docStatus('')).toBeNull()
    expect(docStatus('???')).toBeNull()
  })
})

describe('Didox fakturalar ro\'yxati', () => {
  const rows = [
    ['Didox — chiquvchi hujjatlar'],
    ['№', 'Тип документа', 'Номер документа', 'Дата документа', 'Номер договора', 'ИНН покупателя', 'Покупатель', 'Сумма', 'Статус'],
    [1, 'Счет-фактура', '3257', '10.12.2026', '7/26', '200000001', 'A', 100, 'Подписан'],
    [2, 'Счет-фактура', '3258', '10.12.2026', '7/26', '200000002', 'B', 100, 'Отклонен'],
    [3, 'Счет-фактура', '3259', '11.12.2026', '7/26', '200000003', 'C', 100, 'Аннулирован'],
    [4, 'Акт', '15', '11.12.2026', '', '200000003', 'C', 100, 'Подписан'],
    [5, 'Счет-фактура', '901', '11.12.2026', '', CO, 'Biz', 100, 'Подписан'],
  ]
  it('faqat chiquvchi fakturalar, holati bilan', () => {
    const r = parseInvoiceList(rows, CO)!
    expect(r.map(x => [x.number, x.date, x.buyerTin, x.status])).toEqual([
      ['3257', '2026-12-10', '200000001', 'signed'],
      ['3258', '2026-12-10', '200000002', 'rejected'],
      ['3259', '2026-12-11', '200000003', 'cancelled'],
    ])
  })
  it('xaridor STIR ustuni sarlavhada bo\'lmasa — ma\'lumotdan', () => {
    const r = parseInvoiceList([['Номер', 'Дата', 'Контрагент', 'Состояние'], ['3258', '2026-12-10', '200000002', 'Rad etilgan']], CO)!
    expect(r[0]).toMatchObject({ number: '3258', buyerTin: '200000002', status: 'rejected' })
  })
  it('TTY ro\'yxati yoki holatsiz jadval — faktura ro\'yxati emas', () => {
    expect(parseInvoiceList([['Номер ТТН', 'Дата', 'Статус'], ['1', '2026-12-10', 'Подписан']], CO)).toBeNull()
    expect(parseInvoiceList([['Номер', 'Дата'], ['1', '2026-12-10']], CO)).toBeNull()
  })
  it('saytdagi fakturaga moslash: raqam + xaridor + sana; noaniq bo\'lsa bog\'lanmaydi', () => {
    const invs = [
      { id: 'a', invoiceNumber: '3258', invoiceDate: '2026-12-10', buyerTin: '200000002' },
      { id: 'b', invoiceNumber: '3258', invoiceDate: '2025-12-10', buyerTin: '200000002' },
      { id: 'c', invoiceNumber: '77', invoiceDate: '2026-12-10', buyerTin: '1' },
      { id: 'd', invoiceNumber: '77', invoiceDate: '2026-12-11', buyerTin: '2' },
    ]
    expect(matchListRow({ number: '3258', date: '2026-12-10', buyerTin: '200000002', status: 'rejected', statusText: '' }, invs)?.id).toBe('a')
    expect(matchListRow({ number: '77', date: '', buyerTin: '', status: 'rejected', statusText: '' }, invs)).toBeNull()
  })
})

describe('TTY yozish qoidasi', () => {
  const now = Date.parse('2026-12-23T10:00:00Z')
  const at = new Date(now - 3600_000)
  it('rad / bekor / qoralama / tushunarsiz holat to\'xtatadi; tekshirilmagan yoki eskirgani — faqat ogohlantirish', () => {
    for (const st of ['rejected', 'cancelled', 'draft', 'unknown', 'xyz']) expect(ttyBlockReason({ didoxDocStatus: st })).toBeTruthy()
    for (const st of ['signed', 'pending', null]) expect(ttyBlockReason({ didoxDocStatus: st })).toBeNull()
    expect(ttyStatusWarning({ didoxDocStatus: 'signed', didoxDocStatusAt: at }, now)).toBeNull()
    expect(ttyStatusWarning({ didoxDocStatus: 'signed', didoxDocStatusAt: new Date(now - 25 * 3600_000) }, now)).toContain('eski')
    expect(ttyStatusWarning({ didoxDocStatus: null }, now)).toContain('tekshirilmagan')
  })
  it('Отменен / Недействителен / Возвращен — bekor', () => {
    for (const s of ['Отменен', 'Отменён', 'Недействителен', 'Возвращен', 'Qaytarilgan', 'Қайтарилган']) expect(docStatus(s)).toBe('cancelled')
  })
  it('tanilmagan holat tashlab yuborilmaydi', () => {
    const r = parseInvoiceList([['Номер', 'Дата', 'ИНН покупателя', 'Статус'], ['1', '2026-12-10', '200000002', 'Qandaydir']], CO)!
    expect(r[0].status).toBe('unknown')
  })
  const row = (o: Partial<ListRow>): ListRow => ({ number: '1', date: '2026-12-20', buyerTin: '2', status: 'signed', statusText: 'x', ...o })
  const inv = { id: 'a', invoiceNumber: '1', invoiceDate: '2026-12-20', buyerTin: '2' }
  it('ziddiyatli qatorlar — unknown; boshqa sanadagi bir xil raqam mos emas', () => {
    expect(resolveStatuses([row({}), row({ status: 'cancelled' })], [inv]).statuses[0].status).toBe('unknown')
    expect(resolveStatuses([row({ status: 'cancelled' })], [inv]).statuses[0].status).toBe('cancelled')
    expect(resolveStatuses([row({ date: '2025-12-20' })], [inv])).toEqual({ statuses: [], unmatched: 1 })
  })
  it('eski ro\'yxat holatni yangilamaydi', () => {
    expect(listAsOf([row({ date: '2026-12-22' })], now).getTime()).toBe(now)
    expect(now - listAsOf([row({ date: '2026-10-28' })], now).getTime()).toBeGreaterThan(24 * 3600_000)
  })
})
