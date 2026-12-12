// Filial nazorati (rahbar kabineti) — pure hisob (DB yo'q).
//
// Tamoyil ("So what?"): ekranda faqat HARAKAT talab qiladigan narsa ko'rsatiladi.
// Masala yo'q bo'lsa — "Hammasi joyida". Har bir masala: nima, nechta, qaysi mashina/xodim, qayerga borish.

export type Severity = 'critical' | 'warning' | 'info'

export type AttentionKind =
  | 'service_overdue'   // moy/filtr muddati o'tgan
  | 'docs_expired'      // sug'urta/texosmotr muddati o'tib ketgan
  | 'docs_expiring'     // 14 kun ichida tugaydi
  | 'pending_approval'  // tasdiq kutayotgan ta'mirlar (admin uchun)
  | 'old_parts'         // muddati o'tgan topshirilmagan eski qismlar
  | 'care_overdue'      // bajarilmagan parvarish topshiriqlari
  | 'center_requests'   // markaz savollari (javob kutmoqda)
  | 'kpi_low'           // past ballli xodim/haydovchilar

export interface AttentionDetail {
  /** Asosiy matn: davlat raqami yoki xodim ismi */
  title: string
  /** Qo'shimcha: nima bo'lgani */
  note?: string
  /** Shu qatorni bosganda ochiladigan sahifa (bo'lmasa — umumiy havola) */
  path?: string
}

export interface AttentionItem {
  kind: AttentionKind
  severity: Severity
  label: string
  count: number
  path: string
  details: AttentionDetail[]
}

interface KindDef { severity: Severity; label: (n: number) => string; path: string; order: number }

const KINDS: Record<AttentionKind, KindDef> = {
  docs_expired:     { order: 1, severity: 'critical', path: '/vehicles',                 label: n => `${n} ta mashinaning hujjati muddati o'tgan` },
  service_overdue:  { order: 2, severity: 'critical', path: '/oil-change',               label: n => `${n} ta xizmat (moy/filtr) muddati o'tgan` },
  center_requests:  { order: 3, severity: 'warning',  path: '/insight-requests',         label: n => `${n} ta savol javob kutmoqda` },
  pending_approval: { order: 4, severity: 'warning',  path: '/maintenance?tab=pending',  label: n => `${n} ta ta'mir tasdiq kutmoqda` },
  old_parts:        { order: 5, severity: 'warning',  path: '/maintenance?tab=old-parts', label: n => `${n} ta eski qism topshirilmagan` },
  care_overdue:     { order: 6, severity: 'warning',  path: '/vehicle-care',             label: n => `${n} ta parvarish topshirig'i bajarilmagan` },
  docs_expiring:    { order: 7, severity: 'info',     path: '/vehicles',                 label: n => `${n} ta mashinaning hujjati 14 kunda tugaydi` },
  kpi_low:          { order: 8, severity: 'info',     path: '/kpi',                      label: n => `${n} ta xodimning KPI balli past` },
}

/** Ko'rsatiladigan tafsilotlar chegarasi (qolgani "yana N ta" — sahifada to'liq). */
export const DETAIL_LIMIT = 5

/**
 * Masalalar ro'yxati: faqat count > 0, jiddiylik tartibida.
 * `pathOverride` — rolga qarab boshqa sahifa (masalan admin uchun markaz savollari /insights).
 */
export function buildAttention(
  input: Partial<Record<AttentionKind, { count: number; details?: AttentionDetail[] }>>,
  pathOverride: Partial<Record<AttentionKind, string>> = {},
): AttentionItem[] {
  return (Object.keys(KINDS) as AttentionKind[])
    .filter(k => (input[k]?.count ?? 0) > 0)
    .sort((a, b) => KINDS[a].order - KINDS[b].order)
    .map(k => {
      const def = KINDS[k]
      const count = input[k]!.count
      return {
        kind: k,
        severity: def.severity,
        label: def.label(count),
        count,
        path: pathOverride[k] ?? def.path,
        details: (input[k]!.details ?? []).slice(0, DETAIL_LIMIT),
      }
    })
}

export interface Verdict { tone: 'ok' | 'warning' | 'critical'; text: string }

/** Ekran tepasidagi bir qatorlik xulosa — rahbar 1 soniyada tushunadi. */
export function overallVerdict(items: AttentionItem[]): Verdict {
  const critical = items.filter(i => i.severity === 'critical').reduce((s, i) => s + i.count, 0)
  const warning = items.filter(i => i.severity === 'warning').reduce((s, i) => s + i.count, 0)
  if (critical > 0) return { tone: 'critical', text: `${critical} ta shoshilinch masala bor` }
  if (warning > 0) return { tone: 'warning', text: `${warning} ta masala e'tibor kutmoqda` }
  return { tone: 'ok', text: 'Hammasi joyida' }
}

// ─── Hujjat muddati ──────────────────────────────────────────────────────────

export type DocState = 'expired' | 'expiring' | 'ok'

export function docState(expiry: Date | string | null | undefined, now: Date, days = 14): DocState {
  if (!expiry) return 'ok'
  const t = new Date(expiry).getTime()
  if (!Number.isFinite(t)) return 'ok'
  if (t < now.getTime()) return 'expired'
  if (t <= now.getTime() + days * 86400000) return 'expiring'
  return 'ok'
}

// ─── Xarajat ─────────────────────────────────────────────────────────────────

export interface CostParts { repair: number; fuel: number; other: number }

export interface CostSummary extends CostParts {
  total: number
  prevTotal: number
  /** O'tgan oyning SHU KUNIGACHA bo'lgan davriga nisbatan, %. Taqqoslab bo'lmasa null */
  changePct: number | null
}

export function costSummary(cur: CostParts, prev: CostParts): CostSummary {
  const total = cur.repair + cur.fuel + cur.other
  const prevTotal = prev.repair + prev.fuel + prev.other
  const changePct = prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 100) : null
  return { ...cur, total, prevTotal, changePct }
}

/**
 * Taqqoslash davrlari (UZT): joriy oy boshidan hozirgacha va o'tgan oyning xuddi shu kunlari.
 * Oy o'rtasida butun o'tgan oy bilan solishtirish adolatsiz ("xarajat 50% kamaydi" degan yolg'on).
 */
export function comparablePeriods(now: Date): { cur: { start: Date; end: Date }; prev: { start: Date; end: Date } } {
  const OFF = 5 * 3600 * 1000
  const local = new Date(now.getTime() + OFF)
  const y = local.getUTCFullYear()
  const m = local.getUTCMonth()
  const curStart = new Date(Date.UTC(y, m, 1) - OFF)
  const elapsed = now.getTime() - curStart.getTime()
  const prevStart = new Date(Date.UTC(y, m - 1, 1) - OFF)
  // O'tgan oy qisqaroq bo'lsa — oy oxiridan oshmaydi
  const prevMonthEnd = curStart.getTime()
  const prevEnd = new Date(Math.min(prevStart.getTime() + elapsed, prevMonthEnd))
  return { cur: { start: curStart, end: now }, prev: { start: prevStart, end: prevEnd } }
}

/**
 * Hisobot oyi uchun davrlar: joriy oy — shu kungacha (o'tgan oyning xuddi shu kunlari bilan),
 * o'tgan oy — to'liq oy (undan oldingi to'liq oy bilan).
 */
export function reportPeriods(month: string, now: Date): { cur: { start: Date; end: Date }; prev: { start: Date; end: Date }; partial: boolean } {
  const OFF = 5 * 3600 * 1000
  const nowMonth = new Date(now.getTime() + OFF).toISOString().slice(0, 7)
  if (month >= nowMonth) return { ...comparablePeriods(now), partial: true }
  const [y, m] = month.split('-').map(Number)
  const b = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 1) - OFF)
  return {
    cur: { start: b(y, m - 1), end: b(y, m) },
    prev: { start: b(y, m - 2), end: b(y, m - 1) },
    partial: false,
  }
}

// ─── Jamoa KPI ───────────────────────────────────────────────────────────────

/** Shu balldan past — rahbar e'tibor berishi kerak. */
export const KPI_LOW_SCORE = 50

export interface KpiTeam { count: number; scored: number; avg: number | null; low: number }

export function kpiTeam(rows: Array<{ score: number | null }>): KpiTeam {
  const scored = rows.filter(r => r.score !== null) as Array<{ score: number }>
  const avg = scored.length ? Math.round((scored.reduce((s, r) => s + r.score, 0) / scored.length) * 10) / 10 : null
  return { count: rows.length, scored: scored.length, avg, low: scored.filter(r => r.score < KPI_LOW_SCORE).length }
}
