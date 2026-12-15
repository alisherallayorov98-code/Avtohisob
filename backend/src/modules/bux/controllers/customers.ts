// Buxgalteriya / ETTN — mijozlar (xaridorlar) va ularning tushirish manzillari.

import { Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, digitsOnly } from '../lib/buxCommon'
import { searchCompanyByTin, soliqConfigured } from '../lib/soliqApi'
import { loadSettings } from './settings'

export interface CustomerAddress { addressText: string; oblastCode: string; rayonCode: string }

export function cleanAddresses(list: unknown): CustomerAddress[] {
  if (!Array.isArray(list)) return []
  const seen = new Set<string>()
  const out: CustomerAddress[] = []
  for (const a of list as any[]) {
    const addressText = String(a?.addressText || '').trim().slice(0, 300)
    if (!addressText) continue
    const item = { addressText, oblastCode: String(a?.oblastCode || '1726'), rayonCode: String(a?.rayonCode || '1') }
    const k = `${item.addressText}|${item.oblastCode}|${item.rayonCode}`
    if (seen.has(k)) continue
    seen.add(k); out.push(item)
  }
  return out.slice(0, 50)
}

/** Mijozni STIR bo'yicha yaratish/yangilash; yangi manzil ro'yxat boshiga qo'shiladi (oxirgi ishlatilgan — birinchi) */
export async function upsertCustomer(orgId: string, tinRaw: string, name: string, address?: CustomerAddress | null, source = 'manual') {
  const tin = digitsOnly(tinRaw)
  if (!tin) return null
  const ex = await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })
  if (!ex) {
    return (prisma as any).buxCustomer.create({ data: { orgId, tin, name: (name || tin).slice(0, 250), addresses: address ? [address] : [], source } })
  }
  const data: any = {}
  if (name && (!ex.name || ex.name === ex.tin)) data.name = name.slice(0, 250)
  if (address) data.addresses = cleanAddresses([address, ...((ex.addresses as any[]) || [])])
  return Object.keys(data).length ? (prisma as any).buxCustomer.update({ where: { id: ex.id }, data }) : ex
}

export async function listCustomers(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const q = String(req.query.q || '').trim()
    const where: any = { orgId: req.buxUser!.orgId }
    if (q) where.OR = [{ name: { contains: q, mode: 'insensitive' } }, { tin: { contains: q.replace(/\D/g, '') || q } }]
    const rows = await (prisma as any).buxCustomer.findMany({ where, orderBy: { name: 'asc' }, take: 1000 })
    res.json({ success: true, data: rows })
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
    const addresses = cleanAddresses(b.addresses)
    const id = req.params.id
    if (id) {
      const ex = await (prisma as any).buxCustomer.findFirst({ where: { id, orgId } })
      if (!ex) throw new BuxError('Mijoz topilmadi', 404)
      if (ex.tin !== tin && await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })) throw new BuxError('Bu STIR bilan mijoz allaqachon bor', 409)
      const c = await (prisma as any).buxCustomer.update({ where: { id }, data: { tin, name, addresses } })
      res.json({ success: true, data: c }); return
    }
    if (await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })) throw new BuxError('Bu STIR bilan mijoz allaqachon bor', 409)
    const c = await (prisma as any).buxCustomer.create({ data: { orgId, tin, name, addresses, source: 'manual' } })
    res.status(201).json({ success: true, data: c })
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
      const addr = soliq.address ? { addressText: soliq.address, oblastCode: soliq.oblastCode, rayonCode: soliq.rayonCode } : null
      saved = await upsertCustomer(orgId, tin, soliq.name, local && (local.addresses || []).length ? null : addr, 'soliq')
    }
    res.json({ success: true, data: { local: saved, soliq, configured: true } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
