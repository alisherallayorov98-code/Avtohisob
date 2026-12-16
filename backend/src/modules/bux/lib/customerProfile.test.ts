import { addressStatus, isValidSoato, mergeDetails, applySuggestedAddress, CustomerAddress, hasLegalForm, shouldUseOfficialName } from './customerProfile'

const ok: CustomerAddress = { addressText: 'Xiva sh., Mustaqillik 5', oblastCode: '1733', rayonCode: '2', verified: true, src: 'soliq' }
const guess: CustomerAddress = { addressText: 'Urganch yo`li 3', oblastCode: '1733', rayonCode: '16', verified: false, src: 'invoice' }

describe('customerProfile — manzil holati', () => {
  it('SOATO kodi haqiqatan borligini tekshiradi', () => {
    expect(isValidSoato('1733', '2')).toBe(true)
    expect(isValidSoato('1733', '999')).toBe(false)
    expect(isValidSoato('9999', '1')).toBe(false)
  })
  it('aniq / tekshirish kerak (sababi bilan)', () => {
    expect(addressStatus([ok])).toEqual({ ok: true, issue: null })
    expect(addressStatus([])).toEqual({ ok: false, issue: 'none' })
    expect(addressStatus(null)).toEqual({ ok: false, issue: 'none' })
    expect(addressStatus([{ ...ok, rayonCode: '' }]).issue).toBe('no-district')
    expect(addressStatus([{ ...ok, rayonCode: '999' }]).issue).toBe('bad-code')
    expect(addressStatus([guess]).issue).toBe('guess')
    // eski yozuv (verified maydoni yo'q) — kod to'g'ri bo'lsa aniq
    expect(addressStatus([{ addressText: 'Navoiy ko`chasi, 5', oblastCode: '1733', rayonCode: '2' }]).ok).toBe(true)
    // elektron TTY: ko'cha va uy majburiy
    expect(addressStatus([{ ...ok, addressText: "Rustaveli ko'chasi" }]).issue).toBe('no-house')
    expect(addressStatus([{ ...ok, street: 'Rustaveli', house: '' }]).issue).toBe('no-house')
    expect(addressStatus([{ ...ok, addressText: '', street: 'Rustaveli', house: '4' }]).ok).toBe(true)
  })
})

describe('customerProfile — avtomatik manzil qo\'shish', () => {
  it('tasdiqlangan asosiy manzilni bosmaydi', () => {
    expect(applySuggestedAddress([ok], { ...guess, verified: true })).toBeNull()
  })
  it('aniq manzil taxminni almashtiradi', () => {
    expect(applySuggestedAddress([guess], ok)).toEqual([ok])
  })
  it('taxmin — faqat ro\'yxat bo\'sh bo\'lsa', () => {
    expect(applySuggestedAddress([], guess)).toEqual([guess])
    expect(applySuggestedAddress([guess], { ...guess, addressText: 'boshqa' })).toBeNull()
  })
})

describe('customerProfile — rekvizitlar', () => {
  it('bo\'sh qiymat eskisini o\'chirmaydi, yangisi yangilaydi, begona kalit tashlanadi', () => {
    const r = mergeDetails({ director: 'A', mfo: '00001', junk: 'x' }, { director: '  B  ', mfo: '', phone: '+998 90 000 00 00' })
    expect(r).toEqual({ director: 'B', mfo: '00001', phone: '+998 90 000 00 00' })
  })
})

describe('customerProfile — rasmiy nom (huquqiy shakl)', () => {
  it('huquqiy shaklni taniydi', () => {
    for (const n of ['"VABKENT LIDER GROUP" MCHJ', 'ALIYEV VALI YaTT', '"BARAKA" XK', 'ООО "СТРОЙ"', '"QURILISH" MAS\'ULIYATI CHEKLANGAN JAMIYAT', '"SAMO" AJ', '"DEHQON" F/X'.replace('/', '.')]) expect([n, hasLegalForm(n)]).toEqual([n, true])
    for (const n of ['VABKENT LIDER GROUP', 'OKTYABR SAVDO', 'XKM TRADE', '']) expect([n, hasLegalForm(n)]).toEqual([n, false])
  })
  it('Soliq nomi faqat to\'liqroq bo\'lsa qo\'yiladi', () => {
    expect(shouldUseOfficialName('VABKENT LIDER GROUP', '"VABKENT LIDER GROUP" MCHJ')).toBe(true)
    expect(shouldUseOfficialName('305979225', '"X" MCHJ', '305979225')).toBe(true)
    expect(shouldUseOfficialName('"VABKENT" MCHJ (Buxoro filiali)', '"VABKENT LIDER GROUP" MCHJ')).toBe(false) // qo'lda yozilgan to'liq nom bosilmaydi
    expect(shouldUseOfficialName('X', '')).toBe(false)
  })
})
