// Xavf radari — umumiy turlar. Qoidalar (rules/*) O'TGANni so'raydi, radar esa OLDINDAGIni aytadi:
// har xavfda sana (yoki "hozir"), sababi (dalil jadvali), nima bo'lishi va nima qilish kerakligi bor.
// PURE: Prisma yo'q, hammasi Snapshot/Ctx'dan.
import type { Confidence, Evidence, FindingAction, QuickAction } from '../types'

export type RiskKind = 'safety' | 'document' | 'service' | 'wear' | 'engine' | 'tire' | 'stock' | 'warranty' | 'gps'

/** stop — yo'lga chiqmasin; week — 7 kun ichida; month — 30 kun ichida; later — hali erta (ko'rsatilmaydi) */
export type RiskLevel = 'stop' | 'week' | 'month' | 'later'

export interface Risk {
  /** Xavf SIKLI: moy almashtirilsa keyingi muddat yangi kalit bo'ladi — jurnal eskisini "hal bo'ldi" deb yopadi */
  key: string
  kind: RiskKind
  level: RiskLevel
  vehicleId: string | null
  plate: string | null
  branchId: string | null
  title: string
  /** Robot nega shunday deyapti */
  why: string
  /** Hech narsa qilinmasa nima bo'ladi */
  consequence: string
  /** Nima qilish kerak */
  todo: string
  /** Taxminiy sana (null — sana emas, holat) */
  dueAt: Date | null
  daysLeft: number | null
  confidence: Confidence
  basis: string
  evidence: Evidence
  action: FindingAction
  quick?: QuickAction
  /** Ustaxonada qilinadigan ish — bitta kirishga birlashtiriladi */
  workshop?: string
  /** Kerakli qism omborda bormi */
  stock?: { ok: boolean; text: string }
  /** Admin shu savolni "normal" deb yashirgan bo'lsa — xavf ham chiqmaydi */
  hideWith?: string[]
}

export interface DetectorResult {
  risks: Risk[]
  /** Hali davom etayotgan sikllar (ko'rsatilmayotgan bo'lsa ham) — jurnal ularni noto'g'ri yopmasin */
  live: string[]
  /** Muddati juda uzoq o'tgan: katta ehtimol bilan bajarilgan-u kiritilmagan. Xavf emas, "Savollar"da turadi */
  stale: number
}

export interface VehiclePlan {
  vehicleId: string
  plate: string
  model: string
  branchId: string
  level: Exclude<RiskLevel, 'later'>
  dueAt: Date | null
  daysLeft: number | null
  moving: boolean | null
  risks: Risk[]
  /** Bir kirishda qilinadigan ishlar (2+ bo'lsa) */
  visit: { before: Date | null; jobs: string[]; alsoSoon: string[] } | null
}

export interface RiskReport {
  risks: Risk[]
  plans: VehiclePlan[]
  org: Risk[]
  live: Set<string>
  stale: number
  errors: string[]
}
