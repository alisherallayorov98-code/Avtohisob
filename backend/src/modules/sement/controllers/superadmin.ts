// Sayt egasi (AutoHisob super_admin) uchun tashkilotlarni boshqarish.
// Xavfli amallar (tozalash/o'chirish): faqat aniq slug + confirmPhrase + OLDINDAN majburiy zaxira nusxa.

import { Response } from 'express'
import bcrypt from 'bcrypt'
import { SementRequest } from '../middleware/sementAuth'
import { listAccounts, getAccount, createAccount, mutateState, setDisabled, forceBackup, deleteAccount, listBackups, convertToJson, convertToRows, allowRows } from '../store'
import { demoData } from '../lib/demo'
import { EMPTY_STATE, REF_STATE, sanitizeSlug } from '../lib/emptyState'

const fail = (res: Response, status: number, error: string) => res.status(status).json({ ok: false, error })

// GET /sa/accounts
export async function list(_req: SementRequest, res: Response): Promise<void> {
  const rows = await listAccounts()
  res.json({
    ok: true,
    accounts: rows.map(a => ({
      account: a.slug, name: a.name, disabled: a.disabled, updatedAt: a.version,
      workers: a.workers.length, admins: a.workers.filter(w => (w.role || '') === 'admin').map(w => w.name),
      customers: a.counts.customers || 0, sales: a.counts.sales_rows || 0, recv: a.counts.recv_rows || 0, debtTotal: a.debtTotal,
    })),
  })
}

// POST /sa/accounts { account, adminName, password, name?, demo? } — demo: o'ylab topilgan ma'lumot bilan to'ldiriladi
export async function create(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.body?.account)
  const adminName = String(req.body?.adminName || '').trim()
  const password = String(req.body?.password || '')
  if (!slug) return void fail(res, 400, 'Tashkilot nomi kiritilishi shart (faqat lotin harflari, raqam, - va _)')
  if (!adminName) return void fail(res, 400, 'Admin ismi kiritilishi shart')
  if (password.length < 6) return void fail(res, 400, "Parol kamida 6 belgi bo'lishi kerak")
  if (await getAccount(slug)) return void fail(res, 409, `"${slug}" tashkiloti allaqachon mavjud`)

  const ts = Date.now()
  const demo = req.body?.demo === true ? demoData(ts, adminName) : null
  if (demo?.state.workers.some((w: any) => w.name.toLowerCase() === adminName.toLowerCase())) return void fail(res, 400, `Namunada "${adminName}" ismli xodim bor. Boshqa ism yozing`)
  const state = {
    warehouses: [{ id: 'main', name: 'Asosiy sklad' }],
    cement_types: ['450 Qoplik', '550 Qoplik', '450 Rasipnoy', '550 Rasipnoy'],
    ...EMPTY_STATE, ...REF_STATE, ...demo?.state,
    workers: [{
      id: ts, createdAt: ts, name: adminName, password: await bcrypt.hash(password, 10),
      role: 'admin', salary: 0, paid: 0, position: 'Boshqaruvchi', phone: '', note: '',
    }, ...(demo?.state.workers || [])],
  }
  await createAccount(slug, String(req.body?.name || slug).slice(0, 100), state, demo?.audit)
  res.json({ ok: true, account: slug, adminName })
}

// POST /sa/accounts/:acc/password { workerName, password }
export async function setPassword(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.params.acc)
  const workerName = String(req.body?.workerName || '').trim()
  const password = String(req.body?.password || '')
  if (password.length < 6) return void fail(res, 400, "Parol kamida 6 belgi bo'lishi kerak")
  const passwordHash = await bcrypt.hash(password, 10)
  const out = await mutateState<boolean>(slug, async (row) => {
    const workers: any[] = Array.isArray(row.state.workers) ? row.state.workers : []
    const idx = workers.findIndex(w => String(w.name).toLowerCase() === workerName.toLowerCase())
    if (idx === -1) return { abort: false }
    const next = { ...row.state, workers: workers.map((w, i) => (i === idx ? { ...w, password: passwordHash } : w)) }
    return { next, extra: true }
  })
  if (!out) return void fail(res, 404, 'Tashkilot topilmadi')
  if ('abort' in out) return void fail(res, 404, `"${workerName}" nomli xodim topilmadi`)
  res.json({ ok: true })
}

// POST /sa/accounts/:acc/status { disabled }
export async function setStatus(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.params.acc)
  const disabled = !!req.body?.disabled
  if (!(await setDisabled(slug, disabled))) return void fail(res, 404, 'Tashkilot topilmadi')
  res.json({ ok: true, disabled })
}

// POST /sa/accounts/:acc/wipe { confirmPhrase: 'TOZALASH', confirmAccount, keepAdmin?, keepRefs? }
export async function wipe(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.params.acc)
  if (req.body?.confirmPhrase !== 'TOZALASH' || sanitizeSlug(req.body?.confirmAccount) !== slug) {
    return void fail(res, 400, 'Tasdiq: confirmPhrase="TOZALASH" va confirmAccount=<tashkilot nomi> kerak')
  }
  const keepAdmin = req.body?.keepAdmin !== false
  const keepRefs = !!req.body?.keepRefs
  let backupId = ''
  const out = await mutateState<string[]>(slug, async (row, tx) => {
    backupId = await forceBackup(slug, 'WIPE-OLDIDAN', tx)
    const workers: any[] = Array.isArray(row.state.workers) ? row.state.workers : []
    const admins = workers.filter(w => (w.role || '') === 'admin')
    const next: any = { ...row.state, ...EMPTY_STATE }
    if (!keepRefs) Object.assign(next, REF_STATE)
    next.workers = keepAdmin ? admins.map(a => ({ ...a, paid: 0 })) : []
    delete next.__deleted
    // Eski (stale) brauzerlar saqlashga urinsa, server rad etadi va ularni yangilashga majbur qiladi
    next.__wipedAt = Date.now()
    return { next, extra: next.workers.map((w: any) => w.name) }
  })
  if (!out) return void fail(res, 404, 'Tashkilot topilmadi')
  if ('abort' in out) return void fail(res, 400, 'Bajarilmadi')
  res.json({ ok: true, backupId, keptAdmins: out.extra })
}

// POST /sa/accounts/:acc/delete { confirmPhrase: "O'CHIRISH", confirmAccount }
export async function remove(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.params.acc)
  if (req.body?.confirmPhrase !== "O'CHIRISH" || sanitizeSlug(req.body?.confirmAccount) !== slug) {
    return void fail(res, 400, 'Tasdiq: confirmPhrase="O\'CHIRISH" va confirmAccount=<tashkilot nomi> kerak')
  }
  if (!(await getAccount(slug))) return void fail(res, 404, 'Tashkilot topilmadi')
  const backupId = await forceBackup(slug, 'DELETE-OLDIDAN')
  await deleteAccount(slug)
  res.json({ ok: true, backupId })
}

// POST /sa/accounts/:acc/storage { mode: 'json' | 'rows', confirmAccount } — saqlash usulini almashtirish.
// Dasturni eski versiyaga qaytarishdan OLDIN 'json' qilinadi: eski kod jadvaldagi yozuvlarni ko'rmaydi.
export async function storage(req: SementRequest, res: Response): Promise<void> {
  const slug = sanitizeSlug(req.params.acc), mode = req.body?.mode
  if (sanitizeSlug(req.body?.confirmAccount) !== slug || !['json', 'rows'].includes(mode)) return void fail(res, 400, 'mode va confirmAccount kerak')
  if (!(await getAccount(slug))) return void fail(res, 404, 'Tashkilot topilmadi')
  if (mode === 'json') await convertToJson(slug)
  else { await allowRows(slug); await convertToRows(slug) }
  res.json({ ok: true, mode: (await getAccount(slug))!.rowsAt ? 'rows' : 'json' })
}

// GET /sa/accounts/:acc/backups
export async function backups(req: SementRequest, res: Response): Promise<void> {
  res.json({ ok: true, backups: await listBackups(sanitizeSlug(req.params.acc)) })
}

// GET /sa/me
export function saMe(req: SementRequest, res: Response): void {
  res.json({ ok: true, name: req.sementSa!.name })
}
