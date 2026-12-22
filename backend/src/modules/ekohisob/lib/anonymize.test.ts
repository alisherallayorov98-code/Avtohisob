import * as fs from 'fs'
import * as path from 'path'
import {
  FIELD_POLICY, MODEL_TABLE, isAutoKeepField, MASK_TEXT, maskText, maskDigits, maskJson,
  fakeStir, isMaskedStir, fakePhone, isMaskedPhone, phoneKey, staffLogin, STAGING_LOGIN_RE,
  buildValueMap, maxMaskedStirN, generateStagingPassword, orgName, isMaskedName, bankAccount,
} from './anonymize'

// ───────────── Sxema qamrovi: yangi PII ustun qo'shilsa shu test qizil bo'ladi ─────────────

interface SchemaModel { name: string; table: string; fields: string[] }

function loadEkoModels(): SchemaModel[] {
  const schema = fs.readFileSync(path.resolve(__dirname, '../../../../prisma/schema.prisma'), 'utf8')
  const out: SchemaModel[] = []
  const re = /model (EkoHisob\w+) \{([\s\S]*?)\n\}/g
  let m: RegExpExecArray | null
  while ((m = re.exec(schema))) {
    const fields: string[] = []
    for (const line of m[2].split('\n')) {
      const t = line.trim()
      if (!t || t.startsWith('//') || t.startsWith('@@')) continue
      const mm = /^(\w+)\s+(\w+)(\[\])?(\?)?(.*)$/.exec(t)
      if (!mm || /@relation/.test(mm[5])) continue
      if (mm[2] === 'String' || mm[2] === 'Json') fields.push(mm[1])
    }
    out.push({ name: m[1], table: (/@@map\("([^"]+)"\)/.exec(m[2]) ?? [])[1] ?? '', fields })
  }
  return out
}

describe('FIELD_POLICY — sxema qamrovi', () => {
  const models = loadEkoModels()

  it('sxemada EkoHisob modellari bor (parser ishlayapti)', () => {
    expect(models.length).toBeGreaterThanOrEqual(25)
  })

  it('har bir EkoHisob modeli siyosatda bor', () => {
    const missing = models.map(m => m.name).filter(n => !(n in FIELD_POLICY))
    expect(missing).toEqual([])
  })

  it('har bir matn/JSON ustuni: id/oy/By qoidasiga tushadi YOKI siyosatda aniq ko\'rsatilgan', () => {
    const unclassified: string[] = []
    for (const m of models) {
      for (const f of m.fields) {
        if (isAutoKeepField(f)) continue
        if (!(f in (FIELD_POLICY[m.name] ?? {}))) unclassified.push(`${m.name}.${f}`)
      }
    }
    // Yangi ustun qo'shilsa: lib/anonymize.ts FIELD_POLICY'ga 'keep' yoki niqoblash turini yozing.
    expect(unclassified).toEqual([])
  })

  it('MODEL_TABLE schema.prisma @@map bilan bir xil', () => {
    expect(Object.fromEntries(models.map(m => [m.name, m.table]))).toEqual(MODEL_TABLE)
  })

  it('siyosatdagi har bir ustun sxemada mavjud (eskirgan yozuv yo\'q)', () => {
    const stale: string[] = []
    for (const [model, fields] of Object.entries(FIELD_POLICY)) {
      const sm = models.find(x => x.name === model)
      if (!sm) { stale.push(model); continue }
      for (const f of Object.keys(fields)) if (!sm.fields.includes(f)) stale.push(`${model}.${f}`)
    }
    expect(stale).toEqual([])
  })
})

// ───────────── Niqoblash funksiyalari ─────────────

describe('STIR / telefon', () => {
  it('sun\'iy STIR 999 bilan boshlanadi va aniqlanadi', () => {
    expect(fakeStir(1)).toBe('999000001')
    expect(fakeStir(123456)).toBe('999123456')
    expect(isMaskedStir('999000001')).toBe(true)
    expect(isMaskedStir('301234567')).toBe(false)
    expect(isMaskedStir(null)).toBe(false)
  })

  it('sun\'iy telefon: 99890000NNNN, "+" asl qiymatga qarab', () => {
    expect(fakePhone(7, true)).toBe('+998900000007')
    expect(fakePhone(12345, false)).toBe('998900002345')
    expect(isMaskedPhone('+998900000007')).toBe(true)
    expect(isMaskedPhone('998900002345')).toBe(true)
    expect(isMaskedPhone('+998901234567')).toBe(false)
  })

  it('phoneKey: turli yozuvlar bir kalitga tushadi', () => {
    expect(phoneKey('+998 90 123-45-67')).toBe('901234567')
    expect(phoneKey('998901234567')).toBe('901234567')
    expect(phoneKey('901234567')).toBe('901234567')
    expect(phoneKey('123')).toBeNull()
    expect(phoneKey(null)).toBeNull()
  })
})

describe('maskText / maskDigits', () => {
  it('NULL va bo\'sh satr saqlanadi, qolgani niqoblanadi (idempotent)', () => {
    expect(maskText(null)).toBeNull()
    expect(maskText('')).toBe('')
    expect(maskText('Karimov Ali qarzini kelasi oy to\'laydi')).toBe(MASK_TEXT)
    expect(maskText(MASK_TEXT)).toBe(MASK_TEXT)
  })

  it('maskDigits: telefon, uzun raqam va email almashadi; matn qoladi', () => {
    expect(maskDigits('Xato: 998901234567 raqamiga yuborilmadi')).toBe('Xato: [raqam] raqamiga yuborilmadi')
    expect(maskDigits('Tel +998 90 123-45-67 yoki ali@mail.uz')).toBe('Tel [raqam] yoki [email]')
    expect(maskDigits('Qarz: 1 500 000 so\'m')).toContain('[raqam]')
    expect(maskDigits('HTTP 500')).toBe('HTTP 500')
    expect(maskDigits(null)).toBeNull()
  })
})

describe('maskJson', () => {
  it('raqam, mantiqiy, null, enum-token, id va sana qoladi; ism/telefon/manzil — "***"', () => {
    const src = {
      amount: 150000, ok: true, none: null,
      method: 'cash', action: 'payment_create',
      entityId: 'a1b2c3d4-e5f6-4789-a012-b3c4d5e6f708',
      month: '2026-11', at: '2026-11-03T10:20:30.000Z',
      name: 'Karimov Ali', phone: '+998901234567', stir: '301234567', note: 'Qarz kechiktirildi',
      before: { fullName: 'Soliyev Vali', address: 'Chilonzor, 5-uy' },
      list: ['Ali Valiyev', 'paid', 7],
    }
    expect(maskJson(src)).toEqual({
      amount: 150000, ok: true, none: null,
      method: 'cash', action: 'payment_create',
      entityId: 'a1b2c3d4-e5f6-4789-a012-b3c4d5e6f708',
      month: '2026-11', at: '2026-11-03T10:20:30.000Z',
      name: '***', phone: '***', stir: '***', note: '***',
      before: { fullName: '***', address: '***' },
      list: ['***', 'paid', 7],
    })
  })

  it('kichik harfli "ism" ham 9+ raqam ham enum-token emas bo\'lsa niqoblanadi; idempotent', () => {
    expect(maskJson({ e: 'ali@mail.uz', p: '901234567', t: 'x y' })).toEqual({ e: '***', p: '***', t: '***' })
    const once = maskJson({ a: 'Karimov', b: [1, 'x_y'] })
    expect(maskJson(once)).toEqual(once)
  })
})

describe('kirish nomlari va parol', () => {
  it('staffLogin: rolga qarab, ko\'zgu — mirror', () => {
    expect(staffLogin('admin', 1, false)).toBe('admin1@staging.local')
    expect(staffLogin('inspector', 12, false)).toBe('inspektor12@staging.local')
    expect(staffLogin('supervisor', 2, false)).toBe('boshliq2@staging.local')
    expect(staffLogin('inspector', 3, true)).toBe('mirror3@staging.local')
    expect(staffLogin('Qo\'shimcha-Rol', 4, false)).toBe('qoshimcharol4@staging.local')
  })

  it('STAGING_LOGIN_RE: slug va tartib raqamini ajratadi', () => {
    const m = STAGING_LOGIN_RE.exec('inspektor12@staging.local')
    expect(m?.[1]).toBe('inspektor')
    expect(m?.[2]).toBe('12')
    expect(STAGING_LOGIN_RE.test('ali@mail.uz')).toBe(false)
  })

  it('generateStagingPassword: Stg- + 10 belgi, chalkashtiriladigan belgilarsiz', () => {
    const p = generateStagingPassword()
    expect(p).toMatch(/^Stg-[abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/)
  })
})

describe('buildValueMap', () => {
  const make = (n: number) => fakeStir(n)

  it('bir xil asl qiymat — bir xil sun\'iy, turli asl — turli; tartib deterministik (saralangan)', () => {
    const map = buildValueMap(['302222222', '301111111', '302222222', null, '', undefined], make, isMaskedStir)
    expect([...map.entries()]).toEqual([['301111111', '999000001'], ['302222222', '999000002']])
  })

  it('niqoblangan qiymatlar o\'tkazib yuboriladi; start — mavjud eng kattadan keyin', () => {
    const existing = ['999000005', '999000002']
    expect(maxMaskedStirN(existing)).toBe(5)
    const map = buildValueMap(['999000005', '305555555'], make, isMaskedStir, maxMaskedStirN(existing) + 1)
    expect([...map.entries()]).toEqual([['305555555', '999000006']])
  })

  it('1000 ta turli qiymat — to\'qnashuvsiz', () => {
    const originals = Array.from({ length: 1000 }, (_, i) => String(300000000 + i * 7))
    const map = buildValueMap(originals, make, isMaskedStir)
    expect(new Set(map.values()).size).toBe(1000)
  })
})

describe('nomlar', () => {
  it('shakllar va aniqlash', () => {
    expect(orgName(5)).toBe('Tashkilot 5')
    expect(isMaskedName('Tashkilot 5', 'Tashkilot')).toBe(true)
    expect(isMaskedName('Tashkilot X', 'Tashkilot')).toBe(false)
    expect(isMaskedName('"Eko Servis" MCHJ', 'Tashkilot')).toBe(false)
    expect(bankAccount(3)).toHaveLength(20)
  })
})
