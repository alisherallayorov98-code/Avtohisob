// Buxgalteriya / ETTN — mijozlar (xaridorlar), ularning tushirish manzillari va fakturadan olingan rekvizitlari.
//
// Manzil holati (aniq / tekshirish kerak) — lib/customerProfile.ts. Yangi mijoz fakturadan paydo bo'lganda
// (yoki manzili hali aniq bo'lmasa) fonda avtomatik tekshiriladi: Soliq bazasi → ELEX fakturasidagi rasmiy kod →
// faktura matnidan taxmin. Foydalanuvchi tasdiqlagan manzil hech qachon avtomatik almashtirilmaydi.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, digitsOnly } from '../lib/buxCommon'
import { searchCompanyByTin, soliqConfigured } from '../lib/soliqApi'
import { guessRegion } from '../lib/addressGuess'
import { resolveStreetHouse, formatStreetHouse } from '../lib/streetHouse'
import {
  CustomerAddress, CustomerDetails, AddressSource, addressStatus, applySuggestedAddress, mergeDetails, isValidSoato,
  hasLegalForm, shouldUseOfficialName,
} from '../lib/customerProfile'
import { loadSettings } from './settings'

export type { CustomerAddress } from '../lib/customerProfile'

const SOURCES: AddressSource[] = ['soliq', 'elex', 'manual', 'ettn', 'invoice', 'import']

export function cleanAddresses(list: unknown): CustomerAddress[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: CustomerAddress[] = []
  for (const a of list as any[]) {
    const street = String(a?.street || '').replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150)
    const house = String(a?.house || '').replace(/[,;]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 30)
    const addressText = (String(a?.addressText || '').trim() || formatStreetHouse({ street, house })).slice(0, 300)
    if (!addressText) continue
    const item: CustomerAddress = { addressText, oblastCode: String(a?.oblastCode || '1726'), rayonCode: String(a?.rayonCode || '1') }
    if (street || house) { item.street = street; item.house = house }
    // Tuman berilmagan bo'lsa standart '1' qo'yiladi — bu taxmin, tekshirish kerak
    if (a?.verified === false || !a?.rayonCode) item.verified = false
    else if (a?.verified === true) item.verified = true
    if (SOURCES.includes(a?.src)) item.src = a.src
    const k = `${item.addressText}|${item.oblastCode}|${item.rayonCode}|${street}|${house}`
    if (seen.has(k)) continue
    seen.add(k); out.push(item)
  }
  return out.slice(0, 50)
}

/** Mijozga yuborishda: har bir manzilga ko'cha/uy (saqlanmagan bo'lsa matndan ajratilgan) */
export function presentAddresses(list: unknown): CustomerAddress[] {
  return cleanAddresses(list).map(a => ({ ...a, ...resolveStreetHouse(a) }))
}

/** Soliq'dan to'ldirish kerakmi: nomda huquqiy shakl yo'q yoki rahbar / QQS kodi bo'sh (faqat 9 xonali STIR — korxona) */
export function needsProfile(c: any): boolean {
  if (String(c?.tin || '').length !== 9) return false
  const d = (c?.details || {}) as CustomerDetails
  return !hasLegalForm(c?.name) || !d.director || !d.vatCode
}

const AUTO_SOURCES: AddressSource[] = ['soliq', 'elex', 'invoice']
const RECHECK_MS = 24 * 3600_000

/**
 * Mijozni STIR bo'yicha yaratish/yangilash.
 * - Foydalanuvchi tasdiqlagan manzil (qo'lda, ETTN'da) — ro'yxat boshiga (oxirgi ishlatilgan — birinchi).
 * - Avtomatik topilgan manzil (Soliq, faktura) — faqat aniq manzil yo'q bo'lsa (applySuggestedAddress).
 * - details — fakturadagi rekvizitlar (bo'sh qiymat eskisini o'chirmaydi).
 * Faktura orqali kelgan va manzili hali aniq bo'lmagan mijoz fonda avtomatik tekshiriladi.
 */
export async function upsertCustomer(orgId: string, tinRaw: string, name: string, address?: CustomerAddress | null, source = 'manual', details?: CustomerDetails | null) {
  const tin = digitsOnly(tinRaw)
  if (!tin) return null
  const auto = address ? AUTO_SOURCES.includes(address.src as AddressSource) : false
  const ex = await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })
  let saved: any
  if (!ex) {
    saved = await (prisma as any).buxCustomer.create({
      data: { orgId, tin, name: (name || tin).slice(0, 250), addresses: address ? cleanAddresses([address]) : [], source, details: mergeDetails({}, details) },
    })
  } else {
    const data: any = {}
    // Yangi nom to'liqroq bo'lsa (huquqiy shakl bilan: "..." MCHJ) — almashtiriladi; qo'lda yozilgan to'liq nom bosilmaydi
    if (name && shouldUseOfficialName(ex.name, name, ex.tin)) data.name = name.slice(0, 250)
    if (address) {
      const cur = cleanAddresses(ex.addresses)
      const next = auto ? applySuggestedAddress(cur, cleanAddresses([address])[0]) : cleanAddresses([{ ...address, verified: true }, ...cur])
      if (next) data.addresses = next
    }
    if (details) {
      const merged = mergeDetails(ex.details, details)
      if (JSON.stringify(merged) !== JSON.stringify(ex.details || {})) data.details = merged
    }
    saved = Object.keys(data).length ? await (prisma as any).buxCustomer.update({ where: { id: ex.id }, data }) : ex
  }
  if (source === 'invoice' && (!addressStatus(saved.addresses).ok || needsProfile(saved)) && (!saved.checkedAt || Date.now() - new Date(saved.checkedAt).getTime() > RECHECK_MS)) {
    enqueueAutoFix(orgId, saved.id)
  }
  return saved
}

// Fon navbati — bir vaqtda bitta so'rov (Soliq API'ni ko'p faktura yuklanganda ham bosib yubormaslik uchun)
let chain: Promise<unknown> = Promise.resolve()
const queued = new Set<string>()
function enqueueAutoFix(orgId: string, id: string) {
  if (queued.has(id)) return
  queued.add(id)
  chain = chain.then(async () => {
    try {
      const c = await (prisma as any).buxCustomer.findFirst({ where: { id, orgId } })
      if (c) await autoFixCustomer(orgId, c, await loadSettings(orgId))
    } catch { /* fon ishi — xato mijozga ta'sir qilmaydi */ } finally { queued.delete(id) }
  })
}

export type AutoFixResult = 'ok' | 'fixed' | 'manual'

/**
 * Bitta mijozni avtomatik to'g'rilash. Manzil: Soliq → ELEX fakturasi → faktura matnidan taxmin.
 * Soliq'dan yana: rasmiy nom (huquqiy shakl bilan), rahbar F.I.Sh., QQS kodi.
 */
export async function autoFixCustomer(orgId: string, c: any, settings: any): Promise<AutoFixResult> {
  let addresses = cleanAddresses(c.addresses)
  const addrWasOk = addressStatus(addresses).ok
  if (addrWasOk && !needsProfile(c)) return 'ok'
  const data: any = { checkedAt: new Date() }
  const apply = (a: CustomerAddress) => { const n = applySuggestedAddress(addresses, a); if (n) { addresses = n; data.addresses = n } }

  if (soliqConfigured(settings)) {
    const info = await searchCompanyByTin(c.tin, settings).catch(() => null)
    if (info) {
      if (shouldUseOfficialName(c.name, info.name, c.tin)) data.name = info.name.slice(0, 250)
      const merged = mergeDetails(c.details, { director: info.director || '', vatCode: info.vatCode || '' })
      if (JSON.stringify(merged) !== JSON.stringify(c.details || {})) data.details = merged
      if (info.address) {
        apply({
          addressText: info.address.slice(0, 300), oblastCode: info.oblastCode, rayonCode: info.rayonCode,
          verified: info.exact !== false && isValidSoato(info.oblastCode, info.rayonCode), src: 'soliq',
        })
      }
    }
  }
  if (!addressStatus(addresses).ok) {
    const inv = await (prisma as any).buxInvoice.findFirst({
      where: { orgId, buyerTin: c.tin, buyerOblastCode: { not: null }, buyerRayonCode: { not: null } }, orderBy: { invoiceDate: 'desc' },
    })
    if (inv && isValidSoato(inv.buyerOblastCode, inv.buyerRayonCode)) {
      apply({ addressText: (inv.buyerAddress || '').slice(0, 300), oblastCode: inv.buyerOblastCode, rayonCode: inv.buyerRayonCode, verified: true, src: 'elex' })
    }
  }
  if (!addresses.length) {
    const inv = await (prisma as any).buxInvoice.findFirst({ where: { orgId, buyerTin: c.tin, buyerAddress: { not: null } }, orderBy: { invoiceDate: 'desc' } })
    if (inv?.buyerAddress) {
      const g = guessRegion(inv.buyerAddress, settings?.loadingOblast || '1726')
      apply({ addressText: inv.buyerAddress.slice(0, 300), oblastCode: g.oblastCode, rayonCode: g.rayonCode || '', verified: false, src: 'invoice' })
    }
  }
  await (prisma as any).buxCustomer.update({ where: { id: c.id }, data })
  if (!addressStatus(addresses).ok) return 'manual'
  return !addrWasOk || data.name || data.details ? 'fixed' : 'ok'
}

export async function listCustomers(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const q = String(req.query.q || '').trim()
    const want = String(req.query.status || '')
    const where: any = { orgId }
    if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { tin: { contains: q.replace(/\D/g, '') || q } }]
    const [rows, stats] = await Promise.all([
      (prisma as any).buxCustomer.findMany({ where, orderBy: { name: 'asc' }, take: 2000 }),
      (prisma as any).buxInvoice.groupBy({ by: ['buyerTin'], where: { orgId }, _count: { _all: true }, _max: { invoiceDate: true } }),
    ])
    const byTin = new Map<string, any>(stats.map((s: any) => [s.buyerTin, s]))
    const all = rows.map((c: any) => {
      const st = addressStatus(c.addresses)
      const s = byTin.get(c.tin)
      return { ...c, addresses: presentAddresses(c.addresses), details: c.details || {}, addressOk: st.ok, addressIssue: st.issue, invoiceCount: s?._count?._all || 0, lastInvoiceDate: s?._max?.invoiceDate || null }
    })
    const counts = { all: all.length, ok: all.filter((c: any) => c.addressOk).length, check: all.filter((c: any) => !c.addressOk).length }
    const data = want === 'ok' ? all.filter((c: any) => c.addressOk) : want === 'check' ? all.filter((c: any) => !c.addressOk) : all
    res.json({ success: true, data, counts, soliq: soliqConfigured(await loadSettings(orgId)) })
  } catch (err) { next(err) }
}

export async function saveCustomer(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = req.body || {}
    const tin = digitsOnly(b.tin)
    if (tin.length !== 9 && tin.length !== 14) throw new BuxError("STIR 9 xonali (yoki JShShIR 14 xonali) bo'lishi kerak")
    const name = String(b.name || '').trim().slice(0, 250)
    if (!name) throw new BuxError('Mijoz nomi kiritilishi shart')
    // Foydalanuvchi o'zgartirgan manzil (verified belgisi yo'q) — tasdiqlangan; tegilmagan taxmin taxminligicha qoladi
    const addresses = cleanAddresses((Array.isArray(b.addresses) ? b.addresses : []).map((a: any) => (a?.verified === false ? a : { ...a, verified: true, src: a?.src || 'manual' })))
    const details = b.details !== undefined ? mergeDetails({}, b.details) : undefined
    const id = req.params.id
    if (id) {
      const ex = await (prisma as any).buxCustomer.findFirst({ where: { id, orgId } })
      if (!ex) throw new BuxError('Mijoz topilmadi', 404)
      if (ex.tin !== tin && await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })) throw new BuxError('Bu STIR bilan mijoz allaqachon bor', 409)
      const c = await (prisma as any).buxCustomer.update({ where: { id }, data: { tin, name, addresses, ...(details ? { details } : {}) } })
      res.json({ success: true, data: c }); return
    }
    if (await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })) throw new BuxError('Bu STIR bilan mijoz allaqachon bor', 409)
    const c = await (prisma as any).buxCustomer.create({ data: { orgId, tin, name, addresses, source: 'manual', details: details || {} } })
    res.status(201).json({ success: true, data: c })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Taxminiy manzilni bir bosishda tasdiqlash (asosiy manzilga aylanadi) */
export async function confirmCustomerAddress(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ex = await (prisma as any).buxCustomer.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Mijoz topilmadi', 404)
    const list = cleanAddresses(ex.addresses)
    const i = Math.max(0, Number(req.body?.index) || 0)
    const a = list[i]
    if (!a) throw new BuxError('Manzil topilmadi', 404)
    if (!isValidSoato(a.oblastCode, a.rayonCode)) throw new BuxError("Avval viloyat va tumanni to'g'ri tanlang (tahrirlash orqali)", 422)
    const addresses = [{ ...a, verified: true, src: 'manual' as const }, ...list.filter((_, j) => j !== i)]
    const c = await (prisma as any).buxCustomer.update({ where: { id: ex.id }, data: { addresses } })
    res.json({ success: true, data: c, message: 'Manzil tasdiqlandi' })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Manzili aniq bo'lmagan barcha mijozlarni avtomatik tekshirish (Soliq + fakturalar) */
export async function autoFixCustomers(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const settings = await loadSettings(orgId)
    const rows = await (prisma as any).buxCustomer.findMany({ where: { orgId }, orderBy: { updatedAt: 'desc' }, take: 2000 })
    const todo = rows.filter((c: any) => !addressStatus(c.addresses).ok || needsProfile(c)).slice(0, 300)
    const result = { checked: todo.length, fixed: 0, manual: 0 }
    let at = 0
    const worker = async () => {
      while (at < todo.length) {
        const c = todo[at++]
        const r = await autoFixCustomer(orgId, c, settings).catch(() => 'manual' as AutoFixResult)
        if (r === 'fixed') result.fixed++
        else if (r === 'manual') result.manual++
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    res.json({
      success: true, data: { ...result, soliq: soliqConfigured(settings) },
      message: todo.length ? `${result.fixed} ta mijoz yangilandi (rasmiy nom, rekvizitlar, manzil)` + (result.manual ? `, ${result.manual} tasining manzilini qo'lda tekshiring` : '') : "Hamma mijozlar to'liq",
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function deleteCustomer(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ex = await (prisma as any).buxCustomer.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Mijoz topilmadi', 404)
    await (prisma as any).buxCustomer.delete({ where: { id: ex.id } })
    res.json({ success: true, message: "Mijoz o'chirildi" })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Soliq bazasidan STIR bo'yicha qidirish; topilsa mijozlar ro'yxatiga saqlanadi */
export async function lookupCustomer(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const tin = digitsOnly(req.params.tin)
    const local = await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })
    const settings = await loadSettings(orgId)
    if (!soliqConfigured(settings)) {
      res.json({ success: true, data: { local, soliq: null, configured: false } }); return
    }
    let soliq = null
    try { soliq = await searchCompanyByTin(tin, settings) } catch (e: any) { throw new BuxError(e?.message || 'Soliq bazasiga ulanib bo\'lmadi', 502) }
    let saved = local
    if (soliq) {
      const addr: CustomerAddress | null = soliq.address
        ? { addressText: soliq.address, oblastCode: soliq.oblastCode, rayonCode: soliq.rayonCode, verified: soliq.exact !== false && isValidSoato(soliq.oblastCode, soliq.rayonCode), src: 'soliq' }
        : null
      saved = await upsertCustomer(orgId, tin, soliq.name, addr, 'soliq', { director: soliq.director || '', vatCode: soliq.vatCode || '' })
    }
    res.json({ success: true, data: { local: saved, soliq, configured: true } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
