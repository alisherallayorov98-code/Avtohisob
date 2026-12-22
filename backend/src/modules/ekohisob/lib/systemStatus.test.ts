import {
  buildConfigRows, buildLeaderRow, buildIntegrityRow, jobLevel, jobValueAndTodo, cadenceText,
  integrityTotals, MIN_SECRET_LENGTH, normalizeCounts, shortHolder, manualRunWaitSec, nextManualRunAt,
  type ConfigFacts, type StatusRow,
} from './systemStatus'
import { ALL_CHECKS } from './integrity'

const GOOD: ConfigFacts = {
  ekoJwtSet: true, ekoJwtLength: 64, ekoJwtSameAsMain: false,
  smsConfigured: true,
  fieldBotTokenSet: true, fieldBotUsername: 'eko_dala_bot', fieldBotPollingHere: true,
  webAppConfigured: true,
  soliqConfigured: true, soliqInsecure: false,
  opsConfigured: true,
}

const row = (rows: StatusRow[], key: string) => rows.find(r => r.key === key)!

describe('buildConfigRows', () => {
  it('hammasi sozlangan — hamma qator yashil, "nima qilish kerak" yo\'q', () => {
    const rows = buildConfigRows(GOOD)
    expect(rows.map(r => r.key)).toEqual(['eko_jwt', 'sms', 'field_bot', 'web_app', 'soliq', 'ops'])
    for (const r of rows) {
      expect(r.level).toBe('ok')
      expect(r.todo).toBeNull()
    }
  })

  it('staging rejimi yoqilgan — birinchi qatorda qizil ogohlantirish; yoqilmagan bo\'lsa qator YO\'Q', () => {
    const on = buildConfigRows({ ...GOOD, stagingMode: true })
    expect(on[0].key).toBe('staging')
    expect(on[0].level).toBe('bad')
    expect(on[0].todo).toContain('EKO_STAGING')
    expect(on.slice(1).map(r => r.key)).toEqual(['eko_jwt', 'sms', 'field_bot', 'web_app', 'soliq', 'ops'])
    expect(buildConfigRows({ ...GOOD, stagingMode: false }).some(r => r.key === 'staging')).toBe(false)
  })

  it("EKO_JWT_SECRET yo'q — sariq (JWT_SECRET'ga tushadi), matnda o'zgaruvchi nomi va eski sessiyalar haqida ogohlantirish", () => {
    const r = row(buildConfigRows({ ...GOOD, ekoJwtSet: false, ekoJwtLength: 0 }), 'eko_jwt')
    expect(r.level).toBe('warn')
    expect(r.todo).toContain('EKO_JWT_SECRET')
    expect(r.todo).toContain('sessiyalari')
  })

  it(`EKO_JWT_SECRET ${MIN_SECRET_LENGTH} belgidan qisqa — qizil`, () => {
    const r = row(buildConfigRows({ ...GOOD, ekoJwtLength: MIN_SECRET_LENGTH - 1 }), 'eko_jwt')
    expect(r.level).toBe('bad')
    expect(r.todo).toContain('EKO_JWT_SECRET')
  })

  it(`EKO_JWT_SECRET aynan ${MIN_SECRET_LENGTH} belgi — yashil (chegara)`, () => {
    expect(row(buildConfigRows({ ...GOOD, ekoJwtLength: MIN_SECRET_LENGTH }), 'eko_jwt').level).toBe('ok')
  })

  it("EKO_JWT_SECRET = JWT_SECRET — sariq", () => {
    const r = row(buildConfigRows({ ...GOOD, ekoJwtSameAsMain: true }), 'eko_jwt')
    expect(r.level).toBe('warn')
    expect(r.value).toContain('bir xil')
  })

  it("qisqa VA bir xil bo'lsa — qizil (qisqalik og'irroq)", () => {
    expect(row(buildConfigRows({ ...GOOD, ekoJwtLength: 8, ekoJwtSameAsMain: true }), 'eko_jwt').level).toBe('bad')
  })

  it("SMS sozlanmagan — sariq va ESKIZ_EMAIL/ESKIZ_PASSWORD ko'rsatiladi", () => {
    const r = row(buildConfigRows({ ...GOOD, smsConfigured: false }), 'sms')
    expect(r.level).toBe('warn')
    expect(r.todo).toContain('ESKIZ_EMAIL')
    expect(r.todo).toContain('ESKIZ_PASSWORD')
  })

  it("dala boti: token yo'q — sariq; token bor, username yo'q — qizil; ishlayapti — yashil va username ko'rinadi", () => {
    expect(row(buildConfigRows({ ...GOOD, fieldBotTokenSet: false, fieldBotUsername: null }), 'field_bot').level).toBe('warn')
    const broken = row(buildConfigRows({ ...GOOD, fieldBotUsername: null }), 'field_bot')
    expect(broken.level).toBe('bad')
    expect(broken.value).toContain('ishga tushmadi')
    const ok = row(buildConfigRows(GOOD), 'field_bot')
    expect(ok.level).toBe('ok')
    expect(ok.value).toContain('@eko_dala_bot')
    expect(ok.value).toContain('polling yoqilgan')
  })

  it("dala boti: polling boshqa jarayonda bo'lsa ham yashil, lekin qiymatda aytiladi", () => {
    const r = row(buildConfigRows({ ...GOOD, fieldBotPollingHere: false }), 'field_bot')
    expect(r.level).toBe('ok')
    expect(r.value).toContain('yoqilmagan')
  })

  it("mini ilova manzili yo'q — sariq", () => {
    const r = row(buildConfigRows({ ...GOOD, webAppConfigured: false }), 'web_app')
    expect(r.level).toBe('warn')
    expect(r.todo).toContain('FRONTEND_URL')
    expect(r.todo).toContain('EKO_WEBAPP_URL')
  })

  it("Soliq: sozlanmagan — sariq; http:// — qizil; https — yashil", () => {
    expect(row(buildConfigRows({ ...GOOD, soliqConfigured: false }), 'soliq').level).toBe('warn')
    const insecure = row(buildConfigRows({ ...GOOD, soliqInsecure: true }), 'soliq')
    expect(insecure.level).toBe('bad')
    expect(insecure.todo).toContain('https://')
    expect(row(buildConfigRows(GOOD), 'soliq').level).toBe('ok')
  })

  it("Soliq sozlanmagan bo'lsa http haqida ogohlantirish chiqmaydi (xavfsizlik belgisi ma'nosiz)", () => {
    const r = row(buildConfigRows({ ...GOOD, soliqConfigured: false, soliqInsecure: true }), 'soliq')
    expect(r.level).toBe('warn')
  })

  it("ops kanal yo'q — sariq", () => {
    const r = row(buildConfigRows({ ...GOOD, opsConfigured: false }), 'ops')
    expect(r.level).toBe('warn')
    expect(r.todo).toContain('OPS_ALERT_BOT_TOKEN')
  })

  it("har qanday kombinatsiyada: yashil qatorda todo yo'q, boshqasida todo bor; matnda 'undefined' yo'q", () => {
    const bools = [true, false]
    for (const ekoJwtSet of bools) for (const sameMain of bools) for (const sms of bools)
      for (const token of bools) for (const uname of [null, 'x_bot']) for (const web of bools)
        for (const soliq of bools) for (const insecure of bools) for (const ops of bools)
          for (const length of [0, 10, 40]) {
            const rows = buildConfigRows({
              ekoJwtSet, ekoJwtLength: length, ekoJwtSameAsMain: sameMain, smsConfigured: sms,
              fieldBotTokenSet: token, fieldBotUsername: uname, fieldBotPollingHere: true,
              webAppConfigured: web, soliqConfigured: soliq, soliqInsecure: insecure, opsConfigured: ops,
            })
            for (const r of rows) {
              if (r.level === 'ok' || r.level === 'idle') expect(r.todo).toBeNull()
              else expect(typeof r.todo).toBe('string')
              expect(`${r.label} ${r.value} ${r.todo ?? ''}`).not.toMatch(/undefined|null|\[object/)
            }
          }
  })
})

describe('buildLeaderRow', () => {
  it("ijara o'qilmadi — qizil", () => {
    expect(buildLeaderRow(null).level).toBe('bad')
  })

  it("EKO_LEADER_FORCE=1 — sariq va o'chirish yo'li aytiladi", () => {
    const r = buildLeaderRow({ active: false, thisProcess: false, forced: true })
    expect(r.level).toBe('warn')
    expect(r.todo).toContain('EKO_LEADER_FORCE')
  })

  it("faol ijara yo'q — qizil (cron va botlar to'xtagan)", () => {
    const r = buildLeaderRow({ active: false, thisProcess: false, forced: false })
    expect(r.level).toBe('bad')
    expect(r.value).toContain("Yetakchi yo'q")
  })

  it("faol ijara shu jarayonniki — yashil; boshqa jarayonniki ham yashil, lekin farqlanadi", () => {
    const mine = buildLeaderRow({ active: true, thisProcess: true, forced: false })
    const other = buildLeaderRow({ active: true, thisProcess: false, forced: false })
    expect(mine.level).toBe('ok')
    expect(other.level).toBe('ok')
    expect(mine.value).toContain('shu jarayon')
    expect(other.value).toContain('boshqa jarayon')
  })

  it("majburiy rejim faol ijaradan ustun (ikkalasi bo'lsa ham sariq)", () => {
    expect(buildLeaderRow({ active: true, thisProcess: true, forced: true }).level).toBe('warn')
  })
})

describe('cron ishlari', () => {
  it("jobLevel: hali ishlamagan — kulrang (xato emas); kechikkan — sariq; xato/qotgan — qizil", () => {
    expect(jobLevel('never')).toBe('idle')
    expect(jobLevel('running')).toBe('ok')
    expect(jobLevel('ok')).toBe('ok')
    expect(jobLevel('stale')).toBe('warn')
    expect(jobLevel('failed')).toBe('bad')
    expect(jobLevel('stuck')).toBe('bad')
  })

  it('cadenceText: 26 soat, 2 kundan ko\'p — kun', () => {
    expect(cadenceText(26)).toBe('26 soat')
    expect(cadenceText(47)).toBe('47 soat')
    expect(cadenceText(50)).toBe('2 kun')
    expect(cadenceText(192)).toBe('8 kun')
    expect(cadenceText(768)).toBe('32 kun')
  })

  const base = { cadenceHours: 26, lastOk: null as boolean | null, lastError: null as string | null }

  it("kechikkan ish: davr matnga yoziladi va yetakchini tekshirish aytiladi", () => {
    const r = jobValueAndTodo({ ...base, health: 'stale', lastOk: true })
    expect(r.value).toBe("Oxirgi muvaffaqiyatdan beri 26 soatdan ko'p vaqt o'tdi")
    expect(r.todo).toContain('Yetakchi')
    expect(jobValueAndTodo({ ...base, cadenceHours: 192, health: 'stale' }).value).toContain('8 kundan')
  })

  it("xato bilan tugagan ish: saqlangan (xavfsiz) xato matni ko'rinadi; matn yo'q bo'lsa umumiy gap", () => {
    const withText = jobValueAndTodo({ ...base, health: 'failed', lastOk: false, lastError: 'ECONNRESET: socket yopildi' })
    expect(withText.value).toBe('Xato: ECONNRESET: socket yopildi')
    expect(withText.todo).toContain('EkoJob')
    expect(jobValueAndTodo({ ...base, health: 'failed', lastOk: false }).value).toContain('xato bilan tugadi')
  })

  it("hali ishlamagan, ishlayapti va yaxshi ish uchun 'nima qilish kerak' yo'q", () => {
    for (const health of ['never', 'running', 'ok'] as const) {
      expect(jobValueAndTodo({ ...base, health }).todo).toBeNull()
    }
  })

  it("qotgan ish: 30 daqiqa haqida aytiladi va todo bor", () => {
    const r = jobValueAndTodo({ ...base, health: 'stuck' })
    expect(r.value).toContain('30 daqiqadan')
    expect(r.todo).not.toBeNull()
  })
})

describe('tekshiruv natijasi', () => {
  it("integrityTotals: pul va ma'lumot tekshiruvlari alohida yig'iladi", () => {
    expect(integrityTotals({
      charge_paid_mismatch: 2, debt_triangle: 3, absurd_amount: 1, // pul: 6
      receipt_group: 4, charge_status_mismatch: 1, receipt_number_gap: 2, // ma'lumot: 7
    })).toEqual({ money: 6, data: 7 })
    expect(integrityTotals({})).toEqual({ money: 0, data: 0 })
  })

  it("hali tekshiruv yo'q — kulrang", () => {
    const r = buildIntegrityRow(null)
    expect(r.level).toBe('idle')
    expect(r.todo).toBeNull()
  })

  it("xato bilan tugagan — qizil", () => {
    expect(buildIntegrityRow({ status: 'error', counts: {} }).level).toBe('bad')
  })

  it("pulga ta'sir qiluvchi farq — qizil, soni ko'rinadi; ma'lumot farqi qavsda", () => {
    const r = buildIntegrityRow({ status: 'findings', counts: { charge_paid_mismatch: 2, receipt_group: 5 } })
    expect(r.level).toBe('bad')
    expect(r.value).toContain('2 ta')
    expect(r.value).toContain("ma'lumot farqlari: 5 ta")
  })

  it("faqat ma'lumot farqi — sariq", () => {
    const r = buildIntegrityRow({ status: 'findings', counts: { receipt_number_gap: 1 } })
    expect(r.level).toBe('warn')
    expect(r.value).toContain("pul hisobiga ta'sir qilmaydi")
  })

  it("farq yo'q — yashil", () => {
    const r = buildIntegrityRow({ status: 'ok', counts: {} })
    expect(r.level).toBe('ok')
    expect(r.todo).toBeNull()
  })
})

describe('normalizeCounts', () => {
  it("bazadan kelgan JSON: barcha 9 kalit bor, noto'g'ri qiymat 0", () => {
    const out = normalizeCounts({ charge_paid_mismatch: 3, debt_triangle: '7', receipt_group: -2, absurd_amount: 'x', ignored: 99 })
    expect(Object.keys(out).sort()).toEqual([...ALL_CHECKS].sort())
    expect(out.charge_paid_mismatch).toBe(3)
    expect(out.debt_triangle).toBe(7)
    expect(out.receipt_group).toBe(0)
    expect(out.absurd_amount).toBe(0)
    expect(out.talon_state).toBe(0)
    expect((out as any).ignored).toBeUndefined()
  })

  it("null, massiv, son va satr — hammasi nol", () => {
    for (const bad of [null, undefined, 5, 'abc', [] as unknown]) {
      expect(Object.values(normalizeCounts(bad)).every(v => v === 0)).toBe(true)
    }
  })

  it("kasr son butunga tushiriladi", () => {
    expect(normalizeCounts({ talon_state: 2.9 }).talon_state).toBe(2)
  })
})

describe('shortHolder', () => {
  it("`host:pid:teg` → pid va teg; server nomi chiqmaydi", () => {
    const s = shortHolder('vps04527:4321:a1b2c3d4')
    expect(s).toBe('pid 4321 · a1b2c3d4')
    expect(s).not.toContain('vps04527')
  })

  it("server nomida ikki nuqta bo'lsa ham oxirgi ikki bo'lak olinadi", () => {
    expect(shortHolder('my:host:99:deadbeef')).toBe('pid 99 · deadbeef')
  })

  it("bo'sh yoki noto'g'ri shakl — null", () => {
    expect(shortHolder(null)).toBeNull()
    expect(shortHolder(undefined)).toBeNull()
    expect(shortHolder('')).toBeNull()
    expect(shortHolder('faqat-nom')).toBeNull()
    expect(shortHolder('a:b')).toBeNull()
  })
})

describe('qo\'lda tekshiruv kutishi (10 daqiqa)', () => {
  const GAP = 10 * 60_000
  const now = Date.parse('2026-12-22T10:00:00Z')

  it("hech qachon ishlamagan — darhol mumkin", () => {
    expect(manualRunWaitSec(null, now, GAP)).toBe(0)
    expect(nextManualRunAt(null, 0, GAP, now)).toBeNull()
  })

  it("3 daqiqa oldin boshlangan — 7 daqiqa kutish", () => {
    const started = new Date(now - 3 * 60_000)
    expect(manualRunWaitSec(started, now, GAP)).toBe(7 * 60)
    expect(nextManualRunAt(started, 0, GAP, now)).toBe(new Date(now + 7 * 60_000).toISOString())
  })

  it("aynan 10 daqiqa o'tgan — mumkin; 10 daqiqadan 1 soniya kam — hali yo'q", () => {
    expect(manualRunWaitSec(new Date(now - GAP), now, GAP)).toBe(0)
    expect(manualRunWaitSec(new Date(now - GAP + 1000), now, GAP)).toBe(1)
  })

  it("kasr soniya yuqoriga yaxlitlanadi (kutish 0 bo'lib qolmasin)", () => {
    expect(manualRunWaitSec(new Date(now - GAP + 1), now, GAP)).toBe(1)
  })

  it("xotira hisoblagichi bazadagidan uzoqroq kutishni talab qilsa — shu olinadi", () => {
    const started = new Date(now - 9 * 60_000) // bazadan 60 s
    expect(nextManualRunAt(started, 300, GAP, now)).toBe(new Date(now + 300_000).toISOString())
  })

  it("eski natija (kecha) — mumkin", () => {
    expect(nextManualRunAt(new Date(now - 24 * 3600_000), 0, GAP, now)).toBeNull()
  })
})
