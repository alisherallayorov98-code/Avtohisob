import { cleanRequisites, missingRequired, pickRequisites } from './requisites'

const general = { orgOfficialName: 'Umumiy MChJ', orgStir: '111111111', orgBankAccount: '1', orgDirector: 'A' }
const district = { orgOfficialName: 'Tuman MChJ', orgStir: '222222222', orgBankAccount: '2' }

describe('pickRequisites', () => {
  it('tuman yozuvi yo\'q — umumiy', () => {
    expect(pickRequisites(general, null).orgOfficialName).toBe('Umumiy MChJ')
  })
  it('tuman to\'liq — to\'liq tumanniki, umumiydan hech narsa qo\'shilmaydi', () => {
    const r = pickRequisites(general, district)
    expect(r.orgOfficialName).toBe('Tuman MChJ')
    expect(r.orgBankAccount).toBe('2')
    expect(r.orgDirector).toBeNull()
  })
  it('tuman chala — umumiy', () => {
    expect(pickRequisites(general, { orgOfficialName: 'Chala' }).orgStir).toBe('111111111')
  })
})

describe('cleanRequisites', () => {
  it('bo\'sh joy va begona maydon tashlanadi', () => {
    const r: any = cleanRequisites({ orgOfficialName: '  X ', orgStir: '   ', smsMonthlyLimit: 5 })
    expect(r.orgOfficialName).toBe('X')
    expect(r.orgStir).toBeNull()
    expect(r.smsMonthlyLimit).toBeUndefined()
    expect(missingRequired(r)).toEqual(['orgStir', 'orgBankAccount'])
  })
})
