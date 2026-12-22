// "Tizim holati" — SOF mantiq (DB va env'siz, testlanadi).
//
// Controller (controllers/system.ts) muhit o'zgaruvchilari, ijara va cron holatini FAKT sifatida yig'adi;
// bu fayl ularni satrlarga aylantiradi: daraja (yashil/sariq/qizil/kulrang), qisqa qiymat va "nima qilish kerak".
// Frontend qoidani takrorlamaydi — tayyor satrni chizadi.
//
// QOIDA: kalitning O'ZI hech qachon fakt bo'lmaydi — faqat mantiqiy qiymat ("bor", "qisqa", "bir xil").
// Matnlarda ism, telefon yoki STIR yo'q.

import type { IntegrityCheck, IntegrityRunStatus } from './integrity'
import { ALL_CHECKS, CHECK_SEVERITY } from './integrity'
import type { JobHealth } from '../services/ekoJobs'

/** ok — yashil · warn — sariq · bad — qizil · idle — kulrang (hali ma'lumot yo'q, xato emas) */
export type StatusLevel = 'ok' | 'warn' | 'bad' | 'idle'

export interface StatusRow {
  key: string
  label: string
  level: StatusLevel
  value: string
  /** "Nima qilish kerak" — daraja ok/idle bo'lsa null */
  todo: string | null
}

/** EKO_JWT_SECRET shu uzunlikdan qisqa bo'lsa — qizil (HS256 uchun kamida 32 belgi). */
export const MIN_SECRET_LENGTH = 32

// ───────────────────────────── Sozlamalar ─────────────────────────────

export interface ConfigFacts {
  /** EKO_JWT_SECRET o'rnatilganmi */
  ekoJwtSet: boolean
  /** EKO_JWT_SECRET uzunligi (faqat uzunlik — qiymat emas); o'rnatilmagan bo'lsa 0 */
  ekoJwtLength: number
  /** EKO_JWT_SECRET aynan JWT_SECRET bilan bir xilmi */
  ekoJwtSameAsMain: boolean
  smsConfigured: boolean
  fieldBotTokenSet: boolean
  /** Bot ishga tushganda Telegram'dan olingan username (ochiq ma'lumot) */
  fieldBotUsername: string | null
  /** Shu jarayonda bot polling qilyaptimi */
  fieldBotPollingHere: boolean
  webAppConfigured: boolean
  soliqConfigured: boolean
  /** production'da http:// — so'rovlar rad etiladi */
  soliqInsecure: boolean
  opsConfigured: boolean
  /** EKO_STAGING=1 — SMS/Telegram yuborilmaydi (faqat sinov kompyuterida bo'lishi kerak) */
  stagingMode?: boolean
}

export function buildConfigRows(f: ConfigFacts): StatusRow[] {
  const rows: StatusRow[] = []

  // STAGING: haqiqiy serverda tasodifan yoqilsa SMS jimgina "yuborilgandek" yoziladi va botlar o'chadi.
  if (f.stagingMode) {
    rows.push({
      key: 'staging', label: 'STAGING rejimi', level: 'bad',
      value: "EKO_STAGING=1 — SMS va Telegram YUBORILMAYDI (simulyatsiya)",
      todo: "Sinov kompyuterida bu to'g'ri. Haqiqiy serverda bo'lsa — `.env`dan EKO_STAGING'ni olib tashlab, backendni qayta ishga tushiring.",
    })
  }

  // EKO_JWT_SECRET
  if (!f.ekoJwtSet) {
    rows.push({
      key: 'eko_jwt', label: 'EkoHisob kirish kaliti', level: 'warn',
      value: "Alohida kalit yo'q — umumiy JWT_SECRET ishlatilmoqda",
      todo: "Serverdagi `.env`ga EKO_JWT_SECRET qo'shing (kamida 32 belgi, JWT_SECRET'dan boshqa). "
        + "Birinchi marta qo'shilganda eski EkoHisob sessiyalari tugaydi — foydalanuvchilar qayta kiradi.",
    })
  } else if (f.ekoJwtLength < MIN_SECRET_LENGTH) {
    rows.push({
      key: 'eko_jwt', label: 'EkoHisob kirish kaliti', level: 'bad',
      value: `Kalit juda qisqa (${MIN_SECRET_LENGTH} belgidan kam)`,
      todo: `Serverdagi \`.env\`da EKO_JWT_SECRET'ni kamida ${MIN_SECRET_LENGTH} belgili tasodifiy qiymatga almashtiring.`,
    })
  } else if (f.ekoJwtSameAsMain) {
    rows.push({
      key: 'eko_jwt', label: 'EkoHisob kirish kaliti', level: 'warn',
      value: "JWT_SECRET bilan bir xil",
      todo: "Serverdagi `.env`da EKO_JWT_SECRET'ni JWT_SECRET'dan boshqa tasodifiy qiymatga almashtiring: "
        + "shunda asosiy tizim kaliti sizib chiqsa ham EkoHisob himoyalangan qoladi.",
    })
  } else {
    rows.push({ key: 'eko_jwt', label: 'EkoHisob kirish kaliti', level: 'ok', value: 'Sozlangan', todo: null })
  }

  // SMS
  rows.push(f.smsConfigured
    ? { key: 'sms', label: 'SMS xizmati (Eskiz)', level: 'ok', value: 'Sozlangan', todo: null }
    : {
        key: 'sms', label: 'SMS xizmati (Eskiz)', level: 'warn',
        value: "Sozlanmagan — SMS eslatmalar yuborilmaydi",
        todo: "Serverdagi `.env`ga ESKIZ_EMAIL va ESKIZ_PASSWORD qo'shing.",
      })

  // Dala boti
  if (!f.fieldBotTokenSet) {
    rows.push({
      key: 'field_bot', label: 'Dala boti (Telegram)', level: 'warn',
      value: "O'chiq — token yo'q",
      todo: "Inspektorlar botdan foydalanishi kerak bo'lsa, `.env`ga EKO_FIELD_BOT_TOKEN qo'shing.",
    })
  } else if (!f.fieldBotUsername) {
    rows.push({
      key: 'field_bot', label: 'Dala boti (Telegram)', level: 'bad',
      value: "Token bor, lekin bot ishga tushmadi",
      todo: "Backend jurnalini ('[EkoBot]') tekshiring: token noto'g'ri yoki Telegram'ga ulanib bo'lmagan bo'lishi mumkin.",
    })
  } else {
    rows.push({
      key: 'field_bot', label: 'Dala boti (Telegram)', level: 'ok',
      value: `@${f.fieldBotUsername} · bu jarayonda polling ${f.fieldBotPollingHere ? 'yoqilgan' : "yoqilmagan (yetakchi boshqa jarayon)"}`,
      todo: null,
    })
  }

  // Mini ilova
  rows.push(f.webAppConfigured
    ? { key: 'web_app', label: 'Telegram mini ilova manzili', level: 'ok', value: 'Sozlangan (https)', todo: null }
    : {
        key: 'web_app', label: 'Telegram mini ilova manzili', level: 'warn',
        value: "Sozlanmagan — botda mini ilova tugmasi ko'rinmaydi",
        todo: "Serverdagi `.env`ga FRONTEND_URL (https://...) yoki EKO_WEBAPP_URL qo'shing. Telegram faqat https manzilni qabul qiladi.",
      })

  // Soliq
  if (f.soliqConfigured && f.soliqInsecure) {
    rows.push({
      key: 'soliq', label: 'Soliq ma\'lumotlari (STIR)', level: 'bad',
      value: "SOLIQ_API_URL http:// — so'rovlar rad etiladi",
      todo: "Serverdagi `.env`da SOLIQ_API_URL'ni https:// manzilga o'zgartiring (API kaliti ochiq yuborilmasin).",
    })
  } else if (!f.soliqConfigured) {
    rows.push({
      key: 'soliq', label: 'Soliq ma\'lumotlari (STIR)', level: 'warn',
      value: "Sozlanmagan — STIR bo'yicha avto-to'ldirish ishlamaydi",
      todo: "Serverdagi `.env`ga SOLIQ_API_URL va SOLIQ_API_KEY qo'shing.",
    })
  } else {
    rows.push({ key: 'soliq', label: 'Soliq ma\'lumotlari (STIR)', level: 'ok', value: 'Sozlangan', todo: null })
  }

  // Ops kanal
  rows.push(f.opsConfigured
    ? { key: 'ops', label: 'Egaga xabar kanali (ops)', level: 'ok', value: 'Yoqilgan', todo: null }
    : {
        key: 'ops', label: 'Egaga xabar kanali (ops)', level: 'warn',
        value: "Sozlanmagan — xato va tekshiruv natijasi egaga ketmaydi",
        todo: "Serverdagi `.env`ga OPS_ALERT_BOT_TOKEN va OPS_ALERT_CHAT_ID qo'shing.",
      })

  return rows
}

// ───────────────────────────── Yetakchi ─────────────────────────────

export interface LeaseFacts {
  /** Ijara jadvalida muddati o'tmagan qator bor */
  active: boolean
  thisProcess: boolean
  forced: boolean
}

/** `lease = null` — ijara holatini o'qib bo'lmadi (jadval yo'q yoki DB xatosi). */
export function buildLeaderRow(lease: LeaseFacts | null): StatusRow {
  const label = 'Yetakchi jarayon (cron va botlar)'
  if (!lease) {
    return {
      key: 'leader', label, level: 'bad',
      value: "Ijara holatini o'qib bo'lmadi",
      todo: "Migratsiya qo'llanganini va bazaga ulanishni tekshiring (jadval: ekohisob_leader_leases).",
    }
  }
  if (lease.forced) {
    return {
      key: 'leader', label, level: 'warn',
      value: "Majburiy rejim (EKO_LEADER_FORCE=1): har jarayon o'zini yetakchi deb hisoblaydi",
      todo: "Bu faqat favqulodda holat uchun. Backend bitta jarayonda ishlayotgan bo'lsa `.env`dan EKO_LEADER_FORCE'ni olib tashlang; "
        + "ko'p jarayonda esa cron va botlar takror ishlaydi.",
    }
  }
  if (!lease.active) {
    return {
      key: 'leader', label, level: 'bad',
      value: "Yetakchi yo'q — cron va botlar ishlamayapti",
      todo: "Backend jurnalida '[EkoLease]' xatolarini qidiring. 90 soniyadan ko'p davom etsa backendni qayta ishga tushiring.",
    }
  }
  return {
    key: 'leader', label, level: 'ok',
    value: lease.thisProcess ? 'Yetakchi — shu jarayon' : 'Yetakchi — boshqa jarayon',
    todo: null,
  }
}

// ───────────────────────────── Cron ishlari ─────────────────────────────

export interface JobFacts {
  health: JobHealth
  cadenceHours: number
  lastOk: boolean | null
  lastError: string | null
}

const HEALTH_LEVEL: Record<JobHealth, StatusLevel> = {
  never: 'idle', running: 'ok', ok: 'ok', stale: 'warn', failed: 'bad', stuck: 'bad',
}

export function jobLevel(health: JobHealth): StatusLevel {
  return HEALTH_LEVEL[health]
}

/** Davr soatini odamga qulay yozadi: 26 → "26 soat", 192 → "8 kun". */
export function cadenceText(hours: number): string {
  return hours >= 48 ? `${Math.round(hours / 24)} kun` : `${hours} soat`
}

export function jobValueAndTodo(j: JobFacts): { value: string; todo: string | null } {
  switch (j.health) {
    case 'never':
      return { value: "Hali ishlamagan", todo: null }
    case 'running':
      return { value: 'Hozir ishlayapti', todo: null }
    case 'ok':
      return { value: 'Muvaffaqiyatli', todo: null }
    case 'stale':
      return {
        value: `Oxirgi muvaffaqiyatdan beri ${cadenceText(j.cadenceHours)}dan ko'p vaqt o'tdi`,
        todo: "Yetakchi jarayon borligini tekshiring (yuqoridagi 'Yetakchi jarayon' qatori); bo'lmasa backendni qayta ishga tushiring.",
      }
    case 'failed':
      return {
        value: j.lastError ? `Xato: ${j.lastError}` : 'Oxirgi ishga tushish xato bilan tugadi',
        todo: "Backend jurnalida '[EkoJob:<nom>]' qatorini qidiring. Ish keyingi rejalashtirilgan vaqtda qayta uriniladi.",
      }
    case 'stuck':
      return {
        value: "30 daqiqadan beri tugamadi",
        todo: "Jarayon to'xtab qolgan bo'lishi mumkin. Keyingi ishga tushishda holat yangilanadi; yangilanmasa backendni qayta ishga tushiring.",
      }
  }
}

// ───────────────────────────── Tekshiruv natijasi ─────────────────────────────

export interface IntegrityFacts {
  status: IntegrityRunStatus
  counts: Partial<Record<IntegrityCheck, number>>
}

/** Pulga ta'sir qiluvchi va ma'lumot topilmalari soni (severity — `lib/integrity.CHECK_SEVERITY`). */
export function integrityTotals(counts: Partial<Record<IntegrityCheck, number>>): { money: number; data: number } {
  let money = 0
  let data = 0
  for (const c of ALL_CHECKS) {
    const n = counts[c] ?? 0
    if (CHECK_SEVERITY[c] === 'money') money += n
    else data += n
  }
  return { money, data }
}

/** Bazadagi `counts` JSON'i → barcha 9 tekshiruv kaliti bilan musbat butun sonlar (noto'g'ri qiymat 0 bo'ladi). */
export function normalizeCounts(raw: unknown): Record<IntegrityCheck, number> {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const out = {} as Record<IntegrityCheck, number>
  for (const c of ALL_CHECKS) {
    const v = Number(src[c])
    out[c] = Number.isFinite(v) && v > 0 ? Math.floor(v) : 0
  }
  return out
}

/** Ijara egasi `host:pid:teg` → `pid 1234 · teg`: server nomi sahifaga chiqmaydi. Shakli noto'g'ri bo'lsa null. */
export function shortHolder(holderId: string | null | undefined): string | null {
  if (!holderId) return null
  const parts = holderId.split(':')
  if (parts.length < 3) return null
  return `pid ${parts[parts.length - 2]} · ${parts[parts.length - 1]}`
}

/**
 * Qo'lda tekshiruvgacha qolgan soniyalar (0 = hozir mumkin): oxirgi ishga tushishdan (cron yoki qo'lda — bazadan)
 * `gapMs` o'tishi kerak.
 */
export function manualRunWaitSec(lastStartedAt: Date | null, now: number, gapMs: number): number {
  if (!lastStartedAt) return 0
  const left = lastStartedAt.getTime() + gapMs - now
  return left > 0 ? Math.ceil(left / 1000) : 0
}

/** "Hozir tekshirish" tugmasi qachon yana yoqiladi (ISO yoki null = hozir mumkin). */
export function nextManualRunAt(
  lastStartedAt: Date | null,
  memWaitSec: number,
  gapMs: number,
  now: number,
): string | null {
  const waitSec = Math.max(manualRunWaitSec(lastStartedAt, now, gapMs), memWaitSec)
  return waitSec > 0 ? new Date(now + waitSec * 1000).toISOString() : null
}

/** `last = null` — bu korxonada hali tekshiruv bo'lmagan. */
export function buildIntegrityRow(last: IntegrityFacts | null): StatusRow {
  const label = "Pul yaxlitligi tekshiruvi"
  if (!last) {
    return {
      key: 'integrity', label, level: 'idle',
      value: "Hali tekshirilmagan",
      todo: null,
    }
  }
  if (last.status === 'error') {
    return {
      key: 'integrity', label, level: 'bad',
      value: "Oxirgi tekshiruv xato bilan tugadi",
      todo: "«Hozir tekshirish» tugmasini bosib qayta urinib ko'ring; takrorlansa backend jurnalida '[Integrity]' qatorini qidiring.",
    }
  }
  const { money, data } = integrityTotals(last.counts)
  if (money > 0) {
    return {
      key: 'integrity', label, level: 'bad',
      value: `Pulga ta'sir qiluvchi farqlar: ${money} ta${data > 0 ? ` (+ ma'lumot farqlari: ${data} ta)` : ''}`,
      todo: "Quyidagi jadvalda har bir farq ko'rsatilgan. Hech narsa avtomatik tuzatilmaydi — tashkilot kartochkasini ochib tekshiring.",
    }
  }
  if (data > 0) {
    return {
      key: 'integrity', label, level: 'warn',
      value: `Ma'lumot farqlari: ${data} ta (pul hisobiga ta'sir qilmaydi)`,
      todo: "Quyidagi jadvalni ko'rib chiqing.",
    }
  }
  return { key: 'integrity', label, level: 'ok', value: "Farq topilmadi", todo: null }
}
