/**
 * EkoHisob cron o'rami.
 *
 * `ekoJob(nom, fn)` — `cron.schedule` uchun callback qaytaradi:
 *  - jarayon yetakchi bo'lmasa JIM qaytadi (cluster'da bitta jarayon ishlaydi — leaderLease.ts);
 *  - boshlanish/tugash/xatoni `ekohisob_job_status`ga yozadi ("Tizim holati" sahifasi shuni ko'rsatadi);
 *  - hech qachon throw qilmaydi; holatni yozib bo'lmasa ham `fn` baribir ishlaydi.
 *
 * Xato matni (`lastError`) ≤ 500 belgi, faqat birinchi qator, 7+ raqamli ketma-ketlik '#'ga almashadi —
 * ism/telefon/STIR bazaga yoki jurnalga tushmasin.
 */
import { ekoHolderId, isEkoLeader } from './leaderLease'

// ───────────────────────────── Ishlar ro'yxati ─────────────────────────────

export interface EkoJobDef {
  /** `scheduler.ts`dagi `ekoJob('<nom>', ...)` bilan bir xil. */
  name: string
  label: string
  /** Eng uzun normal oraliq (soat), ustiga zaxira bilan. Undan uzoq ishlamasa — "kechikkan". */
  cadenceHours: number
}

export const EKO_JOBS: EkoJobDef[] = [
  { name: 'charges-month-start', label: 'Oylik hisob (oyning 1-kuni)', cadenceHours: 768 }, // 32 kun
  { name: 'charges-daily', label: 'Kunlik hisob tekshiruvi', cadenceHours: 26 },
  { name: 'debt-levels', label: 'Qarz darajalarini yangilash', cadenceHours: 26 },
  { name: 'auto-sms', label: 'Avtomatik SMS eslatma', cadenceHours: 26 },
  { name: 'escalations', label: 'Eskalatsiya choralari', cadenceHours: 26 },
  { name: 'robot-triage', label: 'Robot topshiriqlari', cadenceHours: 26 },
  { name: 'debt-reminders', label: 'Qarz eslatmalari (haftalik)', cadenceHours: 192 }, // 8 kun
  { name: 'churn-weekly', label: "Mijoz ketish xavfi (haftalik)", cadenceHours: 192 },
  { name: 'manager-digest', label: 'Boshliqqa kunlik xulosa', cadenceHours: 50 }, // yakshanba tushib qoladi
  { name: 'plan-evening', label: 'Kechki reja eslatmasi', cadenceHours: 26 },
  { name: 'plan-morning', label: 'Ertalabki reja eslatmasi', cadenceHours: 26 },
  { name: 'integrity', label: 'Pul yaxlitligi tekshiruvi', cadenceHours: 26 },
]

// ───────────────────────────── Xato matni ─────────────────────────────

const MAX_ERROR_LEN = 500

/** Xatoning xavfsiz qisqa matni: kod/nom + birinchi qator, uzun raqamlarsiz, ≤ 500 belgi. */
export function safeErrorText(e: unknown): string {
  let prefix = ''
  let message = ''
  if (e instanceof Error) {
    const code = (e as { code?: unknown }).code
    if (typeof code === 'string' && code) prefix = code
    else if (e.name && e.name !== 'Error') prefix = e.name
    message = e.message
  } else if (typeof e === 'string') {
    message = e
  }
  const line = message.split(/\r?\n/).map(s => s.trim()).find(s => s.length > 0) ?? ''
  const joined = prefix && line ? `${prefix}: ${line}` : prefix || line
  if (!joined) return "Noma'lum xato"
  return joined.replace(/\d{7,}/g, '#').slice(0, MAX_ERROR_LEN)
}

/** Stek boshi (faqat fayl yo'li va qator — ma'lumot yo'q): jurnalda xato joyini topish uchun. */
function stackHead(e: unknown): string {
  if (!(e instanceof Error) || !e.stack) return ''
  const frames = e.stack
    .split('\n')
    .filter(l => l.trimStart().startsWith('at '))
    .slice(0, 5)
  return frames.length ? `\n${frames.join('\n')}` : ''
}

// ───────────────────────────── Ish sog'lig'i ─────────────────────────────

export interface JobRow {
  lastStartedAt: Date | null
  lastFinishedAt: Date | null
  lastOk: boolean | null
  lastError: string | null
  lastHolder: string | null
  runs: number
}

/**
 * never   — hali bir marta ham ishlamagan (kulrang, xato EMAS: yangi ish yoki yangi deploy)
 * running — hozir ishlayapti (< 30 daqiqa)
 * stuck   — boshlangan, lekin 30 daqiqadan beri tugamagan (jarayon o'lgan bo'lishi mumkin)
 * failed  — oxirgi ishga tushish xato bilan tugagan
 * stale   — oxirgi muvaffaqiyatdan beri o'z davridan (cadenceHours) ko'proq vaqt o'tgan
 * ok      — hammasi joyida
 */
export type JobHealth = 'never' | 'running' | 'stuck' | 'failed' | 'stale' | 'ok'

const STUCK_AFTER_MS = 30 * 60_000

export function jobHealth(row: JobRow | null, def: { cadenceHours: number }, now: Date): JobHealth {
  if (!row || !row.lastStartedAt) return 'never'
  const t = now.getTime()
  const started = row.lastStartedAt.getTime()
  const finished = row.lastFinishedAt ? row.lastFinishedAt.getTime() : null
  if (finished === null || finished < started) {
    return t - started > STUCK_AFTER_MS ? 'stuck' : 'running'
  }
  if (row.lastOk === false) return 'failed'
  if (t - finished > def.cadenceHours * 3_600_000) return 'stale'
  return 'ok'
}

// ───────────────────────────── O'ram ─────────────────────────────

export interface JobStore {
  markStart(name: string, at: Date, holderId: string): Promise<void>
  markFinish(name: string, at: Date, ok: boolean, error: string | null): Promise<void>
}

export interface EkoJobRunnerDeps {
  isLeader: () => boolean
  store: JobStore
  now: () => Date
  holderId: string
  log?: (message: string) => void
}

export function createEkoJobRunner(deps: EkoJobRunnerDeps) {
  const log = deps.log ?? ((m: string) => console.error(m))

  return function ekoJob(name: string, fn: () => unknown): () => Promise<void> {
    return async () => {
      try {
        if (!deps.isLeader()) return

        try {
          await deps.store.markStart(name, deps.now(), deps.holderId)
        } catch (e) {
          log(`[EkoJob:${name}] holatni yozib bo'lmadi (boshlanish): ${safeErrorText(e)}`)
        }

        let ok = true
        let error: string | null = null
        try {
          await fn()
        } catch (e) {
          ok = false
          error = safeErrorText(e)
          log(`[EkoJob:${name}] xato: ${error}${stackHead(e)}`)
        }

        try {
          await deps.store.markFinish(name, deps.now(), ok, error)
        } catch (e) {
          log(`[EkoJob:${name}] holatni yozib bo'lmadi (tugash): ${safeErrorText(e)}`)
        }
      } catch (e) {
        // Bu yerga tushmasligi kerak; baribir cron'ni yiqitmaymiz.
        log(`[EkoJob:${name}] kutilmagan xato: ${safeErrorText(e)}`)
      }
    }
  }
}

/** Prisma LAZY — test import qilganda PrismaClient yaratilmasin. */
const prismaJobStore: JobStore = {
  async markStart(name, at, holderId) {
    const { prisma } = await import('../../../lib/prisma')
    await prisma.ekoHisobJobStatus.upsert({
      where: { name },
      create: { name, lastStartedAt: at, lastHolder: holderId, runs: 1 },
      update: { lastStartedAt: at, lastHolder: holderId, runs: { increment: 1 } },
    })
  },
  async markFinish(name, at, ok, error) {
    const { prisma } = await import('../../../lib/prisma')
    await prisma.ekoHisobJobStatus.upsert({
      where: { name },
      create: { name, lastFinishedAt: at, lastOk: ok, lastError: error, runs: 1 },
      update: { lastFinishedAt: at, lastOk: ok, lastError: error },
    })
  },
}

/** `cron.schedule(ifoda, ekoJob('nom', async () => { ... }), { timezone })` */
export const ekoJob = createEkoJobRunner({
  isLeader: () => isEkoLeader(),
  store: prismaJobStore,
  now: () => new Date(),
  holderId: ekoHolderId(),
})

/** "Tizim holati" sahifasi uchun: barcha ishlarning joriy holati. */
export async function readEkoJobStatuses(): Promise<
  Array<{ def: EkoJobDef; row: JobRow | null; health: JobHealth }>
> {
  const { prisma } = await import('../../../lib/prisma')
  const rows = await prisma.ekoHisobJobStatus.findMany()
  const byName = new Map(rows.map(r => [r.name, r as JobRow & { name: string }]))
  const now = new Date()
  return EKO_JOBS.map(def => {
    const row = byName.get(def.name) ?? null
    return { def, row, health: jobHealth(row, def, now) }
  })
}
