import { needsTons, invoiceNeedsTons, applyTons, nativeOf, isUnweighable, unitLabel } from './itemWeight'
import { ttyBlockReason, TONS_NEEDED } from './invoiceStatus'
import { buildDidoxRows, colIndex } from './didoxRows'
import { checkDidoxRows } from './didoxFileCheck'
import { parseRoamingFactura } from './roamingFactura'

const wood = (quantity: number, o: any = {}) => ({ productName: 'Taxta', productMxik: '04407001001000000', unitName: 'кубический метр', unitCode: '1', quantity, price: 1000000, ...o })
const cement = (quantity: number) => ({ productName: 'Sement', productMxik: '02523002001236004', unitName: 'тонна', quantity, price: 500000 })

describe('tonnada o\'lchanmaydigan tovar', () => {
  it('birliklar: sement hech qachon bloklanmaydi, noma\'lum birlik ham', () => {
    for (const u of ['тонна', 'tonna', 'т', 'kg', 'кг', '', undefined, 'тoннa', 'g\'alati']) expect(isUnweighable({ unitName: u })).toBe(false)
    for (const u of ['кубический метр', 'Куб. метр', 'kub metr', 'м³', 'м3', 'm3', 'м 3', 'дона', 'шт.', 'литр']) expect(isUnweighable({ unitName: u })).toBe(true)
    expect(unitLabel(wood(1))).toBe('m³')
  })
  it("og'irlik hajm nisbatida bo'linadi, tonnali tovar o'zgarmaydi, qayta kiritish asl m³ ni buzmaydi", () => {
    const items = [wood(10), cement(5), wood(30)]
    expect(invoiceNeedsTons({ items })).toBe(true)
    const a = applyTons(items, 20)
    expect(a.map(i => i.quantity)).toEqual([5, 5, 15])
    expect(a.map((i: any) => i.unitQty)).toEqual([10, undefined, 30])
    expect(a.some(needsTons)).toBe(false)
    const b = applyTons(a, 24)
    expect(b.map((i: any) => [i.quantity, i.unitQty])).toEqual([[6, 10], [5, undefined], [18, 30]])
    expect(nativeOf(b[0], 3)).toBe(5)
    expect(nativeOf(b[1], 3)).toBe(3)
  })
  it("tonna kiritilmaguncha TTY yozilmaydi", () => {
    const st = { didoxDocStatus: 'signed', didoxDocStatusAt: new Date() }
    expect(ttyBlockReason({ ...st, items: [wood(10)] })).toBe(TONS_NEEDED)
    expect(ttyBlockReason({ ...st, items: applyTons([wood(10)], 6) })).toBeNull()
    expect(ttyBlockReason({ ...st, items: [cement(10)] })).toBeNull()
  })
  it('Didox qatori: miqdor m³, vazn tonna, summa m³ bo\'yicha; ikki reys yig\'indisi asl miqdorga teng', () => {
    const items = applyTons([wood(40)], 24)
    const alloc = (quantity: number): any => ({
      invoice: { id: 'i', invoiceNumber: '1', invoiceDate: '2026-12-21', contractNumber: '7', contractDate: '2026-02-21', buyerTin: '305123456', quantity: 24, items },
      vehicle: { plateNumber: '30253LBA', vehicleModel: 'HOWO', ownerType: 'own', driverPinfl: '31708931590013' },
      quantity, packaging: 'any', address: { oblastCode: '1726', rayonCode: '13', street: 'Navoiy', house: '5' }, ttnDate: '2026-12-21', itemQty: [{ i: 0, qty: quantity }],
    })
    const { rows } = buildDidoxRows([alloc(15), alloc(9)], { companyTin: '300000001', loadingOblast: '1718', loadingRayon: '2', loadingAddress: 'Ingichka, 2' })
    const c = (r: number, k: string) => Number(rows[r][colIndex(k)])
    expect([c(0, 'BC'), c(1, 'BC')]).toEqual([25, 15])
    expect([c(0, 'BF'), c(0, 'BG'), c(1, 'BG')]).toEqual([15, 15, 9])
    expect(c(0, 'BE')).toBe(25000000)
    expect(checkDidoxRows(rows)).toEqual([])
  })
  it('JSON: miqdor son yoki matn bo\'lsa ham o\'qiladi', () => {
    const doc = (count: any, summa: any) => ({ facturadoc: { facturano: '1', facturadate: '2026-12-21' }, buyertin: '301234567', productlist: { products: [{ name: 'x', count, summa, packagename: 'тонна' }] } })
    for (const v of [81.07, '81.07', '81,07']) expect(parseRoamingFactura(doc(v, '10'))!.items[0].quantity).toBe(81.07)
  })
})
