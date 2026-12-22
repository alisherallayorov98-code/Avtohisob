// EkoHisob staging anonimlashtirish — SOF mantiq (DB'siz, testlanadi).
//
// Maqsad: production dump'idan olingan `ekohisob_*` jadvallarida shaxsiy ma'lumot (ism, telefon, STIR, manzil,
// erkin matn, Telegram id) qolmasin, lekin pul, sana, oy, hajm, koordinata va jadvallar orasidagi bog'lanishlar
// O'ZGARMASIN (E2E va qo'lda sinov haqiqiy raqamlar bilan ishlaydi).
//
// IDEMPOTENT: niqoblangan qiymat o'zi aniqlanadi (`isMasked*`) va qayta niqoblanmaydi.
// Skript (`scripts/eko-staging-anonymize.ts`) FAQAT shu yerdagi `FIELD_POLICY` bo'yicha ishlaydi; sxemadagi har bir
// matn/JSON ustuni siyosatda bo'lishi shart — buni `anonymize.test.ts` Prisma sxemasidan tekshiradi (yangi PII
// ustun qo'shilsa test qizil bo'ladi).

export const MASK_TEXT = '[maskalangan]'

// ───────────────────────────── Ustun siyosati ───────────────────────────────

/**
 * keep    — o'zgarmaydi (id, enum, oy, texnik qiymat)
 * text    — butun matn MASK_TEXT bilan almashadi (NULL va '' saqlanadi)
 * digits  — matn qoladi, undagi telefon/uzun raqam/email niqoblanadi
 * json    — struktura qoladi, satrlar `maskJson` bo'yicha niqoblanadi
 * null    — NULL qilinadi
 * special — skriptda maxsus qoida (xarita bo'yicha, tartib raqami bilan)
 * drop    — butun qator o'chiriladi (jadval darajasida; ustun hech qachon o'qilmaydi)
 */
export type FieldKind = 'keep' | 'text' | 'digits' | 'json' | 'null' | 'special' | 'drop'

/** `id`, `...Id` va `...By` (foydalanuvchi id'si) ustunlari siyosatsiz ham "keep". `month` ham. */
export function isAutoKeepField(field: string): boolean {
  return field === 'id' || field === 'month' || /Id$/.test(field) || /By$/.test(field)
}

export const FIELD_POLICY: Record<string, Record<string, FieldKind>> = {
  EkoHisobUser: { email: 'special', passwordHash: 'special', fullName: 'special', role: 'keep' },
  EkoHisobUserDistrict: {},
  EkoHisobDistrict: { name: 'keep' }, // tuman nomi — ochiq geografiya
  EkoHisobMahalla: { name: 'keep' },
  EkoHisobLegalEntity: {
    name: 'special', stir: 'special', code: 'special', address: 'special', phone: 'special',
    contactName: 'special', contractNumber: 'special',
    status: 'keep', billingMode: 'keep', contractStartMonth: 'keep', entityType: 'keep', debtLevel: 'keep',
  },
  EkoHisobTalon: { note: 'text' },
  EkoHisobVisit: { kind: 'keep', reason: 'text', photoFileId: 'null' },
  EkoHisobPayment: { method: 'keep', note: 'text', idempotencyKey: 'keep' },
  EkoHisobCharge: { status: 'keep' },
  EkoHisobBlacklist: { reason: 'text', govOrgName: 'special', govCaseId: 'special', status: 'keep' },
  EkoHisobBotLink: { chatId: 'drop', tgUsername: 'drop', tgFirstName: 'drop', lang: 'drop' },
  EkoHisobReceipt: { receiptNumber: 'keep', voidReason: 'text', verifyToken: 'keep' },
  EkoHisobReceiptSeq: {},
  EkoHisobClearanceCert: {
    number: 'keep', throughMonth: 'keep', entityName: 'text', entityStir: 'digits', verifyToken: 'keep',
  },
  EkoHisobLinkToken: { token: 'drop' },
  EkoHisobSmsLog: {
    phone: 'special', message: 'special', status: 'keep', providerMsgId: 'keep', error: 'digits',
    kind: 'keep', periodKey: 'keep',
  },
  EkoHisobPlan: { type: 'keep', note: 'text' },
  EkoHisobAuditLog: {
    userName: 'special', action: 'keep', targetType: 'keep', targetName: 'special', details: 'json',
  },
  EkoHisobAiLog: {
    userName: 'special', chatId: 'null', kind: 'keep', originalText: 'text', reply: 'text', action: 'keep',
    payload: 'json', status: 'keep', result: 'json', model: 'keep',
  },
  EkoHisobImportBatch: { userName: 'special', fileName: 'special' },
  EkoHisobOrgSettings: {
    smsAutoMinLevel: 'keep', smsTemplate: 'digits', contactPhone: 'special', smsAutoLastMonth: 'keep',
    orgOfficialName: 'special', orgStir: 'special', orgAddress: 'special', orgPhone: 'special',
    orgBankAccount: 'special', orgBankName: 'special', orgMfo: 'special', orgDirector: 'special',
    orgAccountant: 'special', debtStartMonth: 'keep',
  },
  EkoHisobDebtReset: { startMonth: 'keep', prevStartMonth: 'keep', changes: 'json', createdByName: 'special' },
  EkoHisobDistrictRequisites: {
    orgOfficialName: 'special', orgStir: 'special', orgAddress: 'special', orgPhone: 'special',
    orgBankAccount: 'special', orgBankName: 'special', orgMfo: 'special', orgDirector: 'special',
    orgAccountant: 'special',
  },
  EkoHisobEscalationRule: { level: 'keep' },
  EkoHisobEscalationLog: { level: 'keep', action: 'keep', detail: 'text', status: 'keep' },
  EkoHisobKpiScheme: {},
  EkoHisobKpiIndicator: { name: 'keep', kind: 'keep', metric: 'keep', unit: 'keep', direction: 'keep' },
  EkoHisobKpiEntry: { note: 'text' },
  EkoHisobKpiAdjustment: { reason: 'text' },
  EkoHisobKpiPeriod: { status: 'keep', snapshot: 'json' },
  EkoHisobInsightDismissal: {
    fingerprint: 'keep', ruleKey: 'keep', title: 'text', reason: 'text', createdByName: 'special',
  },
  EkoHisobInsightVerdict: {
    fingerprint: 'keep', ruleKey: 'keep', title: 'text', confidence: 'keep', verdict: 'keep', reason: 'text',
    resolution: 'text', createdByName: 'special',
  },
  EkoHisobInsightTask: {
    fingerprint: 'keep', ruleKey: 'keep', title: 'text', detail: 'text', evidence: 'json', status: 'keep',
    answer: 'text', verifyNote: 'text',
  },
  // Texnik jadvallar (0A): shaxsiy ma'lumot yozilmaydi — "PII logga yozilmaydi" qoidasi bilan.
  EkoHisobLeaderLease: { name: 'keep', holderId: 'keep' },
  EkoHisobJobStatus: { name: 'keep', lastError: 'keep', lastHolder: 'keep' },
  EkoHisobIntegrityRun: { runId: 'keep', status: 'keep', counts: 'keep', sample: 'keep', error: 'keep' },
}

/** Model → jadval nomi (schema.prisma @@map bilan bir xil — testda tekshiriladi). */
export const MODEL_TABLE: Record<string, string> = {
  EkoHisobUser: 'ekohisob_users',
  EkoHisobUserDistrict: 'ekohisob_user_districts',
  EkoHisobDistrict: 'ekohisob_districts',
  EkoHisobMahalla: 'ekohisob_mahallas',
  EkoHisobLegalEntity: 'ekohisob_legal_entities',
  EkoHisobTalon: 'ekohisob_talons',
  EkoHisobVisit: 'ekohisob_visits',
  EkoHisobPayment: 'ekohisob_payments',
  EkoHisobCharge: 'ekohisob_charges',
  EkoHisobBlacklist: 'ekohisob_blacklist',
  EkoHisobBotLink: 'ekohisob_bot_links',
  EkoHisobReceipt: 'ekohisob_receipts',
  EkoHisobReceiptSeq: 'ekohisob_receipt_seq',
  EkoHisobClearanceCert: 'ekohisob_clearance_certs',
  EkoHisobLinkToken: 'ekohisob_link_tokens',
  EkoHisobSmsLog: 'ekohisob_sms_logs',
  EkoHisobPlan: 'ekohisob_plans',
  EkoHisobAuditLog: 'ekohisob_audit_logs',
  EkoHisobAiLog: 'ekohisob_ai_logs',
  EkoHisobImportBatch: 'ekohisob_import_batches',
  EkoHisobOrgSettings: 'ekohisob_org_settings',
  EkoHisobDistrictRequisites: 'ekohisob_district_requisites',
  EkoHisobDebtReset: 'ekohisob_debt_resets',
  EkoHisobEscalationRule: 'ekohisob_escalation_rules',
  EkoHisobEscalationLog: 'ekohisob_escalation_logs',
  EkoHisobKpiScheme: 'ekohisob_kpi_schemes',
  EkoHisobKpiIndicator: 'ekohisob_kpi_indicators',
  EkoHisobKpiEntry: 'ekohisob_kpi_entries',
  EkoHisobKpiAdjustment: 'ekohisob_kpi_adjustments',
  EkoHisobKpiPeriod: 'ekohisob_kpi_periods',
  EkoHisobInsightDismissal: 'ekohisob_insight_dismissals',
  EkoHisobInsightVerdict: 'ekohisob_insight_verdicts',
  EkoHisobInsightTask: 'ekohisob_insight_tasks',
  EkoHisobLeaderLease: 'ekohisob_leader_leases',
  EkoHisobJobStatus: 'ekohisob_job_status',
  EkoHisobIntegrityRun: 'ekohisob_integrity_runs',
}

/** Birlamchi kalit ustuni (standart "id"). */
export const PRIMARY_KEY: Record<string, string> = { EkoHisobOrgSettings: "orgId" }

// ───────────────────────────── Niqob shakllari ──────────────────────────────

const pad = (n: number, w: number) => String(Math.max(0, Math.trunc(n))).padStart(w, '0')

/** Sun'iy STIR: "999" + 6 raqam. Haqiqiy STIR hech qachon 9 bilan boshlanmaydi → niqoblangani darhol bilinadi. */
export const isMaskedStir = (v: string | null | undefined): boolean => !!v && /^999\d{6}$/.test(v)
export const fakeStir = (n: number): string => `999${pad(n, 6)}`

/** Telefon: 99890000NNNN (NNNN — 0000..9999). `plus` — asl qiymat "+" bilan boshlangan bo'lsa. */
export const isMaskedPhone = (v: string | null | undefined): boolean => !!v && /^\+?99890000\d{4}$/.test(v)
export const fakePhone = (n: number, plus: boolean): string => `${plus ? '+' : ''}99890000${pad(n % 10000, 4)}`

/** Telefonning xarita kaliti: oxirgi 9 raqam ("+998 90 123-45-67" va "998901234567" bir xil). */
export function phoneKey(raw: string | null | undefined): string | null {
  const d = String(raw ?? '').replace(/\D/g, '')
  return d.length >= 9 ? d.slice(-9) : null
}

export const isMaskedName = (v: string | null | undefined, prefix: string): boolean =>
  !!v && new RegExp(`^${prefix} \\d+$`).test(v)

export const orgName = (n: number) => `Tashkilot ${n}`
export const staffName = (n: number) => `Xodim ${n}`
export const contactName = (n: number) => `Kontakt ${n}`
export const addressText = (n: number) => `Manzil ${n}`
export const contractNo = (n: number) => `SH-${n}`
export const entityCode = (n: number) => `K-${n}`
export const caseNo = (n: number) => `ISH-${n}`
export const providerName = (n: number) => `Korxona ${n}`
export const bankAccount = (n: number) => `2020800000000${pad(n, 7)}`

const ROLE_SLUG: Record<string, string> = { admin: 'admin', inspector: 'inspektor', supervisor: 'boshliq' }

/** Kirish nomi: admin1@staging.local, inspektor3@staging.local, boshliq1@staging.local; ko'zgu — mirror<n>. */
export function staffSlug(role: string, isMirror: boolean): string {
  return isMirror ? 'mirror' : (ROLE_SLUG[role] ?? (role.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'xodim'))
}

export function staffLogin(role: string, n: number, isMirror: boolean): string {
  return `${staffSlug(role, isMirror)}${n}@staging.local`
}

export const STAGING_LOGIN_RE = /^([a-z0-9]+?)(\d+)@staging\.local$/

// ───────────────────────────── Matn va JSON ─────────────────────────────────

/** NULL va '' saqlanadi; qolgani — MASK_TEXT. */
export function maskText(v: string | null | undefined): string | null | undefined {
  if (v == null || v === '') return v
  return MASK_TEXT
}

/** Telefon / uzun raqam / email o'rnini almashtiradi; qolgan matn o'zgarmaydi. */
export function maskDigits(v: string | null | undefined): string | null | undefined {
  if (v == null || v === '') return v
  return v
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, '[email]')
    .replace(/\+?\d[\d\s().-]{5,}\d/g, '[raqam]')
}

const ENUM_TOKEN = /^[a-z][a-z0-9_]{0,40}$/
const ID_TOKEN = /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[a-z0-9]{20,36})$/
const DATE_TOKEN = /^\d{4}-\d{2}(?:-\d{2}(?:T[\d:.]+Z?)?)?$/

/**
 * JSON qiymatni niqoblaydi: raqam/mantiqiy/null o'zgarmaydi; satr faqat enum-ga o'xshash (kichik harf va "_"),
 * id (uuid/cuid) yoki sana/oy bo'lsa qoladi, qolgani "***" bo'ladi (ism, telefon, manzil, STIR, erkin matn).
 * Kalit nomlari o'zgarmaydi. Idempotent: "***" qayta "***" bo'ladi.
 */
export function maskJson(v: unknown): unknown {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v
  if (typeof v === 'string') {
    if (v === '***') return v
    if (ENUM_TOKEN.test(v) || ID_TOKEN.test(v) || DATE_TOKEN.test(v)) return v
    return '***'
  }
  if (Array.isArray(v)) return v.map(maskJson)
  if (typeof v === 'object') {
    const out: Record<string, unknown> = {}
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) out[k] = maskJson(val)
    return out
  }
  return null
}

// ───────────────────────────── Xaritalar ────────────────────────────────────

/**
 * Asl qiymatlar → sun'iy qiymat xaritasi. Bir xil asl qiymat HAR DOIM bir xil sun'iyga o'tadi (jadvallar
 * orasida ham), turli qiymatlar — turli sun'iyga (to'qnashuvsiz). Raqamlash `start`dan boshlanadi: avval
 * niqoblangan qiymatlar bo'lsa, yangilari ular bilan to'qnashmasligi uchun `start` = mavjud eng katta raqam + 1.
 */
export function buildValueMap(
  originals: Array<string | null | undefined>,
  make: (n: number, original: string) => string,
  skip: (v: string) => boolean,
  start = 1,
): Map<string, string> {
  const distinct = [...new Set(originals.filter((v): v is string => typeof v === 'string' && v !== '' && !skip(v)))]
  distinct.sort()
  const map = new Map<string, string>()
  let n = start
  for (const o of distinct) map.set(o, make(n++, o))
  return map
}

/** Niqoblangan STIR'lar ichida eng katta tartib raqami (yo'q bo'lsa 0). */
export function maxMaskedStirN(values: Array<string | null | undefined>): number {
  let max = 0
  for (const v of values) if (isMaskedStir(v)) max = Math.max(max, Number(v!.slice(3)))
  return max
}

/** Staging paroli: kamida 12 belgi, o'qish oson (0/O, 1/l yo'q). */
export function generateStagingPassword(rand: () => number = Math.random): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let s = 'Stg-'
  for (let i = 0; i < 10; i++) s += alphabet[Math.floor(rand() * alphabet.length) % alphabet.length]
  return s
}
