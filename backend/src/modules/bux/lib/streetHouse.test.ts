import { splitStreetHouse, resolveStreetHouse, formatStreetHouse } from './streetHouse'

describe('streetHouse — ko\'cha va uyni ajratish', () => {
  it.each([
    ["Xorazm viloyati, Xiva şahar, Mustaqillik ko'chasi, 12-uy", "Mustaqillik ko'chasi", '12'],
    ['Toshkent shahri, Yakkasaroy tumani, Rustaveli ko`chasi 45', 'Rustaveli ko`chasi', '45'],
    ['Ингичка, 2-уй', 'Ингичка', '2'],
    ['Samarqand vil., Urgut t., Navbahor MFY, Bog`bon ko`chasi, uy 7А', 'Navbahor MFY Bog`bon ko`chasi', '7А'],
    ['ул. Навои, д. 5/2', 'ул. Навои', '5/2'],
    ['Amir Temur ko`chasi 108-uy, 3-xonadon', 'Amir Temur ko`chasi', '108 kv. 3'],
    ['100015, Toshkent sh., Chilonzor 9-kvartal, 14', 'Chilonzor 9-kvartal', '14'],
  ])('%s', (text, street, house) => {
    expect(splitStreetHouse(text)).toEqual({ street, house })
  })
  it('uy raqami yo\'q — bo\'sh qoladi (screenshot holati)', () => {
    expect(splitStreetHouse(",SH.RUSTAVELI KO'CHASI,")).toEqual({ street: "SH.RUSTAVELI KO'CHASI", house: '' })
    expect(splitStreetHouse('5-mavze')).toEqual({ street: '5-mavze', house: '' })
    expect(splitStreetHouse('')).toEqual({ street: '', house: '' })
  })
  it('aniq kiritilgan maydonlar ustun', () => {
    expect(resolveStreetHouse({ street: 'Navoiy', house: '3', addressText: 'boshqa, 9' })).toEqual({ street: 'Navoiy', house: '3' })
    expect(resolveStreetHouse({ addressText: 'Navoiy ko`chasi, 9' })).toEqual({ street: 'Navoiy ko`chasi', house: '9' })
  })
  it('ELEX ustuni — aniq bitta vergul', () => {
    expect(formatStreetHouse({ street: 'Navoiy, ko`chasi', house: '12, A' })).toBe('Navoiy ko`chasi, 12 A')
    expect(formatStreetHouse({ street: 'Navoiy', house: '' })).toBe('Navoiy')
  })
})
