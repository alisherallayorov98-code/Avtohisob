import { resolveSoliq, soliqConfigured, parseSoliqFull } from './soliqApi'

describe('soliqApi — manba tanlash', () => {
  const env = { ...process.env }
  afterEach(() => { process.env = { ...env } })

  it('.env bo\'lmasa va sozlama bo\'sh — ulanmagan', () => {
    delete process.env.SOLIQ_API_URL
    expect(soliqConfigured({})).toBe(false)
    expect(resolveSoliq(null).source).toBe('none')
  })

  it('sozlama bo\'sh — server .env umumiy kaliti ishlatiladi (kalitsiz ham)', () => {
    process.env.SOLIQ_API_URL = 'https://api.misol.uz/company/{tin}'
    delete process.env.SOLIQ_API_KEY
    expect(resolveSoliq({}).source).toBe('env')
    expect(soliqConfigured({})).toBe(true)
  })

  it('korxonaning haqiqiy kaliti ustun; namuna manzil bo\'lsa .env\'ga tushadi', () => {
    process.env.SOLIQ_API_URL = 'https://api.misol.uz/company/{tin}'
    process.env.SOLIQ_API_KEY = 'k'
    expect(resolveSoliq({ soliqApiUrl: 'https://org.misol.uz/{tin}', soliqApiKey: 'x' }).source).toBe('org')
    expect(resolveSoliq({ soliqApiUrl: 'https://my-api.soliq.local/{tin}', soliqApiKey: 'x' }).source).toBe('env')
    expect(resolveSoliq({ soliqApiUrl: 'https://org.misol.uz/{tin}', soliqApiKey: 'demo-1' }).source).toBe('env')
  })

  it('.env\'da ham namuna manzil — ulanmagan', () => {
    process.env.SOLIQ_API_URL = 'http://localhost:9/{tin}'
    expect(soliqConfigured({})).toBe(false)
  })
})

describe('soliqApi — soliq.uz javobi (type=full)', () => {
  it('nom, manzil va SOATO kodlari', () => {
    const r = parseSoliqFull({
      company: { tin: '300000001', name: '"MISOL SAVDO" MCHJ', shortName: 'MISOL SAVDO' },
      companyBillingAddress: { region: { name_uz_latn: 'Samarqand viloyati' }, district: { name_uz_latn: 'Urgut tumani' }, streetName: 'Mustaqillik ko\'chasi, 5' },
    }, '300000001')
    expect(r).toMatchObject({ tin: '300000001', name: 'MISOL SAVDO' })
    expect(r!.address).toBe("Samarqand viloyati, Urgut tumani, Mustaqillik ko'chasi, 5")
    expect(r!.oblastCode).toBe('1718')
    expect(r!.rayonCode).not.toBe('1')
  })
  it('turkcha lotin ("Xiva şahar") — shahar kodi, tuman emas', () => {
    const city = parseSoliqFull({ company: { name: 'X' }, companyBillingAddress: { region: { name_uz_latn: 'Xorazm viloyati' }, district: { name_uz_latn: 'Xiva şahar' } } }, '300000002')
    expect([city!.oblastCode, city!.rayonCode]).toEqual(['1733', '2'])
    const tuman = parseSoliqFull({ company: { name: 'X' }, companyBillingAddress: { region: { name_uz_latn: 'Xorazm viloyati' }, district: { name_uz_latn: 'Xiva tumanı' } } }, '300000003')
    expect([tuman!.oblastCode, tuman!.rayonCode]).toEqual(['1733', '16'])
    expect(city!.exact).toBe(true)
    const unknown = parseSoliqFull({ company: { name: 'X' }, companyBillingAddress: { region: { name_uz_latn: 'Xorazm viloyati' }, district: { name_uz_latn: 'Nomalum joy' } } }, '300000004')
    expect(unknown!.exact).toBe(false)
    expect(unknown!.oblastCode).toBe('1733')
  })
  it('rasmiy qisqa nom (MCHJ bilan), rahbar F.I.Sh. va QQS kodi', () => {
    const r = parseSoliqFull({
      company: { tin: '300000005', name: '"NAMUNA" MAS\'ULIYATI CHEKLANGAN JAMIYAT', shortName: '"NAMUNA" MCHJ', vatNumber: 326010012345 },
      director: { lastName: 'ALIYEV', firstName: 'VALI', middleName: 'G\'ANIYEVICH' },
      companyBillingAddress: { region: { name_uz_latn: 'Buxoro viloyati' }, district: { name_uz_latn: 'Vobkent tumani' }, streetName: "Rabotoxun MFY Beruniy ko'chasi 72 uy" },
    }, '300000005')!
    expect(r.name).toBe('"NAMUNA" MCHJ')
    expect(r.director).toBe("ALIYEV VALI G'ANIYEVICH")
    expect(r.vatCode).toBe('326010012345')
    expect(r.exact).toBe(true)
  })
  it('boshqa shakl — null (umumiy o\'quvchiga qoladi)', () => {
    expect(parseSoliqFull({ name: 'X' }, '1')).toBeNull()
    expect(parseSoliqFull({ company: {} }, '1')).toBeNull()
  })
  it('.env kaliti EkoHisob bilan bir xil X-API-KEY sarlavhasida', () => {
    process.env.SOLIQ_API_URL = 'https://api.misol.uz/info/%s'
    delete process.env.SOLIQ_API_KEY_HEADER
    expect(resolveSoliq({}).header).toBe('X-API-KEY')
  })
})
