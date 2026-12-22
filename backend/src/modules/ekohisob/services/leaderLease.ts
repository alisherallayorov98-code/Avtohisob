/**
 * EkoHisob yetakchi ijarasi (leader lease).
 *
 * MUAMMO: production'da PM2 `instances: 'max'` (cluster). `startScheduler()` va Telegram botlar HAR jarayonda
 * ishga tushadi — N jarayon bo'lsa har cron N marta (SMS ham N marta!), har bot N ta polling (Telegram 409).
 *
 * YECHIM: bitta DB qatori — "ijara". Faqat ijara egasi (yetakchi) EkoHisob cron'larini ishlatadi va botni
 * pollingga qo'yadi. Egasi o'lsa, muddat tugagach (≤ 90 s) boshqa jarayon egallaydi.
 *
 *  - Ijara SQL'i BITTA atomik so'rov, muddat DB soati (now()) bilan — jarayonlar soatiga bog'liq emas.
 *  - `pg_try_advisory_lock` ISHLATILMAYDI: u sessiyaga bog'liq, Prisma esa ulanish pulidan foydalanadi.
 *  - Bu fayl hech qachon throw qilmaydi; xato minutiga ko'pi bilan bir marta `console.error`.
 *  - Favqulodda tugma: `EKO_LEADER_FORCE=1` — ijara tekshirilmaydi, jarayon har doim "yetakchi" (eski xatti-harakat).
 *    Ijara jadvali/DB nosoz bo'lib cron'lar butunlay to'xtab qolsa, egasi shuni `.env`ga qo'yib qayta ishga tushiradi.
 *
 * Sof yadro `createLeaderLease` — `exec` va `now` in'eksiya qilinadi (DB'siz test). Prisma LAZY yuklanadi.
 */
import os from 'os'
import { randomUUID } from 'crypto'
import { Prisma } from '@prisma/client'

export interface LeaseExec {
  /** Ijarani olish/yangilash. Qator qaytsa — shu `holderId`, aks holda (boshqa egasi bor) `null`. */
  acquire(name: string, holderId: string, ttlSec: number): Promise<string | null>
  /** Faqat o'zining ijarasini bo'shatadi. */
  release(name: string, holderId: string): Promise<void>
}

export type LeaseListener = () => void | Promise<void>

export interface LeaderLeaseOptions {
  name: string
  holderId: string
  exec: LeaseExec
  /** Hozirgi vaqt (ms). Test uchun in'eksiya qilinadi. */
  now: () => number
  /** Yangilash oralig'i (standart 30 s). */
  intervalMs: number
  /** Ijara muddati (standart 90 s). */
  ttlMs: number
  /** Bitta so'rov uchun chegara (standart: min(10 s, interval)). Undan oshsa — DB xatosi hisoblanadi. */
  timeoutMs?: number
  /** Xato jurnali; minutiga ko'pi bilan bir marta chaqiriladi. */
  log?: (message: string) => void
  /** Yetakchilik o'zgarishi haqidagi ma'lumot (kamdan-kam). */
  info?: (message: string) => void
}

export interface LeaderLease {
  /** Bir urinish: ijarani olish/yangilash. Hech qachon throw qilmaydi; ustma-ust tushmaydi. */
  tick(): Promise<void>
  /** Yetakchimi? Tick to'xtab qolsa ham o'zi eskiradi (oxirgi muvaffaqiyatdan (ttl − interval) o'tsa — false). */
  isLeader(): boolean
  /**
   * Yetakchilik boshlanganda `start` HAR DAVRDA BIR marta, yo'qotilganda `stop` chaqiriladi.
   * Allaqachon yetakchi bo'lsa — `start` darhol. Qaytgan funksiya obunani bekor qiladi.
   */
  onLeadership(start: LeaseListener, stop: LeaseListener): () => void
  /** Darhol bir urinish, so'ng har `intervalMs`da. Idempotent. Taymer jarayonni ushlab turmaydi (unref). */
  start(): void
  /** Taymerni to'xtatadi, tinglovchilarga `stop` beradi, ijarani bo'shatadi (≤ 2 s, xato yutiladi). */
  shutdown(): Promise<void>
}

const LOG_EVERY_MS = 60_000
const RELEASE_TIMEOUT_MS = 2_000

function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${what}: ${ms} ms ichida javob bermadi`)), ms)
    if (typeof timer.unref === 'function') timer.unref() // kutilayotgan timeout jarayon chiqishini ushlab turmasin
    p.then(
      v => {
        clearTimeout(timer)
        resolve(v)
      },
      e => {
        clearTimeout(timer)
        reject(e)
      },
    )
  })
}

/** Xato matni — faqat birinchi qator, uzun raqamlarsiz (jurnalga ism/telefon tushmasin). */
function brief(e: unknown): string {
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  const line = msg.split(/\r?\n/).map(s => s.trim()).find(s => s.length > 0) ?? "noma'lum xato"
  return line.replace(/\d{7,}/g, '#').slice(0, 200)
}

interface Listener {
  start: LeaseListener
  stop: LeaseListener
  active: boolean
}

export function createLeaderLease(opts: LeaderLeaseOptions): LeaderLease {
  const { name, holderId, exec, now, intervalMs, ttlMs } = opts
  const timeoutMs = opts.timeoutMs ?? Math.min(10_000, intervalMs)
  // Shu muddatdan uzoq vaqt DB javobisiz qolsak — to'xtaymiz: boshqa jarayon ijarani (ttl) dan keyin egallashi
  // mumkin, shuning uchun bir interval oldin to'xtash — ikki yetakchi bir vaqtda bo'lib qolmasligi uchun zaxira.
  const staleMs = Math.max(ttlMs - intervalMs, 0)
  const ttlSec = ttlMs / 1000
  const logFn = opts.log ?? ((m: string) => console.error(m))
  const infoFn = opts.info ?? ((m: string) => console.log(m))

  let leader = false
  let lastOkAt = 0
  let holdsMaybe = false // DBda ijara bizniki bo'lishi mumkin (shutdown'da bo'shatamiz)
  let lastLogAt: number | null = null
  let inflight: Promise<void> | null = null
  let timer: ReturnType<typeof setInterval> | null = null
  let stopped = false
  const listeners: Listener[] = []

  function logThrottled(message: string): void {
    try {
      const t = now()
      if (lastLogAt !== null && t - lastLogAt < LOG_EVERY_MS) return
      lastLogAt = t
      logFn(message)
    } catch {
      /* jurnal yozolmasa ham ijarani buzmaymiz */
    }
  }

  function info(message: string): void {
    try {
      infoFn(message)
    } catch {
      /* e'tiborsiz */
    }
  }

  function invoke(l: Listener, kind: 'start' | 'stop'): void {
    try {
      const r = l[kind]()
      if (r && typeof (r as Promise<void>).then === 'function') {
        ;(r as Promise<void>).then(undefined, e => logThrottled(`[EkoLease] ${kind} tinglovchisi xatosi: ${brief(e)}`))
      }
    } catch (e) {
      logThrottled(`[EkoLease] ${kind} tinglovchisi xatosi: ${brief(e)}`)
    }
  }

  function becomeLeader(): void {
    if (!leader) {
      leader = true
      info(`[EkoLease] "${name}" ijarasi olindi (${holderId}) — cron va botlar shu jarayonda ishlaydi`)
    }
    for (const l of [...listeners]) {
      if (!l.active) {
        l.active = true
        invoke(l, 'start')
      }
    }
  }

  function loseLeadership(reason: string): void {
    if (leader) {
      leader = false
      info(`[EkoLease] "${name}" yetakchiligi yo'qotildi (${holderId}): ${reason}`)
    }
    for (const l of [...listeners]) {
      if (l.active) {
        l.active = false
        invoke(l, 'stop')
      }
    }
  }

  async function safeRelease(): Promise<void> {
    try {
      await withTimeout(
        Promise.resolve().then(() => exec.release(name, holderId)),
        RELEASE_TIMEOUT_MS,
        "ijarani bo'shatish",
      )
      holdsMaybe = false
    } catch (e) {
      logThrottled(`[EkoLease] ijarani bo'shatib bo'lmadi: ${brief(e)}`)
    }
  }

  async function runTick(): Promise<void> {
    const t0 = now()
    let result: string | null = null
    let failed = false
    try {
      result = await withTimeout(
        Promise.resolve().then(() => exec.acquire(name, holderId, ttlSec)),
        timeoutMs,
        'ijara so\'rovi',
      )
    } catch (e) {
      failed = true
      logThrottled(`[EkoLease] ijarani yangilab bo'lmadi: ${brief(e)}`)
    }

    if (stopped) {
      // shutdown paytida tick yakunlandi — qo'lga kiritilgan bo'lsa, darhol qaytaramiz
      if (!failed && result === holderId) await safeRelease()
      return
    }

    if (!failed) {
      if (result === holderId) {
        holdsMaybe = true
        lastOkAt = t0 // so'rov yuborilgan lahza — konservativ (DB muddati bundan kech tugamaydi)
        becomeLeader()
      } else {
        holdsMaybe = false
        loseLeadership('ijara boshqa jarayonda')
      }
    } else if (leader && now() - lastOkAt >= staleMs) {
      loseLeadership("DB bilan aloqa uzoq vaqt yo'q")
    }
  }

  function tick(): Promise<void> {
    if (inflight) return inflight
    const p: Promise<void> = runTick()
      .catch(e => logThrottled(`[EkoLease] kutilmagan xato: ${brief(e)}`))
      .finally(() => {
        if (inflight === p) inflight = null
      })
    inflight = p
    return p
  }

  function isLeader(): boolean {
    return leader && now() - lastOkAt < staleMs
  }

  function onLeadership(start: LeaseListener, stop: LeaseListener): () => void {
    const l: Listener = { start, stop, active: false }
    listeners.push(l)
    if (isLeader()) {
      l.active = true
      invoke(l, 'start')
    }
    return () => {
      const i = listeners.indexOf(l)
      if (i >= 0) listeners.splice(i, 1)
    }
  }

  function start(): void {
    if (timer || stopped) return
    void tick()
    timer = setInterval(() => {
      void tick()
    }, intervalMs)
    if (typeof timer.unref === 'function') timer.unref()
  }

  async function shutdown(): Promise<void> {
    stopped = true
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    // Avval tinglovchilar (polling to'xtaydi), keyin ijara bo'shaydi — yangi yetakchi bilan Telegram 409 bo'lmasin.
    loseLeadership("jarayon to'xtatilmoqda")
    if (holdsMaybe) await safeRelease()
  }

  return { tick, isLeader, onLeadership, start, shutdown }
}

// ───────────────────────────── Standart nusxa (jarayon uchun bitta) ─────────────────────────────

export const EKO_LEASE_NAME = 'ekohisob-main'
const DEFAULT_INTERVAL_MS = 30_000
const DEFAULT_TTL_MS = 90_000
const HOLDER_ID = `${os.hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`

/**
 * Haqiqiy SQL ijrochisi. Prisma LAZY — test import qilganda PrismaClient yaratilmasin.
 * Eksport qilingan: SQL'ni haqiqiy Postgres'da (scratch baza) sinash uchun.
 */
export const prismaLeaseExec: LeaseExec = {
  async acquire(name, holderId, ttlSec) {
    const { prisma } = await import('../../../lib/prisma')
    const rows = await prisma.$queryRaw<Array<{ holderId: string }>>(Prisma.sql`
      INSERT INTO "ekohisob_leader_leases" ("name", "holderId", "expiresAt", "updatedAt")
      VALUES (${name}, ${holderId}, now() + make_interval(secs => ${ttlSec}::double precision), now())
      ON CONFLICT ("name") DO UPDATE
         SET "holderId" = EXCLUDED."holderId", "expiresAt" = EXCLUDED."expiresAt", "updatedAt" = now()
       WHERE "ekohisob_leader_leases"."holderId" = EXCLUDED."holderId"
          OR "ekohisob_leader_leases"."expiresAt" < now()
      RETURNING "holderId"
    `)
    return rows.length > 0 ? rows[0].holderId : null
  },
  async release(name, holderId) {
    const { prisma } = await import('../../../lib/prisma')
    await prisma.$executeRaw(Prisma.sql`
      DELETE FROM "ekohisob_leader_leases" WHERE "name" = ${name} AND "holderId" = ${holderId}
    `)
  },
}

let defaultLease: LeaderLease | null = null
let signalsHooked = false
let forceWarned = false

function isForced(): boolean {
  return process.env.EKO_LEADER_FORCE === '1'
}

function warnForce(): void {
  if (forceWarned) return
  forceWarned = true
  console.warn(
    "[EkoLease] EKO_LEADER_FORCE=1 — yetakchi ijarasi O'CHIRILGAN: bu jarayon har doim yetakchi. " +
      "PM2 cluster'da bir nechta jarayon bo'lsa cron va botlar takrorlanadi. Muammo hal bo'lgach olib tashlang.",
  )
}

function getDefaultLease(): LeaderLease {
  if (!defaultLease) {
    defaultLease = createLeaderLease({
      name: EKO_LEASE_NAME,
      holderId: HOLDER_ID,
      exec: prismaLeaseExec,
      now: () => Date.now(),
      intervalMs: DEFAULT_INTERVAL_MS,
      ttlMs: DEFAULT_TTL_MS,
    })
  }
  return defaultLease
}

/** `process`ning faqat `exit` qismi — testda soxta obyekt beriladi. */
export interface ExitTarget {
  exit: (code?: number) => never
}

/**
 * `target.exit`ni `pending` tugaguncha (ko'pi bilan `maxWaitMs`) kechiktiradi, so'ng ASL `exit`ni SO'RALGAN kod bilan
 * chaqiradi (birinchi so'ralgan kod saqlanadi). Nima uchun kerak: server.ts'ning shutdown'i
 * `server.close → prisma.$disconnect() → process.exit(0)` — band bo'lmagan serverda bu bir necha ms, ijara DELETE'i esa
 * (dinamik import va Prisma qatlamlari ortida) undan kech qoladi: jarayon ijarani bo'shatmay chiqib ketar va yangi
 * jarayon 90 s dan ortiq kutardi (haqiqiy ikki jarayon bilan sinab topilgan). `exit`ga hech kim murojaat qilmasa, hech
 * narsa o'zgarmaydi: `exit` shunchaki asl holiga qaytadi.
 */
export function holdExitUntil(target: ExitTarget, pending: Promise<unknown>, maxWaitMs: number): void {
  const realExit = target.exit
  let requested = false
  let code: number | undefined
  let done = false

  const timer = setTimeout(() => finish(), maxWaitMs)
  if (typeof timer.unref === 'function') timer.unref() // exit so'ralmasa, taymer jarayon chiqishini ushlab turmasin

  function finish(): void {
    if (done) return
    done = true
    clearTimeout(timer)
    target.exit = realExit
    if (requested) realExit.call(target, code)
  }

  target.exit = ((c?: number) => {
    if (!requested) {
      requested = true
      code = c
      if (typeof timer.ref === 'function') timer.ref() // exit kutilmoqda — chegara taymeri jarayonni ushlab tursin
    }
    return undefined as never
  }) as ExitTarget['exit']

  pending.then(finish, finish)
}

function hookSignals(): void {
  if (signalsHooked) return
  signalsHooked = true
  let releasing = false
  // server.ts'ning o'z SIGTERM/SIGINT ishlovchisi bor (jarayonni o'zi tugatadi) — bu yerda process.exit'ni CHAQIRMAYMIZ:
  // faqat ijarani bo'shatamiz va exit'ni shu tugaguncha (≤ 2,5 s) ushlab turamiz (holdExitUntil), shunda yangi jarayon
  // 90 s kutmaydi. Ishlovchi OLDINGA qo'yiladi (prepend): ijara so'rovi server.ts'nikidan oldin yo'lga chiqsin.
  const release = () => {
    if (releasing || !defaultLease) return
    releasing = true
    const done = defaultLease.shutdown().catch(() => undefined)
    holdExitUntil(process as unknown as ExitTarget, done, RELEASE_TIMEOUT_MS + 500)
  }
  process.prependListener('SIGTERM', release)
  process.prependListener('SIGINT', release)
}

/** Jarayonning ijara identifikatori: `host:pid:tasodifiy8`. Jarayon ichida o'zgarmaydi. */
export function ekoHolderId(): string {
  return HOLDER_ID
}

/** Yetakchi ijarasini ishga tushiradi. Idempotent: qaysi chaqiruvchi birinchi bo'lsa, o'sha boshlaydi. */
export function startEkoLeaderLease(): void {
  if (isForced()) {
    warnForce()
    return
  }
  getDefaultLease().start()
  hookSignals()
}

/** Bu jarayon hozir EkoHisob yetakchisimi (cron/bot ishlatishi mumkinmi). */
export function isEkoLeader(): boolean {
  if (isForced()) return true
  return defaultLease ? defaultLease.isLeader() : false
}

/**
 * Yetakchilik boshlanganda `start` (har davrda bir marta), yo'qotilganda `stop`.
 * Ijara ishga tushirilmagan bo'lsa, shu chaqiruv uni ishga tushiradi.
 */
export function onEkoLeadership(start: LeaseListener, stop: LeaseListener): () => void {
  if (isForced()) {
    warnForce()
    try {
      const r = start()
      if (r && typeof (r as Promise<void>).then === 'function') {
        ;(r as Promise<void>).then(undefined, e => console.error(`[EkoLease] start xatosi: ${brief(e)}`))
      }
    } catch (e) {
      console.error(`[EkoLease] start xatosi: ${brief(e)}`)
    }
    return () => undefined
  }
  const off = getDefaultLease().onLeadership(start, stop)
  startEkoLeaderLease()
  return off
}

/** `node-telegram-bot-api` botining polling qismi (testda soxta bot beriladi). */
export interface PollingBot {
  startPolling(): Promise<unknown>
  stopPolling(): Promise<unknown>
}

/**
 * Botni FAQAT yetakchi jarayonda pollingga qo'yadi (cluster'da bir nechta polling = Telegram 409 Conflict).
 * Bot barcha jarayonda `{ polling: false }` bilan yaratiladi (xabar yuborish hamma jarayonda ishlaydi), handler'lar
 * oldindan ulangan bo'lishi kerak. start/stop buyruqlari KETMA-KET bajariladi (to'xtatish tugamay turib qayta
 * boshlanib, ikki so'rov bir vaqtda ketmasin); xato yutiladi va jurnalga yoziladi.
 */
export function pollWhileLeader(
  bot: PollingBot,
  tag: string,
  subscribe: (start: LeaseListener, stop: LeaseListener) => () => void = onEkoLeadership,
): () => void {
  let chain: Promise<void> = Promise.resolve()
  const run = (what: 'start' | 'stop') => {
    chain = chain
      .then(() => (what === 'start' ? bot.startPolling() : bot.stopPolling()))
      .then(
        () => undefined,
        e => {
          console.error(`[${tag}] polling ${what} xatosi: ${brief(e)}`)
        },
      )
  }
  return subscribe(
    () => {
      console.log(`[${tag}] yetakchi jarayon — polling boshlandi`)
      run('start')
    },
    () => {
      console.log(`[${tag}] yetakchilik yo'q — polling to'xtatildi`)
      run('stop')
    },
  )
}

export interface EkoLeaseInfo {
  /** Ijara jadvalida qator bormi va muddati o'tmaganmi (DB soati bilan). */
  active: boolean
  expiresAt: Date | null
  /** Ijara aynan shu jarayonniki. */
  thisProcess: boolean
  /** `host:pid:tag` — status sahifasida faqat pid va qisqa teg ko'rsatiladi. */
  holderId: string | null
  /** EKO_LEADER_FORCE=1 yoqilganmi. */
  forced: boolean
}

/** Ijara holatini DBdan o'qiydi ("Tizim holati" uchun). Xato bo'lsa throw qiladi — chaqiruvchi ushlaydi. */
export async function readEkoLeaseInfo(): Promise<EkoLeaseInfo> {
  const { prisma } = await import('../../../lib/prisma')
  const rows = await prisma.$queryRaw<Array<{ holderId: string; expiresAt: Date; active: boolean }>>(Prisma.sql`
    SELECT "holderId", "expiresAt", ("expiresAt" > now()) AS "active"
      FROM "ekohisob_leader_leases"
     WHERE "name" = ${EKO_LEASE_NAME}
  `)
  const forced = isForced()
  if (rows.length === 0) return { active: false, expiresAt: null, thisProcess: false, holderId: null, forced }
  const r = rows[0]
  return {
    active: Boolean(r.active),
    expiresAt: r.expiresAt,
    thisProcess: r.holderId === HOLDER_ID,
    holderId: r.holderId,
    forced,
  }
}
