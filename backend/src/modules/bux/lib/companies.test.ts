import { attachedCarrier, sharedChanges, isForeignSeller } from './companies'
import { parseInvoiceText } from './invoiceText'

const A = { name: 'A MCHJ', tin: '111111111' }, B = '222222222'
const own = { ownerType: 'own', carrierName: null, carrierTin: null, customerTin: null }

describe('attachedCarrier', () => {
  it("o'z mashinasi: tashuvchi — egasi yoki (tanlansa) foydalanayotgan korxona", () => {
    expect(attachedCarrier(own, A, B, 'owner')).toEqual({ ownerType: 'third_party', carrierName: 'A MCHJ', carrierTin: '111111111', customerTin: null })
    expect(attachedCarrier(own, A, B, 'self')).toEqual(own)
  })
  it("egasining STIR'i yo'q — xato matni", () => {
    expect(typeof attachedCarrier(own, { name: 'A' }, B, 'owner')).toBe('string')
  })
  it('yollangan mashina egasi saqlanadi, egasining oziga qaytsa — oz mashinasi', () => {
    const hired = { ownerType: 'third_party', carrierName: 'X', carrierTin: '333333333', customerTin: null }
    expect(attachedCarrier(hired, A, B, 'self')).toEqual(hired)
    expect(attachedCarrier({ ...hired, carrierTin: B }, A, B, 'owner')).toEqual(own)
  })
  it('mijoz mashinasi mijozniki bolib qoladi', () => {
    const c = { ...own, customerTin: '444444444' }
    expect(attachedCarrier(c, A, B, 'owner')).toEqual(c)
    expect(attachedCarrier({ ...own, customerTin: B }, A, B, 'owner')).toEqual(own)
  })
})

describe('sharedChanges', () => {
  const v = { plateNumber: '01A', driverPinfl: '1', driverName: 'Ali', maxCapacity: 30, maxDailyTrips: 2, ownerType: 'own', isActive: true }
  it('faqat ozgargan umumiy maydonlar; reys limiti va egalik otmaydi', () => {
    expect(sharedChanges(v, { ...v, maxCapacity: '30', maxDailyTrips: 5, ownerType: 'third_party', isActive: false })).toEqual({})
    expect(sharedChanges(v, { ...v, driverName: 'Vali' })).toEqual({ driverName: 'Vali' })
  })
  it('Didox tekshiradigan maydon ozgarsa rad belgisi ham olinadi', () => {
    expect(sharedChanges(v, { ...v, driverPinfl: '2' })).toEqual({ driverPinfl: '2', didoxBlocked: null, didoxBlockedAt: null })
  })
})

describe('boshqa korxona fakturasi', () => {
  it('isForeignSeller — faqat ikkala STIR malum bolsa', () => {
    expect(isForeignSeller('111111111', B)).toBe(true)
    expect(isForeignSeller(B, B)).toBe(false)
    expect(isForeignSeller('', B)).toBe(false)
    expect(isForeignSeller('111111111', null)).toBe(false)
  })
  it("PDF'dan sotuvchi STIR'i; hisob raqami STIR deb olinmaydi", () => {
    const t = ['Етказиб берувчи: "S" MCHJ', 'Етказиб берувчининг СТИР рақами', '(СТИР):', '305939535', 'Сотиб олувчининг СТИР рақами', '(СТИР):', '200716219'].join('\n')
    expect(parseInvoiceText(t)).toMatchObject({ sellerTin: '305939535', buyerTin: '200716219' })
    expect(parseInvoiceText('Етказиб берувчининг СТИР рақами\nХ/Р: 20208000900123456001').sellerTin).toBe('')
  })
})
