/**
 * Yetakchi ijarasi (leaderLease) — sof yadro testlari.
 *
 * DB o'rniga xotiradagi soxta ijara jadvali ishlatiladi; u haqiqiy SQL qoidasini aynan takrorlaydi:
 * "qator yo'q YOKI egasi o'zim YOKI muddati o'tgan bo'lsa — olaman, aks holda yo'q".
 * Soat ham sun'iy: test o'zi "vaqt o'tkazadi".
 */
import { createLeaderLease, type LeaseExec, type LeaderLease } from './leaderLease'
import { ekoHolderId, isEkoLeader, onEkoLeadership, pollWhileLeader, startEkoLeaderLease } from './leaderLease'
import { holdExitUntil, type ExitTarget } from './leaderLease'

const NAME = 'ekohisob-main'
const INTERVAL = 30_000
const TTL = 90_000

interface FakeState {
  row: { holderId: string; expiresAt: number } | null
  down: boolean
  acquireCalls: number
  releaseCalls: number
}

function makeDb(clock: { t: number }) {
  const state: FakeState = { row: null, down: false, acquireCalls: 0, releaseCalls: 0 }
  const exec: LeaseExec = {
    async acquire(_name, holderId, ttlSec) {
      state.acquireCalls++
      if (state.down) throw new Error('connection refused')
      const r = state.row
      if (!r || r.holderId === holderId || r.expiresAt < clock.t) {
        state.row = { holderId, expiresAt: clock.t + ttlSec * 1000 }
        return holderId
      }
      return null
    },
    async release(_name, holderId) {
      state.releaseCalls++
      if (state.down) throw new Error('connection refused')
      if (state.row && state.row.holderId === holderId) state.row = null
    },
  }
  return { state, exec }
}

function make(
  exec: LeaseExec,
  clock: { t: number },
  holderId: string,
  extra: Partial<Parameters<typeof createLeaderLease>[0]> = {},
): { lease: LeaderLease; log: jest.Mock; info: jest.Mock } {
  const log = jest.fn()
  const info = jest.fn()
  const lease = createLeaderLease({
    name: NAME,
    holderId,
    exec,
    now: () => clock.t,
    intervalMs: INTERVAL,
    ttlMs: TTL,
    log,
    info,
    ...extra,
  })
  return { lease, log, info }
}

describe('createLeaderLease — ijarani olish', () => {
  it("bo'sh ijarani oladi va start'ni bir marta chaqiradi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    const start = jest.fn()
    const stop = jest.fn()
    lease.onLeadership(start, stop)

    expect(lease.isLeader()).toBe(false)
    await lease.tick()

    expect(lease.isLeader()).toBe(true)
    expect(db.state.row?.holderId).toBe('A')
    expect(start).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
  })

  it("o'zinikini yangilaydi: yetakchilik saqlanadi, start qayta chaqirilmaydi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    const start = jest.fn()
    lease.onLeadership(start, jest.fn())

    await lease.tick()
    const firstExpiry = db.state.row!.expiresAt
    clock.t += INTERVAL
    await lease.tick()
    clock.t += INTERVAL
    await lease.tick()

    expect(lease.isLeader()).toBe(true)
    expect(db.state.row!.expiresAt).toBeGreaterThan(firstExpiry)
    expect(start).toHaveBeenCalledTimes(1)
  })

  it("amaldagi boshqa egasi bo'lsa olmaydi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const startB = jest.fn()
    b.lease.onLeadership(startB, jest.fn())

    await a.lease.tick()
    clock.t += INTERVAL
    await b.lease.tick()

    expect(a.lease.isLeader()).toBe(true)
    expect(b.lease.isLeader()).toBe(false)
    expect(db.state.row?.holderId).toBe('A')
    expect(startB).not.toHaveBeenCalled()
  })

  it("muddati o'tgach boshqa jarayon egallaydi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const startB = jest.fn()
    b.lease.onLeadership(startB, jest.fn())

    await a.lease.tick() // A: 0..90 s
    clock.t = TTL + 1 // A yangilamadi (jarayoni o'ldi), muddat o'tdi
    await b.lease.tick()

    expect(b.lease.isLeader()).toBe(true)
    expect(db.state.row?.holderId).toBe('B')
    expect(startB).toHaveBeenCalledTimes(1)
  })

  it("muddat chegarasida (expiresAt == hozir) hali band hisoblanadi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')

    await a.lease.tick()
    clock.t = TTL // aynan muddat tugash lahzasi: SQL "expiresAt < now()" — hali o'tmagan
    await b.lease.tick()

    expect(b.lease.isLeader()).toBe(false)
  })
})

describe('createLeaderLease — yetakchilikni yo\'qotish', () => {
  it("yangilash qaytmasa stop chaqiriladi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const stopA = jest.fn()
    a.lease.onLeadership(jest.fn(), stopA)

    await a.lease.tick()
    clock.t = TTL + 1 // A "uxlab qoldi" (masalan, event loop to'xtadi)
    await b.lease.tick() // B ijarani oldi
    await a.lease.tick() // A uyg'onib, yangilamoqchi — rad etildi

    expect(a.lease.isLeader()).toBe(false)
    expect(stopA).toHaveBeenCalledTimes(1)
  })

  it("start har yetakchilik davrida bir marta chaqiriladi (qayta olinganda yana)", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const startA = jest.fn()
    const stopA = jest.fn()
    a.lease.onLeadership(startA, stopA)

    await a.lease.tick()
    clock.t += INTERVAL
    await a.lease.tick()
    clock.t += INTERVAL
    await a.lease.tick()
    expect(startA).toHaveBeenCalledTimes(1)

    clock.t += TTL + 1
    await b.lease.tick() // B egalladi
    await a.lease.tick() // A yo'qotdi
    expect(stopA).toHaveBeenCalledTimes(1)

    clock.t += TTL + 1 // B ham yangilamadi
    await a.lease.tick() // A qaytarib oldi
    expect(a.lease.isLeader()).toBe(true)
    expect(startA).toHaveBeenCalledTimes(2)
  })

  it("kechroq ro'yxatdan o'tgan tinglovchi yetakchi bo'lsa DARHOL start oladi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    await lease.tick()

    const start = jest.fn()
    lease.onLeadership(start, jest.fn())
    expect(start).toHaveBeenCalledTimes(1)
  })

  it("obunani bekor qilgan tinglovchiga endi hodisa kelmaydi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const start = jest.fn()
    const stop = jest.fn()
    const off = a.lease.onLeadership(start, stop)

    await a.lease.tick()
    off()
    clock.t = TTL + 1
    await b.lease.tick()
    await a.lease.tick() // yo'qotadi

    expect(start).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
  })

  it('tinglovchi xatosi (sinxron ham, asinxron ham) ijarani buzmaydi', async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')
    const goodStart = jest.fn()
    a.lease.onLeadership(() => {
      throw new Error('start portladi')
    }, () => Promise.reject(new Error('stop portladi')))
    a.lease.onLeadership(goodStart, jest.fn())

    await expect(a.lease.tick()).resolves.toBeUndefined()
    expect(a.lease.isLeader()).toBe(true)
    expect(goodStart).toHaveBeenCalledTimes(1) // birinchi tinglovchining xatosi ikkinchisiga xalaqit bermaydi
    expect(a.log).toHaveBeenCalled()

    clock.t = TTL + 1
    await b.lease.tick()
    await expect(a.lease.tick()).resolves.toBeUndefined()
    expect(a.lease.isLeader()).toBe(false)
  })
})

describe('createLeaderLease — DB xatosi', () => {
  it("DB xatosi throw qilmaydi; xato jurnalga yoziladi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease, log } = make(db.exec, clock, 'A')
    db.state.down = true

    await expect(lease.tick()).resolves.toBeUndefined()
    expect(lease.isLeader()).toBe(false)
    expect(log).toHaveBeenCalledTimes(1)
  })

  it("xato jurnali minutiga ko'pi bilan bir marta", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease, log } = make(db.exec, clock, 'A')
    db.state.down = true

    for (let i = 0; i < 5; i++) {
      await lease.tick() // t = 0, 30, 60, 90, 120 s
      clock.t += INTERVAL
    }
    // 0 s va 60 s va 120 s'da yozilishi mumkin; 5 ta urinishda 5 ta emas
    expect(log.mock.calls.length).toBeLessThanOrEqual(3)
    expect(log.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it("DB xatosi qisqa bo'lsa yetakchilik saqlanadi; (ttl − interval) dan keyin stop chaqiriladi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    const stop = jest.fn()
    lease.onLeadership(jest.fn(), stop)

    await lease.tick() // t=0: oldi
    db.state.down = true

    clock.t = INTERVAL // 30 s — hali xavfsiz
    await lease.tick()
    expect(lease.isLeader()).toBe(true)
    expect(stop).not.toHaveBeenCalled()

    clock.t = TTL - INTERVAL - 1 // 59.999 s — hali chegaradan o'tmadi
    await lease.tick()
    expect(lease.isLeader()).toBe(true)
    expect(stop).not.toHaveBeenCalled()

    clock.t = TTL - INTERVAL // 60 s — endi to'xtatamiz (boshqa jarayon 90 s da egallashi mumkin)
    await lease.tick()
    expect(lease.isLeader()).toBe(false)
    expect(stop).toHaveBeenCalledTimes(1)
  })

  it("DB tiklangach yetakchilik qayta boshlanadi (start yana bir marta)", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    const start = jest.fn()
    lease.onLeadership(start, jest.fn())

    await lease.tick()
    db.state.down = true
    clock.t = TTL - INTERVAL
    await lease.tick() // to'xtadi
    expect(lease.isLeader()).toBe(false)

    db.state.down = false
    clock.t += INTERVAL
    await lease.tick()
    expect(lease.isLeader()).toBe(true)
    expect(start).toHaveBeenCalledTimes(2)
  })

  it("tiklanishdan oldin qisqa uzilish: xatodan keyin yangilansa yetakchilik DAVOM etadi (start qayta chaqirilmaydi)", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    const start = jest.fn()
    const stop = jest.fn()
    lease.onLeadership(start, stop)

    await lease.tick()
    db.state.down = true
    clock.t = INTERVAL
    await lease.tick() // xato — hali yetakchi
    db.state.down = false
    clock.t = 2 * INTERVAL
    await lease.tick() // yangilandi

    expect(lease.isLeader()).toBe(true)
    expect(start).toHaveBeenCalledTimes(1)
    expect(stop).not.toHaveBeenCalled()
  })

  it("isLeader() tick to'xtab qolsa ham o'zi eskiradi (soat 60 s dan oshsa false)", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    await lease.tick()

    clock.t = TTL - INTERVAL - 1
    expect(lease.isLeader()).toBe(true)
    clock.t = TTL - INTERVAL
    expect(lease.isLeader()).toBe(false)
  })

  it("javob bermay qotib qolgan acquire — xato sifatida hisoblanadi (timeout)", async () => {
    jest.useFakeTimers()
    try {
      const clock = { t: 0 }
      const hanging: LeaseExec = {
        acquire: () => new Promise(() => undefined),
        release: async () => undefined,
      }
      const { lease, log } = make(hanging, clock, 'A', { timeoutMs: 5_000 })

      const p = lease.tick()
      await jest.advanceTimersByTimeAsync(5_000)
      await expect(p).resolves.toBeUndefined()

      expect(lease.isLeader()).toBe(false)
      expect(log).toHaveBeenCalledTimes(1)
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('createLeaderLease — tick, start, shutdown', () => {
  it("bir vaqtda ikkita tick bitta so'rov yuboradi (ustma-ust tushmaydi)", async () => {
    const clock = { t: 0 }
    let resolveAcquire!: (v: string | null) => void
    let calls = 0
    const exec: LeaseExec = {
      acquire: () => {
        calls++
        return new Promise<string | null>(resolve => {
          resolveAcquire = resolve
        })
      },
      release: async () => undefined,
    }
    const { lease } = make(exec, clock, 'A')

    const p1 = lease.tick()
    const p2 = lease.tick()
    await new Promise<void>(resolve => setImmediate(resolve)) // acquire mikrotaskdan keyin chaqiriladi
    resolveAcquire('A')
    await Promise.all([p1, p2])

    expect(calls).toBe(1)
    expect(lease.isLeader()).toBe(true)
  })

  it("start(): darhol bitta urinish, keyin har interval'da; shutdown'dan keyin to'xtaydi", async () => {
    jest.useFakeTimers()
    try {
      const clock = { t: 0 }
      const db = makeDb(clock)
      const { lease } = make(db.exec, clock, 'A')

      lease.start()
      lease.start() // idempotent
      await jest.advanceTimersByTimeAsync(0)
      expect(db.state.acquireCalls).toBe(1)

      clock.t += INTERVAL
      await jest.advanceTimersByTimeAsync(INTERVAL)
      expect(db.state.acquireCalls).toBe(2)

      await lease.shutdown()
      await jest.advanceTimersByTimeAsync(3 * INTERVAL)
      expect(db.state.acquireCalls).toBe(2)
    } finally {
      jest.useRealTimers()
    }
  })

  it("to'xtatishda ijarani bo'shatadi — boshqa jarayon DARHOL olishi mumkin", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')

    await a.lease.tick()
    await a.lease.shutdown()
    expect(db.state.row).toBeNull()
    expect(a.lease.isLeader()).toBe(false)

    await b.lease.tick() // vaqt o'tmadi (t=0) — baribir oladi
    expect(b.lease.isLeader()).toBe(true)
  })

  it("yetakchi bo'lmagan jarayon shutdown'da boshqaning ijarasini bo'shatmaydi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const a = make(db.exec, clock, 'A')
    const b = make(db.exec, clock, 'B')

    await a.lease.tick()
    await b.lease.tick() // B yetakchi emas
    await b.lease.shutdown()

    expect(db.state.row?.holderId).toBe('A')
  })

  it("shutdown: bo'shatish xatosi yutiladi", async () => {
    const clock = { t: 0 }
    const db = makeDb(clock)
    const { lease } = make(db.exec, clock, 'A')
    await lease.tick()
    db.state.down = true

    await expect(lease.shutdown()).resolves.toBeUndefined()
  })

  it("shutdown: bo'shatish qotib qolsa ham ~2 s ichida qaytadi", async () => {
    jest.useFakeTimers()
    try {
      const clock = { t: 0 }
      let calls = 0
      const exec: LeaseExec = {
        acquire: async (_n, h) => h,
        release: () => {
          calls++
          return new Promise<void>(() => undefined)
        },
      }
      const { lease } = make(exec, clock, 'A')
      await lease.tick()

      let done = false
      const p = lease.shutdown().then(() => {
        done = true
      })
      await jest.advanceTimersByTimeAsync(1_900)
      expect(done).toBe(false)
      await jest.advanceTimersByTimeAsync(200)
      await p
      expect(done).toBe(true)
      expect(calls).toBe(1)
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('pollWhileLeader — bot polling faqat yetakchida', () => {
  const flush = () => new Promise<void>(resolve => setImmediate(resolve))

  function harness(bot: { startPolling: () => Promise<unknown>; stopPolling: () => Promise<unknown> }) {
    const fire: { start: () => void | Promise<void>; stop: () => void | Promise<void> } = {
      start: () => undefined,
      stop: () => undefined,
    }
    const unsub = jest.fn()
    pollWhileLeader(bot, 'TestBot', (start, stop) => {
      fire.start = start
      fire.stop = stop
      return unsub
    })
    return { fire, unsub }
  }

  let logSpy: jest.SpyInstance
  let errSpy: jest.SpyInstance
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => undefined)
    errSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })
  afterEach(() => {
    logSpy.mockRestore()
    errSpy.mockRestore()
  })

  it("yetakchilik boshlansa startPolling, yo'qolsa stopPolling chaqiriladi", async () => {
    const calls: string[] = []
    const { fire } = harness({
      startPolling: async () => {
        calls.push('start')
      },
      stopPolling: async () => {
        calls.push('stop')
      },
    })

    expect(calls).toEqual([]) // obuna bo'lgunga qadar polling YO'Q
    fire.start()
    await flush()
    fire.stop()
    await flush()
    expect(calls).toEqual(['start', 'stop'])
  })

  it("buyruqlar ketma-ket: to'xtatish tugamay turib qayta boshlanmaydi", async () => {
    const calls: string[] = []
    let releaseStop!: () => void
    const { fire } = harness({
      startPolling: async () => {
        calls.push('start')
      },
      stopPolling: () =>
        new Promise<void>(resolve => {
          calls.push('stop:boshlandi')
          releaseStop = () => {
            calls.push('stop:tugadi')
            resolve()
          }
        }),
    })

    fire.stop()
    fire.start()
    await flush()
    expect(calls).toEqual(['stop:boshlandi']) // start kutmoqda
    releaseStop()
    await flush()
    expect(calls).toEqual(['stop:boshlandi', 'stop:tugadi', 'start'])
  })

  it("polling xatosi yutiladi va keyingi buyruqlarni to'xtatmaydi", async () => {
    const calls: string[] = []
    const { fire } = harness({
      startPolling: async () => {
        calls.push('start')
        throw new Error('Telegram 409 Conflict')
      },
      stopPolling: async () => {
        calls.push('stop')
      },
    })

    fire.start()
    fire.stop()
    await flush()
    expect(calls).toEqual(['start', 'stop'])
    expect(errSpy).toHaveBeenCalled()
  })

  it("obunani bekor qiluvchi funksiyani qaytaradi", () => {
    const off = jest.fn()
    const result = pollWhileLeader(
      { startPolling: async () => undefined, stopPolling: async () => undefined },
      'TestBot',
      () => off,
    )
    expect(result).toBe(off)
  })
})

describe("holdExitUntil — process.exit ijara bo'shatilguncha kechiktiriladi", () => {
  // Sabab: server.ts `server.close → $disconnect → process.exit(0)` band bo'lmagan serverda bir necha ms'da chiqib ketadi,
  // ijara DELETE'i esa undan kech qoladi (haqiqiy ikki jarayon bilan topilgan) — ijara bo'shamay yangi jarayon 90 s kutardi.
  const flush = () => new Promise<void>(resolve => setImmediate(resolve))

  function fake() {
    const calls: Array<number | undefined> = []
    const real = ((c?: number) => {
      calls.push(c)
      return undefined as never
    }) as ExitTarget['exit']
    const target: ExitTarget = { exit: real }
    return { target, calls, real }
  }

  function deferred() {
    let resolve!: () => void
    let reject!: (e: unknown) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it("bo'shatish tugamaguncha exit o'tmaydi; tugagach ASL exit so'ralgan kod bilan BIR marta chaqiriladi", async () => {
    const { target, calls, real } = fake()
    const d = deferred()
    holdExitUntil(target, d.promise, 2_500)

    target.exit(0) // server.ts: process.exit(0)
    await flush()
    expect(calls).toEqual([]) // ijara hali bo'shamadi — chiqmaymiz

    d.resolve()
    await flush()
    expect(calls).toEqual([0])
    expect(target.exit).toBe(real) // asl funksiya tiklandi
  })

  it("birinchi so'ralgan chiqish kodi saqlanadi; keyingi so'rov uni o'zgartirmaydi", async () => {
    const { target, calls } = fake()
    const d = deferred()
    holdExitUntil(target, d.promise, 2_500)

    target.exit(0)
    target.exit(1)
    d.resolve()
    await flush()
    expect(calls).toEqual([0])
  })

  it("exit kodsiz so'ralsa (process.exitCode ishlatiladi) — kod undefined bilan o'tkaziladi", async () => {
    const { target, calls } = fake()
    const d = deferred()
    holdExitUntil(target, d.promise, 2_500)

    target.exit()
    d.resolve()
    await flush()
    expect(calls).toEqual([undefined])
  })

  it("exit so'ralmasa: faqat asl holat tiklanadi, exit CHAQIRILMAYDI", async () => {
    const { target, calls, real } = fake()
    const d = deferred()
    holdExitUntil(target, d.promise, 2_500)
    expect(target.exit).not.toBe(real) // kutish davrida o'ralgan

    d.resolve()
    await flush()
    expect(calls).toEqual([])
    expect(target.exit).toBe(real)
  })

  it("bo'shatish xato bilan tugasa ham exit o'tkaziladi (jarayon osilib qolmaydi)", async () => {
    const { target, calls } = fake()
    const d = deferred()
    holdExitUntil(target, d.promise, 2_500)

    target.exit(0)
    d.reject(new Error('connection refused'))
    await flush()
    expect(calls).toEqual([0])
  })

  it("bo'shatish qotib qolsa — maxWaitMs dan keyin exit baribir o'tkaziladi", async () => {
    jest.useFakeTimers()
    try {
      const { target, calls } = fake()
      holdExitUntil(target, new Promise<void>(() => undefined), 2_500)

      target.exit(0)
      await jest.advanceTimersByTimeAsync(2_400)
      expect(calls).toEqual([])
      await jest.advanceTimersByTimeAsync(200)
      expect(calls).toEqual([0])
    } finally {
      jest.useRealTimers()
    }
  })
})

describe('standart nusxa va EKO_LEADER_FORCE', () => {
  const OLD = process.env.EKO_LEADER_FORCE
  afterEach(() => {
    if (OLD === undefined) delete process.env.EKO_LEADER_FORCE
    else process.env.EKO_LEADER_FORCE = OLD
  })

  it("holderId: host:pid:8 belgili tasodifiy qism — jarayon ichida o'zgarmaydi", () => {
    const id = ekoHolderId()
    expect(id).toMatch(/:\d+:[0-9a-f]{8}$/)
    expect(id).toContain(`:${process.pid}:`)
    expect(ekoHolderId()).toBe(id)
  })

  it("EKO_LEADER_FORCE=1: har doim yetakchi, DBga umuman tegmaydi, start darhol chaqiriladi", () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    process.env.EKO_LEADER_FORCE = '1'
    const start = jest.fn()
    const stop = jest.fn()

    try {
      startEkoLeaderLease() // sinxron, hech narsa ishga tushirmaydi (taymer/DB yo'q)
      expect(isEkoLeader()).toBe(true)
      const off = onEkoLeadership(start, stop)
      expect(start).toHaveBeenCalledTimes(1)
      off()
      expect(stop).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalled() // ogohlantirish bir marta chiqadi
    } finally {
      warn.mockRestore()
    }
  })

  it("EKO_LEADER_FORCE yo'q bo'lsa va ijara hali ishga tushmagan bo'lsa — yetakchi emas", () => {
    delete process.env.EKO_LEADER_FORCE
    expect(isEkoLeader()).toBe(false)
  })
})
