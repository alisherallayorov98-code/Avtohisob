/**
 * EkoHisob cron o'rami (ekoJob) va ish holati (jobHealth) testlari. DB yo'q: store soxta.
 */
import fs from 'fs'
import path from 'path'
import {
  EKO_JOBS,
  createEkoJobRunner,
  jobHealth,
  safeErrorText,
  type JobRow,
  type JobStore,
} from './ekoJobs'

function makeStore(opts: { failStart?: boolean; failFinish?: boolean } = {}) {
  const events: string[] = []
  const store: JobStore = {
    markStart: jest.fn(async (name: string, _at: Date, holder: string) => {
      if (opts.failStart) throw new Error('DB yozolmadi (start)')
      events.push(`start:${name}:${holder}`)
    }),
    markFinish: jest.fn(async (name: string, _at: Date, ok: boolean, error: string | null) => {
      if (opts.failFinish) throw new Error('DB yozolmadi (finish)')
      events.push(`finish:${name}:${ok}:${error ?? ''}`)
    }),
  }
  return { store, events }
}

function runner(isLeader: boolean, store: JobStore) {
  return createEkoJobRunner({
    isLeader: () => isLeader,
    store,
    now: () => new Date('2026-12-22T05:00:00Z'),
    holderId: 'host:123:abcd1234',
    log: jest.fn(),
  })
}

describe('ekoJob — yetakchi tekshiruvi', () => {
  it("yetakchi bo'lmasa fn chaqirilmaydi va hech narsa yozilmaydi", async () => {
    const { store, events } = makeStore()
    const fn = jest.fn(async () => undefined)

    await runner(false, store)('debt-levels', fn)()

    expect(fn).not.toHaveBeenCalled()
    expect(store.markStart).not.toHaveBeenCalled()
    expect(store.markFinish).not.toHaveBeenCalled()
    expect(events).toEqual([])
  })

  it("yetakchi bo'lsa: boshlanish → fn → tugash (ok) tartibida yoziladi", async () => {
    const { store, events } = makeStore()
    const order: string[] = []
    const fn = jest.fn(async () => {
      order.push('fn')
    })
    const origStart = store.markStart
    store.markStart = jest.fn(async (...a: Parameters<JobStore['markStart']>) => {
      order.push('start')
      return origStart(...a)
    })
    const origFinish = store.markFinish
    store.markFinish = jest.fn(async (...a: Parameters<JobStore['markFinish']>) => {
      order.push('finish')
      return origFinish(...a)
    })

    await runner(true, store)('auto-sms', fn)()

    expect(order).toEqual(['start', 'fn', 'finish'])
    expect(events).toEqual(['start:auto-sms:host:123:abcd1234', 'finish:auto-sms:true:'])
  })

  it('cron callback argumentlarini (node-cron kontekstini) e\'tiborsiz qoldiradi', async () => {
    const { store } = makeStore()
    const fn = jest.fn(async () => undefined)
    const cb = runner(true, store)('plan-morning', fn) as unknown as (ctx: unknown) => Promise<void>
    await cb({ dateLocalIso: 'x' })
    expect(fn).toHaveBeenCalledWith()
  })
})

describe('ekoJob — xatolar', () => {
  it("xato yutiladi (throw qilmaydi) va lastOk = false, xato matni yoziladi", async () => {
    const { store, events } = makeStore()
    const fn = jest.fn(async () => {
      throw new Error('hisob portladi')
    })

    await expect(runner(true, store)('charges-daily', fn)()).resolves.toBeUndefined()

    expect(events[1]).toBe('finish:charges-daily:false:hisob portladi')
  })

  it("sinxron throw qilgan fn ham yutiladi", async () => {
    const { store, events } = makeStore()
    const fn = jest.fn(() => {
      throw new TypeError('sinxron xato')
    })

    await expect(runner(true, store)('churn-weekly', fn)()).resolves.toBeUndefined()
    expect(events[1]).toBe('finish:churn-weekly:false:TypeError: sinxron xato')
  })

  it("store (DB) yozolmasa ham fn baribir ishlaydi va throw bo'lmaydi", async () => {
    const { store } = makeStore({ failStart: true, failFinish: true })
    const fn = jest.fn(async () => undefined)

    await expect(runner(true, store)('integrity', fn)()).resolves.toBeUndefined()
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it("xato matniga ism/telefon sizib chiqmaydi: uzun raqamlar niqoblanadi", async () => {
    const { store, events } = makeStore()
    const fn = jest.fn(async () => {
      throw new Error('SMS yuborilmadi: 998901234567 raqamiga')
    })

    await runner(true, store)('auto-sms', fn)()
    expect(events[1]).not.toMatch(/\d{7,}/)
    expect(events[1]).toContain('#')
  })
})

describe('safeErrorText', () => {
  it("faqat birinchi bo'sh bo'lmagan qatorni oladi", () => {
    expect(safeErrorText(new Error('\n\nbirinchi\nikkinchi qator'))).toBe('birinchi')
  })

  it("7 va undan uzun raqamlar qatorini '#' ga almashtiradi, qisqasini qoldiradi", () => {
    expect(safeErrorText(new Error('STIR 305123456 va 12345 topilmadi'))).toBe('STIR # va 12345 topilmadi')
    expect(safeErrorText(new Error('kod 123456'))).toBe('kod 123456')
  })

  it("kod yoki nom prefiksi: Prisma kodi, TypeError; oddiy Error — prefikssiz", () => {
    expect(safeErrorText(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }))).toBe(
      'P2002: Unique constraint failed',
    )
    expect(safeErrorText(new TypeError('x is not a function'))).toBe('TypeError: x is not a function')
    expect(safeErrorText(new Error('oddiy'))).toBe('oddiy')
  })

  it("500 belgidan uzun bo'lmaydi", () => {
    const text = safeErrorText(new Error('a'.repeat(2000)))
    expect(text.length).toBeLessThanOrEqual(500)
  })

  it("Error bo'lmagan qiymatlar: satr, null, obyekt", () => {
    expect(safeErrorText('oddiy matn 99999999')).toBe('oddiy matn #')
    expect(safeErrorText(null)).toBe("Noma'lum xato")
    expect(safeErrorText({ a: 1 })).toBe("Noma'lum xato")
    expect(safeErrorText(undefined)).toBe("Noma'lum xato")
  })

  it("bo'sh xabarli Error ham matn qaytaradi", () => {
    expect(safeErrorText(new Error(''))).toBe("Noma'lum xato")
  })
})

describe('jobHealth', () => {
  const now = new Date('2026-12-22T12:00:00Z')
  const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000)
  const daily = { cadenceHours: 26 }

  function row(p: Partial<JobRow>): JobRow {
    return {
      lastStartedAt: null,
      lastFinishedAt: null,
      lastOk: null,
      lastError: null,
      lastHolder: null,
      runs: 0,
      ...p,
    }
  }

  it("qator yo'q yoki hech ishlamagan — 'never' (kulrang, xato emas)", () => {
    expect(jobHealth(null, daily, now)).toBe('never')
    expect(jobHealth(row({}), daily, now)).toBe('never')
  })

  it("yaqinda muvaffaqiyatli tugagan — 'ok'", () => {
    const r = row({ lastStartedAt: hoursAgo(3), lastFinishedAt: hoursAgo(3), lastOk: true, runs: 4 })
    expect(jobHealth(r, daily, now)).toBe('ok')
  })

  it("oxirgi ishga tushish xato bilan tugagan — 'failed'", () => {
    const r = row({ lastStartedAt: hoursAgo(1), lastFinishedAt: hoursAgo(1), lastOk: false, lastError: 'x' })
    expect(jobHealth(r, daily, now)).toBe('failed')
  })

  it("kunlik ish: 25 soat oldin — 'ok', 27 soat oldin — 'stale'", () => {
    const fresh = row({ lastStartedAt: hoursAgo(25), lastFinishedAt: hoursAgo(25), lastOk: true })
    const old = row({ lastStartedAt: hoursAgo(27), lastFinishedAt: hoursAgo(27), lastOk: true })
    expect(jobHealth(fresh, daily, now)).toBe('ok')
    expect(jobHealth(old, daily, now)).toBe('stale')
  })

  it("oyiga bir marta ishlaydigan ish: 20 kun — 'ok', 33 kun — 'stale' (kunlik qoida unga qo'llanmaydi)", () => {
    const monthly = { cadenceHours: 768 }
    const d20 = row({ lastStartedAt: hoursAgo(20 * 24), lastFinishedAt: hoursAgo(20 * 24), lastOk: true })
    const d33 = row({ lastStartedAt: hoursAgo(33 * 24), lastFinishedAt: hoursAgo(33 * 24), lastOk: true })
    expect(jobHealth(d20, monthly, now)).toBe('ok')
    expect(jobHealth(d33, monthly, now)).toBe('stale')
  })

  it("'failed' 'stale'dan ustun (eski va xatoli ish qizil)", () => {
    const r = row({ lastStartedAt: hoursAgo(90), lastFinishedAt: hoursAgo(90), lastOk: false })
    expect(jobHealth(r, daily, now)).toBe('failed')
  })

  it("boshlangan, tugamagan, 30 daqiqadan kam — 'running'; undan ko'p — 'stuck'", () => {
    const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000)
    const running = row({ lastStartedAt: minsAgo(5), lastFinishedAt: null, lastOk: null })
    const stuck = row({ lastStartedAt: minsAgo(40), lastFinishedAt: null, lastOk: null })
    expect(jobHealth(running, daily, now)).toBe('running')
    expect(jobHealth(stuck, daily, now)).toBe('stuck')
  })

  it("avvalgi tugash bor, yangi ishga tushish davom etmoqda — 'running' (eski tugash hisobga olinmaydi)", () => {
    const minsAgo = (m: number) => new Date(now.getTime() - m * 60_000)
    const r = row({ lastStartedAt: minsAgo(2), lastFinishedAt: hoursAgo(20), lastOk: true })
    expect(jobHealth(r, daily, now)).toBe('running')
  })
})

describe('EKO_JOBS ro\'yxati va scheduler bilan moslik', () => {
  const EXPECTED = [
    'charges-month-start',
    'charges-daily',
    'debt-levels',
    'auto-sms',
    'escalations',
    'robot-triage',
    'debt-reminders',
    'churn-weekly',
    'manager-digest',
    'plan-evening',
    'plan-morning',
    'integrity',
  ]

  it('12 ta ish, nomlar takrorlanmaydi va rejadagi nomlar bilan bir xil', () => {
    const names = EKO_JOBS.map(j => j.name)
    expect(new Set(names).size).toBe(names.length)
    expect([...names].sort()).toEqual([...EXPECTED].sort())
  })

  it("har bir ishning o'zbekcha nomi va musbat davri bor", () => {
    for (const j of EKO_JOBS) {
      expect(j.label.length).toBeGreaterThan(3)
      expect(j.cadenceHours).toBeGreaterThan(0)
    }
  })

  it("scheduler.ts'da har bir ish ekoJob('<nom>', ...) bilan BIR marta o'ralgan", () => {
    const src = fs.readFileSync(path.join(__dirname, '../../../lib/scheduler.ts'), 'utf8')
    for (const name of EXPECTED) {
      const hits = src.match(new RegExp(`ekoJob\\(\\s*'${name}'`, 'g')) || []
      expect({ name, count: hits.length }).toEqual({ name, count: 1 })
    }
  })
})
