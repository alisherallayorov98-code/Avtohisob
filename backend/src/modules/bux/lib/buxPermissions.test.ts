import { can, capabilitiesFor } from './buxPermissions'

describe('buxPermissions', () => {
  it('admin — hammasi, hisobchi — ETTN, ko\'ruvchi — faqat ko\'rish', () => {
    expect(capabilitiesFor('admin')).toHaveLength(4)
    expect(can('accountant', 'ettn.manage')).toBe(true)
    expect(can('accountant', 'settings.manage')).toBe(false)
    expect(can('viewer', 'ettn.view')).toBe(true)
    expect(can('viewer', 'ettn.manage')).toBe(false)
  })
  it('noma\'lum rol — hech narsa', () => {
    expect(can('hacker', 'ettn.view')).toBe(false)
    expect(can(undefined, 'ettn.view')).toBe(false)
    expect(capabilitiesFor('x')).toEqual([])
  })
})
