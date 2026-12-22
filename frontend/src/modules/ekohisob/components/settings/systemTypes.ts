// "Tizim holati" API turlari (backend: controllers/system.ts va lib/systemStatus.ts bilan mos).
// Daraja va "nima qilish kerak" matnlari SERVERDA hisoblanadi — frontend qoidani takrorlamaydi.

export type StatusLevel = 'ok' | 'warn' | 'bad' | 'idle'

export interface StatusRowDto {
  key: string
  label: string
  level: StatusLevel
  value: string
  /** "Nima qilish kerak" — daraja ok/idle bo'lsa null */
  todo: string | null
}

export interface LeaderDto extends StatusRowDto {
  expiresAt: string | null
  /** `pid 1234 · teg` (server nomi yashirilgan) */
  holder: string | null
}

export type JobHealth = 'never' | 'running' | 'stuck' | 'failed' | 'stale' | 'ok'

export interface JobDto {
  name: string
  label: string
  health: JobHealth
  level: StatusLevel
  value: string
  todo: string | null
  cadenceHours: number
  lastStartedAt: string | null
  lastFinishedAt: string | null
  lastOk: boolean | null
  runs: number
}

export type IntegrityCheck =
  | 'charge_paid_mismatch'
  | 'payment_without_charge'
  | 'charge_status_mismatch'
  | 'talon_state'
  | 'talon_paid_without_payment'
  | 'receipt_group'
  | 'debt_triangle'
  | 'receipt_number_gap'
  | 'absurd_amount'

export type IntegrityRunStatus = 'ok' | 'findings' | 'error'

export interface IntegrityRunDto {
  runId: string
  startedAt: string
  finishedAt: string
  status: IntegrityRunStatus
  error: string | null
  counts: Record<IntegrityCheck, number>
  /** pulga ta'sir qiluvchi topilmalar soni */
  money: number
  /** ma'lumot topilmalari soni */
  data: number
  total: number
}

export interface IntegrityFindingDto {
  check: IntegrityCheck
  label: string
  severity: 'money' | 'data'
  entityId: string | null
  /** so'rov paytida qo'shiladi; o'chirilgan tashkilot uchun null */
  entityName: string | null
  month: string | null
  ref: string | null
  expected: number | null
  actual: number | null
  detail: string
}

export interface IntegrityCheckDto {
  check: IntegrityCheck
  label: string
  severity: 'money' | 'data'
  count: number
}

export interface IntegrityPayload {
  run: IntegrityRunDto | null
  /** barcha 9 tekshiruv (soni nol ham bo'lishi mumkin); natija yo'q bo'lsa bo'sh */
  checks: IntegrityCheckDto[]
  findings: IntegrityFindingDto[]
  /** jami topilma namunadagidan ko'p */
  truncated: boolean
  /** "Hozir tekshirish" qachon yana yoqiladi (ISO) yoki null */
  nextRunAt: string | null
}

export interface SystemStatusData {
  generatedAt: string
  config: StatusRowDto[]
  leader: LeaderDto
  /** cron holatini o'qib bo'lmasa null */
  jobs: JobDto[] | null
  integrity: StatusRowDto & { run: IntegrityRunDto | null }
}
