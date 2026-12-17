import { docStatus, parseInvoiceList, matchListRow } from './invoiceStatus'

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
