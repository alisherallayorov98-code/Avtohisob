import { parseWaybill, facturaWaybillIds, matchInvoiceTty, nextTtyNumber, ttyNoKey, MInvoice, MWaybill } from './invoiceTtyMatch'
import { parseRoamingFactura } from './roamingFactura'
import { reassignCheck } from './reassign'
import { isAvailable } from './splitter'
import { buildDidoxRows, colIndex } from './didoxRows'

const CO = '300000001'
const MX = '02523002001236004'
const inv = (p: Partial<MInvoice> & { id: string }): MInvoice => ({
  invoiceNumber: p.id, invoiceDate: '2026-12-10', buyerTin: '200000001', quantity: 30, items: [{ mxik: MX, qty: 30 }], ...p,
})
const wb = (p: Partial<MWaybill> & { no: string }): MWaybill => ({
  date: '2026-12-11', sellerTin: CO, buyerTin: '200000001', contractNo: '', localId: '', plate: '30 111 AAA', products: [{ mxik: MX, amount: 30 }], ...p,
})

describe('Didox arxivi JSON (kichik harfli kalitlar)', () => {
  it('TTY JSON → waybill', () => {
    const w = parseWaybill({
      waybilldoc: { waybillno: '15-1', waybilldate: '2026-12-11' }, contractdoc: { contractno: '7/26' },
      consignor: { tinorpinfl: CO }, consignee: { tinorpinfl: '200000001' }, waybilllocalid: 'ABC',
      roadway: { truck: { regno: '30 111 AAA' }, productgroups: [{ productinfo: { products: [{ catalogcode: MX, amount: '12.5' }, { catalogcode: MX, amount: '0' }] } }] },
    })!
    expect(w).toMatchObject({ no: '15-1', date: '2026-12-11', sellerTin: CO, buyerTin: '200000001', contractNo: '7/26', localId: 'abc' })
    expect(w.products).toEqual([{ mxik: MX, amount: 12.5 }])
    expect(parseWaybill({ facturadoc: { facturano: '1' } })).toBeNull()
  })
  it('faktura JSON → faktura (kichik harf) + bog\'langan TTY id', () => {
    const doc = {
      facturaid: '0123456789abcdef01234567', facturadoc: { facturano: '15', facturadate: '2026-12-10' }, sellertin: CO, buyertin: '200000001',
      buyer: { name: 'Mijoz' }, contractdoc: { contractno: '7/26', contractdate: '2026-01-01' }, waybilllocalids: ['X1'],
      productlist: { products: [{ name: 'Sement M400', catalogcode: MX, count: '30', summa: '1000', packagename: 'тонна', packagecode: '1629438' }] },
    }
    const f = parseRoamingFactura(doc)!
    expect(f).toMatchObject({ invoiceNumber: '15', invoiceDate: '2026-12-10', buyerTin: '200000001', quantity: 30, contractNumber: '7/26' })
    expect(f.items[0]).toMatchObject({ productName: 'Sement M400', unitCode: '1629438' })
    expect(facturaWaybillIds(doc)).toEqual(['x1'])
  })
})

describe('faktura ↔ TTY moslash', () => {
  it('raqam bo\'yicha aniq: 15-1 + 15-2 → to\'liq; TTY yo\'q faktura → yozilmagan', () => {
    const r = matchInvoiceTty([inv({ id: '15' }), inv({ id: '16' })], [wb({ no: '15-1', products: [{ mxik: MX, amount: 20 }] }), wb({ no: '15-2', products: [{ mxik: MX, amount: 10 }] })], CO, { period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(r.perInvoice['15']).toEqual({ status: 'full', qty: 30, numbers: ['15-1', '15-2'], match: 'exact' })
    expect(r.perInvoice['16'].status).toBe('none')
  })
  it('qisman yozilgan', () => {
    const r = matchInvoiceTty([inv({ id: '15' })], [wb({ no: '15-1', products: [{ mxik: MX, amount: 12 }] })], CO)
    expect(r.perInvoice['15']).toMatchObject({ status: 'partial', qty: 12 })
  })
  it('xaridor boshqa bo\'lsa raqam mos kelsa ham bog\'lanmaydi', () => {
    const r = matchInvoiceTty([inv({ id: '15' })], [wb({ no: '15-1', buyerTin: '999999999' })], CO, { period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(r.perInvoice['15'].status).toBe('none')
    expect(r.orphans).toHaveLength(1)
  })
  it('fakturadagi havola (localId) bo\'yicha', () => {
    const r = matchInvoiceTty([inv({ id: '15', waybillLocalIds: ['l1'] })], [wb({ no: 'A-77', localId: 'l1' })], CO)
    expect(r.perInvoice['15']).toMatchObject({ status: 'full', match: 'exact' })
  })
  it('Didox\'da qo\'lda yaratilgan TTY — taxminiy: xaridor + sana + IKPU, shartnoma mosi ustun', () => {
    const invs = [inv({ id: '15', contractNumber: '1/26' }), inv({ id: '16', contractNumber: '2/26' })]
    const r = matchInvoiceTty(invs, [wb({ no: '1', contractNo: '2/26' })], CO, { period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(r.perInvoice['16']).toMatchObject({ status: 'full', match: 'probable' })
    expect(r.perInvoice['15'].status).toBe('none')
  })
  it('taxminiy: TTY faktura sanasidan oldin yoki maxDays dan keyin bo\'lsa bog\'lanmaydi', () => {
    const r = matchInvoiceTty([inv({ id: '15' })], [wb({ no: '1', date: '2026-12-09' }), wb({ no: '2', date: '2026-12-25' })], CO, { period: { from: '2026-12-01', to: '2026-12-31' } })
    expect(r.perInvoice['15'].status).toBe('none')
    expect(r.orphans).toHaveLength(2)
  })
  it('boshqa korxona TTY\'si hisobga olinmaydi; takror TTY bir marta', () => {
    const r = matchInvoiceTty([inv({ id: '15' })], [wb({ no: '15-1', products: [{ mxik: MX, amount: 15 }] }), wb({ no: '15-1', products: [{ mxik: MX, amount: 15 }] }), wb({ no: '15-2', sellerTin: '111111111' })], CO)
    expect(r.foreign).toBe(1)
    expect(r.perInvoice['15']).toMatchObject({ status: 'partial', qty: 15 })
  })
  it('davrdan tashqaridagi faktura baholanmaydi', () => {
    const r = matchInvoiceTty([inv({ id: '15' }), inv({ id: '9', invoiceDate: '2026-11-01' })], [wb({ no: '15-1' })], CO)
    expect(r.perInvoice['9']).toBeUndefined()
  })
})

describe("TTY raqami Didox'dagi band raqam bilan to'qnashmaydi", () => {
  it('nextTtyNumber band raqamni o\'tkazadi', () => {
    const used = new Set(['15-1', '15-3'].map(ttyNoKey)), c = { n: 0 }
    expect([nextTtyNumber('15', used, c), nextTtyNumber('15', used, c)]).toEqual(['15-2', '15-4'])
  })
  it('Excel ham band raqamni o\'tkazadi', () => {
    const a: any = {
      invoice: { id: 'i', invoiceNumber: '15', invoiceDate: '2026-12-10', buyerTin: '200000001', quantity: 30, items: [], usedTtyNumbers: ['15-1'] },
      vehicle: { plateNumber: '30 111 AAA', vehicleModel: 'Howo', ownerType: 'own' }, quantity: 30, packaging: 'any',
      address: { oblastCode: '1726', rayonCode: '13', street: 'Navoiy', house: '1' }, ttnDate: '2026-12-10',
    }
    const r = buildDidoxRows([a], { companyTin: CO, loadingOblast: '1726', loadingRayon: '13' })
    expect(r.ttnNumbers).toEqual(['15-2'])
    expect(r.rows[0][colIndex('C')]).toBe('15-2')
  })
})

describe('mashinani almashtirish', () => {
  const v = { id: 'v2', plateNumber: '30 222 BBB', maxCapacity: 25, maxDailyTrips: 2, cargoType: 'any' }
  const t = { id: 't', ttnNumber: '15-1', date: '2026-12-16', buyerTin: '2', quantity: 30, packaging: 'bag', vehicleId: 'v1', state: 'missing' }
  it('sig\'im va kunlik limit — ogohlantirish', () => {
    const c = reassignCheck(v, [t], { '2026-12-16': 2 })
    expect(c.blockers).toEqual([])
    expect(c.warnings).toHaveLength(2)
  })
  it('yuborilgan TTY, sochma yukga mos emas, Didox rad etgan mashina — bloklanadi', () => {
    expect(reassignCheck(v, [{ ...t, state: 'sent' }], {}).blockers).toHaveLength(1)
    expect(reassignCheck({ ...v, cargoType: 'bag' }, [{ ...t, packaging: 'bulk' }], {}).blockers).toHaveLength(1)
    expect(reassignCheck({ ...v, didoxBlocked: 'raqam xato' }, [t], {}).blockers).toHaveLength(1)
    expect(reassignCheck({ ...v, customerTin: '9' }, [t], {}).blockers).toHaveLength(1)
  })
  it('Didox rad etgan mashina avtomatik taqsimotga kirmaydi', () => {
    expect(isAvailable({ id: 'x', maxCapacity: 1, didoxBlocked: 'raqam xato' }, '2026-12-17')).toBe(false)
  })
})
