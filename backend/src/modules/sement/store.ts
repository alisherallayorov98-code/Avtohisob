// Sement ma'lumot ombori (Postgres). Ikki ko'rinishi bor:
//   • `rowsAt` bor  — ro'yxat yozuvlari `sement_rows`da (har yozuv alohida qator), qolgani `state`da. Saqlashda faqat
//     tegilgan qatorlar o'qiladi va yoziladi, shuning uchun hajm chegarasi yo'q.
//   • `rowsAt` null — hammasi `state` JSON'ida (eski usul). Dastur birinchi murojaatda o'zi ko'chiradi (`convertToRows`).
// To'qnashuvsiz yozish: tashkilot qatori qulflanadi (SELECT ... FOR UPDATE) — bir vaqtdagi saqlashlar navbat bilan bajariladi.

import { Prisma } from '@prisma/client'
import { prisma } from '../../lib/prisma'
import { diffState, AuditUser } from './lib/audit'
import { State } from './lib/stateMerge'
import { Delta, pushLog, touchedBetween } from './lib/statePatch'
import { fixRowIds, isRowColl, joinState, ridOf, ROW_COLLS, sameState, splitState } from './lib/rowSplit'

const db: any = prisma

/** `state` — eski usulda butun holat, yangi usulda ro'yxatlarsiz qismi (`rowsAt` bilan farqlanadi) */
export interface AccountRow { slug: string; name: string; state: State; version: number; disabled: boolean; rowsAt: number }

const toRow = (r: any): AccountRow => ({
  slug: r.slug, name: r.name, state: (r.state && typeof r.state === 'object' ? r.state : {}) as State,
  version: Number(r.version || 0), disabled: !!r.disabled, rowsAt: Number(r.rowsAt || 0),
})

/** Tashkilotning o'zi (xodimlar, sozlama). Yozuvlar kerak bo'lsa — `getFullState`. */
export async function getAccount(slug: string, tx: any = db): Promise<AccountRow | null> {
  const r = await tx.sementAccount.findUnique({ where: { slug } })
  return r ? toRow(r) : null
}

/** Faqat versiya — ochiq sahifalar har necha soniyada so'raydi, holat o'qilmasin */
export async function getVersion(slug: string): Promise<{ version: number; disabled: boolean } | null> {
  const r = await db.sementAccount.findUnique({ where: { slug }, select: { version: true, disabled: true } })
  return r && { version: Number(r.version), disabled: r.disabled }
}

async function loadRows(tx: any, slug: string, colls?: string[]): Promise<{ coll: string; data: any }[]> {
  return tx.$queryRaw(Prisma.sql`SELECT coll, data FROM sement_rows WHERE slug = ${slug} AND NOT deleted
    ${colls ? Prisma.sql`AND coll = ANY(${colls})` : Prisma.empty} ORDER BY pos`)
}

const fullOf = async (tx: any, acc: AccountRow): Promise<State> => (acc.rowsAt ? joinState(acc.state, await loadRows(tx, acc.slug)) : acc.state)

export async function getFullState(slug: string): Promise<AccountRow | null> {
  return db.$transaction(async (tx: any) => {
    const acc = await getAccount(slug, tx)
    return acc && { ...acc, state: await fullOf(tx, acc) }
  }, { timeout: 60000, isolationLevel: 'RepeatableRead' }) // versiya va yozuvlar bir lahzaniki bo'lsin
}

export interface AccountStats { slug: string; name: string; disabled: boolean; version: number; workers: any[]; counts: Record<string, number>; debtTotal: number }

export async function listAccounts(): Promise<AccountStats[]> {
  const out: AccountStats[] = []
  for (const r of await db.sementAccount.findMany({ orderBy: { createdAt: 'asc' } })) {
    const a = toRow(r), counts: Record<string, number> = {}
    let debts: any[] = Array.isArray(a.state.debt_rows) ? a.state.debt_rows : []
    if (a.rowsAt) {
      const c: any[] = await db.$queryRaw(Prisma.sql`SELECT coll, count(*)::int AS n FROM sement_rows WHERE slug = ${a.slug} AND NOT deleted GROUP BY coll`)
      c.forEach(x => { counts[x.coll] = x.n })
      debts = (await loadRows(db, a.slug, ['debt_rows'])).map(x => x.data)
    } else for (const k of ROW_COLLS) counts[k] = Array.isArray(a.state[k]) ? a.state[k].length : 0
    out.push({
      slug: a.slug, name: a.name, disabled: a.disabled, version: a.version, counts,
      workers: Array.isArray(a.state.workers) ? a.state.workers : [],
      debtTotal: debts.reduce((t, d) => t + Math.max(0, Number(d.amount || 0) - Number(d.paid || 0)), 0),
    })
  }
  return out
}

export async function createAccount(slug: string, name: string, state: State, audit: any[] = []): Promise<void> {
  await db.$transaction([
    db.sementAccount.create({ data: { slug, name, state, version: Date.now() } }),
    ...(audit.length ? [db.sementAudit.createMany({ data: audit.map(e => ({ slug, ts: BigInt(e.ts), entry: e })) })] : []),
  ])
}

/** Zaxira nusxa (tozalash/o'chirish/ko'chirishdan oldin majburiy). Zaxira id sini qaytaradi. */
export async function forceBackup(slug: string, reason: string, tx: any = db): Promise<string> {
  const acc = await getAccount(slug, tx)
  if (!acc) throw new Error('Tashkilot topilmadi')
  const b = await tx.sementBackup.create({ data: { slug, reason, state: await fullOf(tx, acc) } })
  return b.id
}

// ── Qatorlarni yozish ────────────────────────────────────────────────────────
const CHUNK = 4000
async function upsertRows(tx: any, slug: string, rows: { coll: string; rid: string; data: any }[], ver: number): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) {
    const json = JSON.stringify(rows.slice(i, i + CHUNK))
    // Tartib (pos) kiritilgan ketma-ketlikda beriladi; mavjud qator o'z joyida qoladi
    await tx.$executeRaw(Prisma.sql`
      INSERT INTO sement_rows (slug, coll, rid, data, ver)
      SELECT ${slug}, t.e->>'coll', t.e->>'rid', t.e->'data', ${BigInt(ver)}
      FROM jsonb_array_elements(${json}::jsonb) WITH ORDINALITY AS t(e, n) ORDER BY t.n
      ON CONFLICT (slug, coll, rid) DO UPDATE SET data = EXCLUDED.data, ver = EXCLUDED.ver, deleted = false`)
  }
}

/** Eski va yangi holat farqini jadvalga yozadi. Qaytaradi: ro'yxat bo'lmagan qaysi bo'limlar o'zgardi. */
async function writeDiff(tx: any, slug: string, oldS: State, next: State, ver: number): Promise<string[]> {
  const ups: { coll: string; rid: string; data: any }[] = [], sections: string[] = []
  for (const [key, ids] of Object.entries(touchedBetween(oldS, next))) {
    if (!isRowColl(key)) { sections.push(key); continue }
    const byId = new Map((next[key] || []).map((r: any) => [r.id, r])), dels: string[] = []
    const list = ids === '*' ? [...new Set([...(oldS[key] || []), ...(next[key] || [])].map((r: any) => r.id))] : ids
    for (const id of list) byId.has(id) ? ups.push({ coll: key, rid: ridOf(id), data: byId.get(id) }) : dels.push(ridOf(id))
    if (dels.length) await tx.$executeRaw(Prisma.sql`UPDATE sement_rows SET data = NULL, deleted = true, ver = ${BigInt(ver)} WHERE slug = ${slug} AND coll = ${key} AND rid = ANY(${dels})`)
  }
  await upsertRows(tx, slug, ups, ver)
  return sections
}

/** Saqlash uchun kerakli qismi: ro'yxatsiz bo'limlar + faqat o'zgarayotgan qatorlar */
async function partialOf(tx: any, acc: AccountRow, changes: any[]): Promise<State> {
  const whole = new Set<string>(), some = new Map<string, Set<string>>()
  for (const c of changes) {
    if (!c || typeof c.key !== 'string' || !isRowColl(c.key)) continue
    if ('val' in c || c.map || c.list || c.key === 'salary_payments') whole.add(c.key) // oylik: xodimning jami to'lovi qayta sanaladi
    const s = some.get(c.key) || new Set<string>()
    for (const x of [...(Array.isArray(c.up) ? c.up : []), ...(Array.isArray(c.set) ? c.set : [])]) if (x?.id !== undefined) s.add(ridOf(x.id))
    for (const id of Array.isArray(c.del) ? c.del : []) s.add(ridOf(id))
    some.set(c.key, s)
  }
  const out: State = { ...acc.state }
  for (const k of some.keys()) out[k] = []
  if (whole.size) for (const r of await loadRows(tx, acc.slug, [...whole])) out[r.coll].push(r.data)
  for (const [k, ids] of some) {
    if (whole.has(k) || !ids.size) continue
    const got: any[] = await tx.$queryRaw(Prisma.sql`SELECT data FROM sement_rows WHERE slug = ${acc.slug} AND coll = ${k} AND rid = ANY(${[...ids]}) AND NOT deleted ORDER BY pos`)
    out[k] = got.map(r => r.data)
  }
  return out
}

/** `base` versiyadan keyin o'zgargan hamma narsa (yangi usul). Juda ko'p yoki juda eski bo'lsa — null: to'liq yuklash kerak. */
const DELTA_MAX = 3000
export async function deltaSince(slug: string, base: number, tx: any = db): Promise<{ version: number; delta: Delta | null } | null> {
  const acc = await getAccount(slug, tx)
  if (!acc) return null
  if (!acc.rowsAt || !base || base < acc.rowsAt || base > acc.version) return { version: acc.version, delta: null }
  const rows: any[] = await tx.$queryRaw(Prisma.sql`SELECT coll, rid, data, deleted FROM sement_rows WHERE slug = ${slug} AND ver > ${BigInt(base)} ORDER BY pos LIMIT ${DELTA_MAX + 1}`)
  if (rows.length > DELTA_MAX) return { version: acc.version, delta: null }
  const d: Delta = { rows: {}, vals: {} }
  for (const r of rows) {
    const c = (d.rows[r.coll] ||= { up: [], del: [] })
    r.deleted ? c.del.push(JSON.parse(r.rid)) : c.up.push(r.data)
  }
  for (const [k, v] of Object.entries((acc.state.__sv || {}) as Record<string, number>)) if (v > base && acc.state[k] !== undefined) d.vals[k] = acc.state[k]
  return { version: acc.version, delta: d }
}

/**
 * Holatni qulf ostida o'zgartirish: fn(joriy holat, versiya) → yangi holat (yoki abort = o'zgarishsiz).
 * `opts.changes` berilsa fn'ga faqat shu o'zgarishlarga tegishli qatorlar keladi (yangi usulda).
 * Audit yozuvlari ham shu tranzaksiyada saqlanadi.
 */
export async function mutateState<T>(
  slug: string,
  fn: (row: AccountRow, tx: any) => Promise<{ next: State; extra: T; auditUser?: AuditUser } | { abort: T }>,
  opts: { changes?: any[]; since?: number } = {},
): Promise<{ version: number; extra: T; next: State; delta?: Delta | null } | { abort: T } | null> {
  return db.$transaction(async (tx: any) => {
    const locked: any[] = await tx.$queryRaw(Prisma.sql`SELECT slug FROM sement_accounts WHERE slug = ${slug} FOR UPDATE`)
    if (!locked.length) return null
    const acc = (await getAccount(slug, tx))!
    const row = { ...acc, state: !acc.rowsAt ? acc.state : opts.changes ? await partialOf(tx, acc, opts.changes) : await fullOf(tx, acc) }
    const res = await fn(row, tx)
    if ('abort' in res) return { abort: res.abort }
    const version = Math.max(Date.now(), row.version + 1)
    let next = res.next, stored: State
    if (acc.rowsAt) {
      next = fixRowIds(next)
      const sections = await writeDiff(tx, slug, row.state, next, version)
      stored = Object.fromEntries(Object.entries(next).filter(([k]) => !isRowColl(k)))
      stored.__sv = { ...(acc.state.__sv || {}), ...Object.fromEntries(sections.map(k => [k, version])) }
    } else {
      // Qaysi qatorlar o'zgargani — boshqa ochiq sahifalar faqat shularni so'rab oladi
      stored = next = { ...next, __log: pushLog(row.state.__log, row.version, version, touchedBetween(row.state, next)) }
    }
    await tx.sementAccount.update({ where: { slug }, data: { state: stored, version: BigInt(version), updatedAt: new Date() } })
    if (res.auditUser) {
      const entries = diffState(row.state, next, res.auditUser)
      if (entries.length) {
        await tx.sementAudit.createMany({ data: entries.map(e => ({ slug, ts: BigInt(e.ts), entry: e })) })
      }
    }
    const delta = acc.rowsAt && opts.since !== undefined ? (await deltaSince(slug, opts.since, tx))!.delta : undefined
    return { version, extra: res.extra, next, delta }
  }, { timeout: 60000 })
}

// ── Eski usul ⇄ yangi usul ───────────────────────────────────────────────────
/**
 * Yozuvlarni jadvalga ko'chirish: zaxira → yozish → qayta o'qib, har yozuv va tartib aynan bir xilligini tekshirish.
 * Farq bo'lsa hammasi bekor bo'ladi (bitta tranzaksiya) va tashkilot eski usulda ishlayveradi.
 */
export async function convertToRows(slug: string): Promise<'ok' | 'skip'> {
  return db.$transaction(async (tx: any) => {
    await tx.$queryRaw(Prisma.sql`SELECT slug FROM sement_accounts WHERE slug = ${slug} FOR UPDATE`)
    const acc = await getAccount(slug, tx)
    if (!acc || acc.rowsAt || acc.state.__keepJson) return 'skip'
    const parts = splitState(acc.state)
    if (!parts) return 'skip'
    await forceBackup(slug, 'JADVALGA-KOCHIRISHDAN-OLDIN', tx)
    await tx.$executeRaw(Prisma.sql`DELETE FROM sement_rows WHERE slug = ${slug}`)
    const version = Math.max(Date.now(), acc.version + 1)
    await upsertRows(tx, slug, parts.rows, version)
    const back = joinState(parts.rest, await loadRows(tx, slug))
    if (!sameState(acc.state, back)) throw new Error("ko'chirilgan nusxa aslidan farq qildi")
    await tx.sementAccount.update({ where: { slug }, data: { state: parts.rest, rowsAt: BigInt(version), version: BigInt(version) } })
    return 'ok'
  }, { timeout: 120000 })
}

/** Orqaga: hammasini bitta JSON'ga qaytarish (dasturni eski versiyaga qaytarishdan OLDIN bajariladi) */
export async function convertToJson(slug: string): Promise<boolean> {
  return db.$transaction(async (tx: any) => {
    await tx.$queryRaw(Prisma.sql`SELECT slug FROM sement_accounts WHERE slug = ${slug} FOR UPDATE`)
    const acc = await getAccount(slug, tx)
    if (!acc) return false
    const { __sv, ...state } = await fullOf(tx, acc)
    const version = Math.max(Date.now(), acc.version + 1)
    if (acc.rowsAt) await forceBackup(slug, 'JSONGA-QAYTARISHDAN-OLDIN', tx)
    await tx.sementAccount.update({ where: { slug }, data: { state: { ...state, __keepJson: true }, rowsAt: null, version: BigInt(version) } })
    return true
  }, { timeout: 120000 })
}

export async function allowRows(slug: string): Promise<void> {
  await db.$executeRaw(Prisma.sql`UPDATE sement_accounts SET state = state - '__keepJson' WHERE slug = ${slug}`)
}

// Deploy paytida eski jarayon hali yozayotgan bo'lishi mumkin — ko'chirish server turg'un bo'lgach boshlanadi
const SETTLE_MS = Number(process.env.SEMENT_ROWS_DELAY_MS || 5 * 60 * 1000)
const failedAt = new Map<string, number>()
export async function ensureRows(acc: { slug: string; rowsAt: number; state: State }): Promise<void> {
  if (acc.rowsAt || acc.state.__keepJson || process.uptime() * 1000 < SETTLE_MS) return
  if (Date.now() - (failedAt.get(acc.slug) || 0) < 60 * 60 * 1000) return
  try {
    if (await convertToRows(acc.slug) !== 'ok') failedAt.set(acc.slug, Date.now())
  } catch (e: any) {
    failedAt.set(acc.slug, Date.now())
    console.error("[sement] yozuvlarni jadvalga ko'chirish bajarilmadi, eski usul davom etadi:", String(e?.message || e).slice(0, 200))
  }
}

export async function setDisabled(slug: string, disabled: boolean): Promise<boolean> {
  const r = await db.sementAccount.updateMany({ where: { slug }, data: { disabled } })
  return r.count > 0
}

export async function deleteAccount(slug: string): Promise<void> {
  await db.$transaction([db.sementRow.deleteMany({ where: { slug } }), db.sementAccount.delete({ where: { slug } })])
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
