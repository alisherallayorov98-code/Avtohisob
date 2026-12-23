// Buxgalteriya / ETTN — ELEX (docs.1uz.uz) brauzer kengaytmasi ulanishi.
// Kengaytma buxgalterning O'Z ELEX sessiyasida chiqgan hisob-fakturalarni o'qib, shu yerga yuboradi.
// Kirish — tashkilotga bog'langan ulash kodi (bazada faqat sha256 xeshi); JWT/cookie yo'q.

import crypto from 'crypto'
import { Request, Response, NextFunction } from 'express'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, uzToday } from '../lib/buxCommon'
import { parseRoamingFactura } from '../lib/roamingFactura'
import { upsertCustomer } from './customers'
import { loadSettings, ensureUnitCodes } from './settings'
import { withOrgLock } from './orgLock'

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex')

interface ConnectorRequest extends Request { connectorOrgId?: string }

/** X-Bux-Connector: <kod> → tashkilot */
export async function requireConnector(req: ConnectorRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const code = String(req.headers['x-bux-connector'] || '').trim()
    if (!/^bxe_[0-9a-f]{48}$/.test(code)) { res.status(401).json({ success: false, error: "Ulash kodi noto'g'ri" }); return }
    const s = await (prisma as any).buxSettings.findFirst({ where: { elexTokenHash: sha(code) }, select: { orgId: true } })
    if (!s) { res.status(401).json({ success: false, error: 'Ulash kodi bekor qilingan yoki eskirgan — Sozlamalardan yangisini oling' }); return }
    req.connectorOrgId = s.orgId
    next()
  } catch (err) { next(err) }
}

// ── Sozlamalar sahifasi (bux admin) ──

export async function elexStatus(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const s = await (prisma as any).buxSettings.findUnique({ where: { orgId: req.buxUser!.orgId }, select: { elexTokenHash: true, elexLastSyncAt: true, elexSyncCount: true } })
    const fromElex = await (prisma as any).buxInvoice.count({ where: { orgId: req.buxUser!.orgId, elexDocumentId: { not: null } } })
    res.json({ success: true, data: { connected: Boolean(s?.elexTokenHash), lastSyncAt: s?.elexLastSyncAt ?? null, syncCount: s?.elexSyncCount ?? 0, invoices: fromElex } })
  } catch (err) { next(err) }
}

/** Yangi ulash kodi — eskisi darhol bekor bo'ladi. Kod faqat shu javobda ko'rsatiladi. */
export async function createElexToken(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const code = 'bxe_' + crypto.randomBytes(24).toString('hex')
    await (prisma as any).buxSettings.upsert({ where: { orgId }, create: { orgId, elexTokenHash: sha(code) }, update: { elexTokenHash: sha(code) } })
    res.json({ success: true, data: { code } })
  } catch (err) { next(err) }
}

export async function revokeElexToken(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    await (prisma as any).buxSettings.updateMany({ where: { orgId: req.buxUser!.orgId }, data: { elexTokenHash: null } })
    res.json({ success: true, message: 'ELEX ulanishi uzildi' })
  } catch (err) { next(err) }
}

// ── Kengaytma ──

export async function connectorPing(req: ConnectorRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const s = await loadSettings(req.connectorOrgId!)
    res.json({ success: true, data: { companyName: s.companyName, companyTin: s.companyTin } })
  } catch (err) { next(err) }
}

/** Qaysi Roaming ID'lar allaqachon ELEX'dan olingan — kengaytma ularni qayta so'ramaydi */
export async function connectorKnown(req: ConnectorRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const ids: string[] = (Array.isArray(req.body?.roamingIds) ? req.body.roamingIds : []).map((x: unknown) => String(x).toLowerCase()).filter((x: string) => /^[0-9a-f]{24}$/.test(x)).slice(0, 500)
    const rows = ids.length ? await (prisma as any).buxInvoice.findMany({
      where: { orgId: req.connectorOrgId, roamingId: { in: ids }, elexDocumentId: { not: null } }, select: { roamingId: true },
    }) : []
    res.json({ success: true, data: { known: rows.map((r: any) => r.roamingId) } })
  } catch (err) { next(err) }
}

/**
 * Fakturalarni qabul qilish: { documents: [{ documentId, factura }] }, 100 tagacha.
 * Faqat korxonaning o'zi sotuvchi bo'lgan fakturalar (companyTin bo'sh bo'lsa — birinchi kelgan sotuvchi STIRi yoziladi).
 * Roaming ID bo'yicha: yangi — qo'shiladi; avval PDF'dan yuklangani — bo'sh maydonlari to'ldiriladi.
 */
export async function connectorIngest(req: ConnectorRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const orgId = req.connectorOrgId!
    const docs: any[] = Array.isArray(req.body?.documents) ? req.body.documents.slice(0, 100) : []
    if (!docs.length) throw new BuxError("Hujjatlar bo'sh")
    const settings = await loadSettings(orgId)
    let companyTin = settings.companyTin as string | null
    const stats = { added: 0, updated: 0, skipped: 0, notOurs: 0, invalid: 0 }
    const learnedCodes: [string, string][] = []

    for (const d of docs) {
      const inv = parseRoamingFactura(d?.factura)
      if (!inv || !inv.roamingId || !inv.buyerTin || !inv.items.length) { stats.invalid++; continue }
      if (!companyTin && inv.sellerTin) {
        companyTin = inv.sellerTin
        await (prisma as any).buxSettings.upsert({ where: { orgId }, create: { orgId, companyTin }, update: { companyTin } })
      }
      if (companyTin && inv.sellerTin && inv.sellerTin !== companyTin) { stats.notOurs++; continue }
      for (const it of inv.items) if (it.productMxik.length === 17 && it.unitCode) learnedCodes.push([it.productMxik, it.unitCode])
      const documentId = String(d?.documentId || '').slice(0, 64) || null

      // Bir faktura ikki oynadan yoki PDF bilan bir vaqtda kelsa ham bitta yoziladi
      const outcome = await withOrgLock(orgId, async (tx: any): Promise<'added' | 'updated' | 'skipped'> => {
      const existing = await tx.buxInvoice.findFirst({ where: { orgId, roamingId: inv.roamingId } })
        || await tx.buxInvoice.findFirst({ where: { orgId, roamingId: null, buyerTin: inv.buyerTin, invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate } })
      if (existing) {
        if (existing.elexDocumentId) return 'skipped'
        await tx.buxInvoice.update({
          where: { id: existing.id },
          data: {
            elexDocumentId: documentId, roamingId: existing.roamingId || inv.roamingId,
            buyerAddress: existing.buyerAddress || inv.buyerAddress || null,
            buyerOblastCode: existing.buyerOblastCode || inv.buyerOblastCode, buyerRayonCode: existing.buyerRayonCode || inv.buyerRayonCode,
            contractNumber: existing.contractNumber || inv.contractNumber || null, contractDate: existing.contractDate || inv.contractDate || null,
          },
        })
        return 'updated'
      }
      await tx.buxInvoice.create({
        data: {
          orgId, source: 'elex', roamingId: inv.roamingId, elexDocumentId: documentId,
          invoiceNumber: inv.invoiceNumber.slice(0, 60), invoiceDate: inv.invoiceDate || uzToday(),
          buyerTin: inv.buyerTin, buyerName: inv.buyerName.slice(0, 250), buyerAddress: inv.buyerAddress.slice(0, 300) || null,
          buyerOblastCode: inv.buyerOblastCode, buyerRayonCode: inv.buyerRayonCode,
          contractNumber: inv.contractNumber || null, contractDate: inv.contractDate || null,
          quantity: inv.quantity, totalSum: inv.totalSum, packaging: null, items: inv.items,
        },
      })
      return 'added'
      })
      stats[outcome]++
      if (outcome !== 'added') continue
      const official = inv.buyerOblastCode && inv.buyerRayonCode && inv.buyerAddress
        ? { addressText: inv.buyerAddress.slice(0, 300), oblastCode: inv.buyerOblastCode, rayonCode: inv.buyerRayonCode, verified: true, src: 'elex' as const }
        : null
      await upsertCustomer(orgId, inv.buyerTin, inv.buyerName, official, 'invoice', { legalAddress: inv.buyerAddress, ...inv.buyerDetails }).catch(() => null)
    }

    // ELEX fakturasidagi o'lchov birligi kodlari Didox TTN uchun o'rganiladi (qo'lda kiritilgani bosilmaydi)
    const cur = await (prisma as any).buxSettings.findUnique({ where: { orgId }, select: { unitCodes: true } }).catch(() => null)
    const codes: Record<string, string> = { ...((cur?.unitCodes as Record<string, string>) || {}) }
    let learned = false
    for (const code of learnedCodes) if (!codes[code[0]]) { codes[code[0]] = code[1]; learned = true }
    await (prisma as any).buxSettings.update({
      where: { orgId }, data: { elexLastSyncAt: new Date(), elexSyncCount: { increment: stats.added }, ...(learned ? { unitCodes: codes } : {}) },
    }).catch(() => null)
    // Kodi kelmagan IKPU'lar — fonda Soliq tasnifidan (javobni kutmaydi)
    ensureUnitCodes(orgId, docs.flatMap((d: any) => parseRoamingFactura(d?.factura)?.items || [])).catch(() => null)
    res.json({ success: true, data: stats })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
