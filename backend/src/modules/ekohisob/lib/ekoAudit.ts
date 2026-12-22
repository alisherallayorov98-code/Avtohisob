// EkoHisob audit jurnali — "kim, qachon, nimani o'zgartirdi".
//
// Nega: inspektorlar naqd pul yig'adi. Ilgari to'lovni yoki talonni o'chirish hech
// qayerda qayd etilmasdi — suiiste'molni aniqlashning imkoni yo'q edi. Endi pulga
// ta'sir qiluvchi har bir amal yoziladi.
//
// MUHIM: jurnal best-effort. Yozuv xatosi asosiy amalni (to'lov qabul qilish)
// hech qachon buzmasligi kerak — shuning uchun barcha xatolar yutiladi.

import { prisma } from '../../../lib/prisma'
import { EkoUserPayload } from '../middleware/ekoAuth'

export type EkoAuditAction =
  | 'payment.create'
  | 'payment.delete'
  | 'talon.create'
  | 'talon.update'
  | 'talon.paid'
  | 'talon.unpaid'
  | 'talon.delete'
  | 'entity.deactivate'
  | 'entity.update'
  | 'entity.import'
  | 'entity.import_undo'
  | 'charge.recalc'
  | 'debt.reset'
  | 'debt.reset.undo'
  | 'settings.update'
  | 'kpi.scheme_update'
  | 'kpi.indicator_create'
  | 'kpi.indicator_update'
  | 'kpi.entry'
  | 'kpi.adjust'
  | 'kpi.adjust_delete'
  | 'kpi.close'
  | 'kpi.reopen'
  | 'entity.create'
  | 'entity.location'
  | 'entity.billing_mode'
  | 'entity.export'
  | 'user.create'
  | 'user.update'
  | 'user.role_change'
  | 'user.deactivate'
  | 'user.activate'
  | 'user.districts'
  | 'user.password_reset'
  | 'user.password_change'
  | 'user.login_locked'
  | 'user.bot_link'
  | 'user.bot_unlink'
  | 'blacklist.add'
  | 'blacklist.update'
  | 'blacklist.remove'
  | 'district.create'
  | 'district.update'
  | 'mahalla.create'
  | 'mahalla.update'
  | 'mahalla.delete'
  | 'soliq.lookup'
  | 'receipt.view'
  | 'receipt.print'
  | 'report.export'
  | 'charge.generate'
  | 'visit.create'
  | 'insight.verdict'
  | 'insight.dismiss'
  | 'insight.restore'
  | 'insight.task_assign'
  | 'insight.task_close'
  | 'insight.task_reopen'
  | 'integrity.run'

export interface EkoAuditEntry {
  action: EkoAuditAction
  targetType:
    | 'payment' | 'talon' | 'entity' | 'charge' | 'settings' | 'kpi'
    | 'user' | 'blacklist' | 'district' | 'mahalla' | 'soliq' | 'receipt' | 'report' | 'visit' | 'insight'
    | 'system'
  targetId?: string | null
  /** tashkilot nomi — yozuv o'chirilgandan keyin ham o'qilsin */
  targetName?: string | null
  amount?: number | null
  details?: Record<string, unknown> | null
}

// Foydalanuvchi nomi keshi — har audit yozuvida DB so'rovi qilmaslik uchun.
// TTL bilan: ism o'zgarsa yangi yozuvlarda ko'p o'tmay yangi ism ko'rinadi.
const NAME_TTL_MS = 10 * 60 * 1000
const nameCache = new Map<string, { name: string; at: number }>()

async function resolveActorName(actor: EkoUserPayload): Promise<string> {
  const cached = nameCache.get(actor.id)
  if (cached && Date.now() - cached.at < NAME_TTL_MS) return cached.name
  let name = actor.email || '—'
  try {
    const u = await (prisma as any).ekoHisobUser.findUnique({
      where: { id: actor.id },
      select: { fullName: true },
    })
    if (u?.fullName) name = u.fullName
  } catch { /* jurnal uchun nom muhim emas — email qoladi */ }
  nameCache.set(actor.id, { name, at: Date.now() })
  if (nameCache.size > 2000) nameCache.delete(nameCache.keys().next().value as string)
  return name
}

/** Audit yozuvi qo'shadi. Hech qachon xato tashlamaydi. */
export async function logEkoAudit(
  actor: EkoUserPayload | null | undefined,
  entry: EkoAuditEntry,
): Promise<void> {
  try {
    if (!actor?.orgId) return
    const userName = await resolveActorName(actor)
    await (prisma as any).ekoHisobAuditLog.create({
      data: {
        orgId: actor.orgId,
        userId: actor.id || null,
        userName,
        action: entry.action,
        targetType: entry.targetType,
        targetId: entry.targetId ?? null,
        targetName: entry.targetName ?? null,
        amount: entry.amount ?? null,
        details: entry.details ?? undefined,
      },
    })
  } catch (err: any) {
    console.warn('[EkoAudit] jurnalga yozilmadi:', err?.message ?? err)
  }
}
