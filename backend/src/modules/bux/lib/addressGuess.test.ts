import { guessRegion, normalizeUz } from './addressGuess'

describe('addressGuess', () => {
  it('kirill → lotin, apostrof va қ/к farqi yo\'qoladi', () => {
    expect(normalizeUz("КАТТАҚЎРҒОН ТУМАНИ")).toBe(normalizeUz("Kattaqo'rg'on tumani"))
    expect(normalizeUz('Самарканд')).toBe(normalizeUz('Samarqand'))
  })
  it('viloyat + tuman kirillda', () => {
    const g = guessRegion('Самарканд вилояти, КАТТАҚЎРҒОН ТУМАНИ, Yermachit MFY', '1726')
    expect(g.matched).toBe('district')
    expect(g.oblastCode).toBe('1718')
    expect(g.rayonCode).toBe('14')
  })
  it('faqat viloyat — tuman bo\'sh', () => {
    const g = guessRegion('Samarqand viloyati, Namuna MFY', '1726')
    expect(g).toEqual({ oblastCode: '1718', rayonCode: '', matched: 'region' })
  })
  it('ko\'cha/mahalla joy nomi bilan atalgan bo\'lsa — tuman tanlanmaydi', () => {
    expect(guessRegion("10-KICHIK DAHA, A.NAVOIY KO`CHASI, 42", '1718').matched).toBe('default')
    expect(guessRegion('Zarafshon MFY, Zarafshon qishloq', '1718').matched).toBe('default')
  })
  it('hech narsa topilmasa — default viloyat', () => {
    expect(guessRegion('Tokchilik MFY, Mustaqillik ko\'chasi, 52b-uy', '1718')).toEqual({ oblastCode: '1718', rayonCode: '', matched: 'default' })
    expect(guessRegion('', '1726').matched).toBe('default')
  })
})
