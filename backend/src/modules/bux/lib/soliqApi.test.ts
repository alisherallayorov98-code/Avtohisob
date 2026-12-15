import { resolveSoliq, soliqConfigured } from './soliqApi'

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
