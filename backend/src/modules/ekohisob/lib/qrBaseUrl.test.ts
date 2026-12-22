import { qrBaseUrl } from './qrBaseUrl'

describe('qrBaseUrl', () => {
  it('asosiy domen — www ga', () => {
    expect(qrBaseUrl('https://avtohisob.uz/')).toBe('https://www.avtohisob.uz')
    expect(qrBaseUrl(undefined)).toBe('https://www.avtohisob.uz')
  })
  it('boshqa manzil o\'zgarmaydi', () => {
    expect(qrBaseUrl('http://localhost:3000')).toBe('http://localhost:3000')
    expect(qrBaseUrl('https://www.avtohisob.uz')).toBe('https://www.avtohisob.uz')
    expect(qrBaseUrl('https://avtohisob.uzx.com')).toBe('https://avtohisob.uzx.com')
  })
})
