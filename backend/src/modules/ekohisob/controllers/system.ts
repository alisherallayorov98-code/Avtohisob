// "Tizim holati" va pul yaxlitligi tekshiruvi — FAQAT admin (routes/index.ts `/system`).
//
// QOIDALAR:
//  - Kalitlar, parollar, tokenlar HECH QACHON qaytarilmaydi: faqat mantiqiy qiymat ("bor"/"yo'q"), vaqt va son.
//  - Yetakchi jarayon faqat `pid · qisqa teg` ko'rinishida (server nomi yashiriladi).
//  - Tekshiruv natijasi faqat admin o'z korxonasi bo'yicha ko'radi va ishga tushiradi (orgId tokendan).
//  - Tashkilot nomi javobga so'rov paytida qo'shiladi, bazada saqlanmaydi.
//  - Hisoblash/qaror qoidalari `lib/systemStatus.ts` va `lib/integrity.ts` da (sof, testlangan).

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { opsAlertStatus } from '../../../lib/opsAlert'
import { getEkoBotUsername, getEkoFieldBot } from '../../../services/ekoFieldBot'
import { EkoRequest } from '../middleware/ekoAuth'
import { logEkoAudit } from '../lib/ekoAudit'
import {
  ALL_CHECKS, CHECK_LABELS, CHECK_SEVERITY, type IntegrityFinding, type IntegrityRunStatus,
} from '../lib/integrity'
import { MemCounter } from '../lib/memLimiter'
import { isInsecureSoliqUrl } from '../lib/soliqNormalize'
import {
  buildConfigRows, buildIntegrityRow, buildLeaderRow, integrityTotals, jobLevel, jobValueAndTodo,
  manualRunWaitSec, nextManualRunAt, normalizeCounts, shortHolder,
  type ConfigFacts, type StatusRow,
} from '../lib/systemStatus'
import { ekoWebAppUrl } from '../lib/webAppUrl'
import { safeErrorText, readEkoJobStatuses } from '../services/ekoJobs'
import { getLastIntegrityRun, runIntegrityForOrg } from '../services/integrityService'
import { readEkoLeaseInfo } from '../services/leaderLease'
import { isSmsConfigured } from '../services/sms'
import { isEkoStaging } from '../lib/stagingGuard'
import { isSoliqConfigured } from '../services/soliqClient'

/** Qo'lda tekshiruv orasidagi eng kam vaqt (cron bilan DB orqali, jarayon ichida xotira orqali ham tekshiriladi). */
const MANUAL_RUN_GAP_MS = 10 * 60_000
const manualRuns = new MemCounter({ windowMs: MANUAL_RUN_GAP_MS, max: 1 })

type Safe<T> = { ok: true; value: T } | { ok: false }

/** Bitta qism o'qilmasa butun sahifa yiqilmasin (masalan migratsiya hali qo'llanmagan) — qism "xato" deb ko'rsatiladi. */
async function safe<T>(what: string, fn: () => Promise<T>): Promise<Safe<T>> {
  try {
    return { ok: true, value: await fn() }
  } catch (e) {
    console.error(`[EkoSystem] ${what} o'qilmadi: ${safeErrorText(e)}`)
    return { ok: false }
  }
}

const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null)

function configFacts(): ConfigFacts {
  const eko = process.env.EKO_JWT_SECRET ?? ''
  const main = process.env.JWT_SECRET ?? ''
  const bot = getEkoFieldBot()
  return {
    ekoJwtSet: eko.length > 0,
    ekoJwtLength: eko.length,
    ekoJwtSameAsMain: eko.length > 0 && eko === main,
    smsConfigured: isSmsConfigured(),
    fieldBotTokenSet: Boolean(process.env.EKO_FIELD_BOT_TOKEN),
    fieldBotUsername: getEkoBotUsername(),
    fieldBotPollingHere: Boolean(bot && typeof (bot as any).isPolling === 'function' && (bot as any).isPolling()),
    webAppConfigured: ekoWebAppUrl() !== null,
    soliqConfigured: isSoliqConfigured(),
    soliqInsecure: isInsecureSoliqUrl(process.env.SOLIQ_API_URL, process.env.NODE_ENV),
    opsConfigured: opsAlertStatus() === 'yoqilgan',
    stagingMode: isEkoStaging(),
  }
}

interface RunRow {
  runId: string
  startedAt: Date
  finishedAt: Date
  status: string
  error: string | null
  counts: unknown
  sample: unknown
}

function runDto(run: RunRow) {
  const counts = normalizeCounts(run.counts)
  const t = integrityTotals(counts)
  return {
    runId: run.runId,
    startedAt: run.startedAt.toISOString(),
    finishedAt: run.finishedAt.toISOString(),
    status: run.status as IntegrityRunStatus,
    error: run.error,
    counts,
    money: t.money,
    data: t.data,
    total: t.money + t.data,
  }
}

/** Saqlangan namunadagi topilmalarni nom bilan boyitadi (nomlar FAQAT shu korxonaning tashkilotlaridan olinadi). */
async function findingsWithNames(orgId: string, sample: unknown) {
  const list: IntegrityFinding[] = Array.isArray(sample) ? (sample as IntegrityFinding[]) : []
  const ids = [...new Set(list.map(f => f.entityId).filter((x): x is string => typeof x === 'string'))]
  const names = new Map<string, string>()
  if (ids.length > 0) {
    const rows = await prisma.ekoHisobLegalEntity.findMany({
      where: { orgId, id: { in: ids } },
      select: { id: true, name: true },
    })
    for (const r of rows) names.set(r.id, r.name)
  }
  return list.map(f => ({
    check: f.check,
    label: CHECK_LABELS[f.check] ?? f.check,
    severity: f.severity,
    entityId: f.entityId ?? null,
    entityName: f.entityId ? names.get(f.entityId) ?? null : null,
    month: f.month ?? null,
    ref: f.ref ?? null,
    expected: typeof f.expected === 'number' ? f.expected : null,
    actual: typeof f.actual === 'number' ? f.actual : null,
    detail: f.detail,
  }))
}

/** Qo'lda tekshiruv tugmasi qachon yana yoqiladi: bazadagi oxirgi ishga tushish + jarayon xotirasi (ISO yoki null). */
function manualRunAt(orgId: string, lastStartedAt: Date | null, now = Date.now()): string | null {
  const memWaitSec = manualRuns.isBlocked(orgId, now) ? manualRuns.retryAfterSec(orgId, now) : 0
  return nextManualRunAt(lastStartedAt, memWaitSec, MANUAL_RUN_GAP_MS, now)
}

async function integrityPayload(orgId: string) {
  const last = await getLastIntegrityRun(orgId)
  if (!last) return { run: null, checks: [], findings: [], truncated: false, nextRunAt: manualRunAt(orgId, null) }

  const run = runDto(last)
  const findings = await findingsWithNames(orgId, last.sample)
  return {
    run,
    // tur nomlari va og'irligi bitta manbadan (lib/integrity) — frontend takrorlamaydi
    checks: ALL_CHECKS.map(c => ({ check: c, label: CHECK_LABELS[c], severity: CHECK_SEVERITY[c], count: run.counts[c] })),
    findings,
    // namuna ≤ 200 ta; jami undan ko'p bo'lsa — "faqat birinchilari" deb ko'rsatamiz
    truncated: run.total > findings.length,
    nextRunAt: manualRunAt(orgId, last.startedAt),
  }
}

// ───────────────────────────── GET /system/status ─────────────────────────────

export async function getSystemStatus(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.ekoUser!

    const [lease, jobs, last] = await Promise.all([
      safe('yetakchi ijarasi', () => readEkoLeaseInfo()),
      safe('cron holati', () => readEkoJobStatuses()),
      safe('tekshiruv natijasi', () => getLastIntegrityRun(orgId)),
    ])

    const leaderBase = buildLeaderRow(lease.ok
      ? { active: lease.value.active, thisProcess: lease.value.thisProcess, forced: lease.value.forced }
      : null)
    const leader = {
      ...leaderBase,
      expiresAt: lease.ok ? iso(lease.value.expiresAt) : null,
      holder: lease.ok ? shortHolder(lease.value.holderId) : null,
    }

    const jobRows = jobs.ok
      ? jobs.value.map(({ def, row, health }) => {
          const vt = jobValueAndTodo({
            health, cadenceHours: def.cadenceHours, lastOk: row?.lastOk ?? null, lastError: row?.lastError ?? null,
          })
          return {
            name: def.name,
            label: def.label,
            health,
            level: jobLevel(health),
            value: vt.value,
            todo: vt.todo,
            cadenceHours: def.cadenceHours,
            lastStartedAt: iso(row?.lastStartedAt),
            lastFinishedAt: iso(row?.lastFinishedAt),
            lastOk: row?.lastOk ?? null,
            runs: row?.runs ?? 0,
          }
        })
      : null

    let integrity: StatusRow & { run: ReturnType<typeof runDto> | null }
    if (last.ok) {
      const base = buildIntegrityRow(last.value
        ? { status: last.value.status as IntegrityRunStatus, counts: normalizeCounts(last.value.counts) }
        : null)
      integrity = { ...base, run: last.value ? runDto(last.value) : null }
    } else {
      integrity = {
        key: 'integrity', label: 'Pul yaxlitligi tekshiruvi', level: 'bad',
        value: "Natijani o'qib bo'lmadi",
        todo: "Migratsiya qo'llanganini tekshiring (jadval: ekohisob_integrity_runs).",
        run: null,
      }
    }

    res.json({
      success: true,
      data: {
        generatedAt: new Date().toISOString(),
        config: buildConfigRows(configFacts()),
        leader,
        jobs: jobRows,
        integrity,
      },
    })
  } catch (err) { next(err) }
}

// ───────────────────────────── GET /system/integrity ─────────────────────────────

export async function getIntegrity(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ success: true, data: await integrityPayload(req.ekoUser!.orgId) })
  } catch (err) { next(err) }
}

// ───────────────────────────── POST /system/integrity/run ─────────────────────────────

/**
 * Faqat admin, faqat O'Z korxonasi. 10 daqiqada bir marta: bazadagi oxirgi ishga tushish vaqti bo'yicha (jarayonlar
 * orasida ham ishlaydi) va jarayon xotirasida (bir vaqtda ikki bosish). Tekshiruv O'QIYDI, hech narsani o'zgartirmaydi.
 * Javob tekshiruv tugagach qaytadi (katta korxonada bir necha soniya).
 */
export async function runIntegrity(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.ekoUser!
    const { orgId } = user

    const last = await getLastIntegrityRun(orgId)
    const now = Date.now()
    const dbWaitSec = manualRunWaitSec(last?.startedAt ?? null, now, MANUAL_RUN_GAP_MS)
    if (dbWaitSec > 0 || !manualRuns.hit(orgId, now)) {
      const retryAfterSec = Math.max(dbWaitSec, manualRuns.retryAfterSec(orgId, now), 1)
      res.setHeader('Retry-After', String(retryAfterSec))
      res.status(429).json({
        success: false,
        error: `Tekshiruv yaqinda ishga tushirilgan. ${Math.ceil(retryAfterSec / 60)} daqiqadan keyin qayta urinib ko'ring.`,
        retryAfterSec,
      })
      return
    }

    const result = await runIntegrityForOrg(orgId)
    await logEkoAudit(user, {
      action: 'integrity.run',
      targetType: 'system',
      targetId: result.runId,
      details: { status: result.status, counts: result.counts },
    })

    res.json({ success: true, data: await integrityPayload(orgId) })
  } catch (err) { next(err) }
}
