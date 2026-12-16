import { pickUnitCode, canonicalUnit } from './tasnifUnit'

// tasnif.soliq.uz javobidan qisqartirilgan namuna (IKPU 02523002001011001)
const packages = [
  { code: 1892992, parentCode: 1451131, name: '0.001 тонна', isUnitPackage: '2' },
  { code: 1543699, parentCode: 1451129, name: '50 килограмм', isUnitPackage: '2' },
  { code: 1451133, parentCode: null, name: 'минг тонна', isUnitPackage: '1' },
  { code: 1451131, parentCode: null, name: 'тонна', isUnitPackage: '1' },
  { code: 1451129, parentCode: null, name: 'килограмм', isUnitPackage: '1' },
]

describe('tasnifUnit — Didox "Ед. изм" kodi', () => {
  it('asosiy birlik (qadoq emas) faktura birligiga qarab', () => {
    expect(pickUnitCode(packages, 'tonna')).toBe('1451131')
    expect(pickUnitCode(packages, 'тонна')).toBe('1451131')
    expect(pickUnitCode(packages, undefined)).toBe('1451131') // standart — tonna
    expect(pickUnitCode(packages, 'кг')).toBe('1451129')
  })
  it('topilmasa null', () => {
    expect(pickUnitCode(packages, 'litr')).toBeNull()
    expect(pickUnitCode(null, 'tonna')).toBeNull()
    expect(pickUnitCode([{ code: 5, parentCode: 9, name: 'тонна', isUnitPackage: '2' }], 'tonna')).toBeNull()
  })
  it('birlik nomlari', () => {
    expect(canonicalUnit(' Т ')).toBe('тонна')
    expect(canonicalUnit('шт')).toBe('дона')
  })
})
