// Sement ma'lumot ombori (Postgres). Eski SEMENT'ning db.json o'rniga: har tashkilot = bitta qator.
// To'qnashuvsiz yozish: holatni o'qish→birlashtirish→yozish BITTA tranzaksiyada, qator qulflanadi
// (SELECT ... FOR UPDATE) — ikki xodim bir vaqtda saqlasa, ular navbat bilan bajariladi.

import { Prisma } from '@prisma/client'
import { prisma } from '../../lib/prisma'
import { diffState, AuditUser } from './lib/audit'
import { State } from './lib/stateMerge'
import { pushLog, touchedBetween } from './lib/statePatch'

const db: any = prisma

export interface AccountRow { slug: string; name: string; state: State; version: number; disabled: boolean }

const toRow = (r: any): AccountRow => ({
  slug: r.slug, name: r.name, state: (r.state && typeof r.state === 'object' ? r.state : {}) as State,
  version: Number(r.version || 0), disabled: !!r.disabled,
})

export async function getAccount(slug: string): Promise<AccountRow | null> {
  const r = await db.sementAccount.findUnique({ where: { slug } })
  return r ? toRow(r) : null
}

export async function listAccounts(): Promise<AccountRow[]> {
  const rows = await db.sementAccount.findMany({ orderBy: { createdAt: 'asc' } })
  return rows.map(toRow)
}

export async function createAccount(slug: string, name: string, state: State): Promise<void> {
  await db.sementAccount.create({ data: { slug, name, state, version: Date.now() } })
}

/** Zaxira nusxa (tozalash/o'chirishdan oldin majburiy). Zaxira id sini qaytaradi. */
export async function forceBackup(slug: string, reason: string, tx: any = db): Promise<string> {
  const r = await tx.sementAccount.findUnique({ where: { slug } })
  if (!r) throw new Error('Tashkilot topilmadi')
  const b = await tx.sementBackup.create({ data: { slug, reason, state: r.state } })
  return b.id
}

/**
 * Holatni qulf ostida o'zgartirish: fn(joriy holat, versiya) → yangi holat (yoki null = o'zgarishsiz).
 * Audit yozuvlari ham shu tranzaksiyada saqlanadi.
 */
export async function mutateState<T>(
  slug: string,
  fn: (row: AccountRow, tx: any) => Promise<{ next: State; extra: T; auditUser?: AuditUser } | { abort: T }>,
): Promise<{ version: number; extra: T; next: State } | { abort: T } | null> {
  return db.$transaction(async (tx: any) => {
    const locked: any[] = await tx.$queryRaw(Prisma.sql`SELECT slug FROM sement_accounts WHERE slug = ${slug} FOR UPDATE`)
    if (!locked.length) return null
    const row = toRow(await tx.sementAccount.findUnique({ where: { slug } }))
    const res = await fn(row, tx)
    if ('abort' in res) return { abort: res.abort }
    const version = Math.max(Date.now(), row.version + 1)
    // Qaysi qatorlar o'zgargani — boshqa ochiq sahifalar faqat shularni so'rab oladi
    const next = { ...res.next, __log: pushLog(row.state.__log, row.version, version, touchedBetween(row.state, res.next)) }
    await tx.sementAccount.update({ where: { slug }, data: { state: next, version: BigInt(version), updatedAt: new Date() } })
    if (res.auditUser) {
      const entries = diffState(row.state, res.next, res.auditUser)
      if (entries.length) {
        await tx.sementAudit.createMany({ data: entries.map(e => ({ slug, ts: BigInt(e.ts), entry: e })) })
      }
    }
    return { version, extra: res.extra, next }
  }, { timeout: 20000 })
}

export async function setDisabled(slug: string, disabled: boolean): Promise<boolean> {
  const r = await db.sementAccount.updateMany({ where: { slug }, data: { disabled } })
  return r.count > 0
}

export async function deleteAccount(slug: string): Promise<void> {
  await db.sementAccount.delete({ where: { slug } })
}

export async function readAudit(slug: string, limit: number): Promise<any[]> {
  const rows = await db.sementAudit.findMany({ where: { slug }, orderBy: { ts: 'desc' }, take: limit })
  return rows.map((r: any) => r.entry)
}

export async function listBackups(slug: string): Promise<{ id: string; reason: string; createdAt: Date }[]> {
  return db.sementBackup.findMany({
    where: { slug }, orderBy: { createdAt: 'desc' }, take: 50, select: { id: true, reason: true, createdAt: true },
  })
}
