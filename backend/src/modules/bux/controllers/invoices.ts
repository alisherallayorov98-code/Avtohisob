// Buxgalteriya / ETTN — hisob-fakturalar: PDF/ZIP yuklash (Didox/Roaming), qo'lda kiritish, holat.

import { Response, NextFunction } from 'express'
import JSZip from 'jszip'
import { prisma } from '../../../lib/prisma'
import { tripGroup } from '../lib/ttyControl'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num, digitsOnly, DAY_RE, uzToday } from '../lib/buxCommon'
import { parseInvoiceText } from '../lib/invoiceText'
import { isForeignSeller } from '../lib/companies'
import { groupIds } from './companies'
import { withOrgLock } from './orgLock'
import { runFullCheck } from './ttyControl'
import { classifyInvoices } from '../lib/invoiceDedupe'
import { packagingGroups } from '../lib/cargoType'
import { upsertCustomer } from './customers'
import { ensureUnitCodes } from './settings'
import { ttyWhere, ACTIVE_DOC } from './invoiceTty'
import { ttyNoKey } from '../lib/invoiceTtyMatch'
import { NO_TTY_STATUSES, ttyBlockReason, ttyStatusWarning } from '../lib/invoiceStatus'

import { applyTons, invoiceNeedsTons, isUnweighable, nativeTotal, unitLabel } from '../lib/itemWeight'
import { pdfText } from './pdfRead'

const MAX_PDFS = 300

export function serializeInvoice(inv: any, trips?: number) {
  const out: any = { ...inv, quantity: num(inv.quantity), totalSum: num(inv.totalSum), ttyQty: inv.ttyQty == null ? null : num(inv.ttyQty) }
  out.groups = packagingGroups({ packaging: inv.packaging, items: inv.items || [], quantity: num(inv.quantity) })
  out.ttyBlock = ttyBlockReason(inv)
  out.ttyWarn = out.ttyBlock ? null : ttyStatusWarning(inv)
  // Tonnada o'lchanmaydigan tovarlar: asl miqdor (m³) va og'irlik kiritilganmi
  const native = (Array.isArray(inv.items) ? inv.items : []).filter(isUnweighable)
  out.needsTons = invoiceNeedsTons(inv)
  if (native.length) {
    out.nativeQty = Math.round(native.reduce((s: number, it: any) => s + nativeTotal(it), 0) * 1000) / 1000
    out.nativeUnit = [...new Set(native.map(unitLabel))].join(', ')
    out.nativeTons = out.needsTons ? null : Math.round(native.reduce((s: number, it: any) => s + num(it.quantity), 0) * 1000) / 1000
  }
  if (trips !== undefined) out.tripCount = trips
  return out
}

/** ZIP ichidagi PDF'lar (ichma-ich ZIP ham), chuqurlik 3 gacha */
async function collectPdfs(name: string, buf: Buffer, out: { name: string; buf: Buffer }[], depth = 0): Promise<void> {
  if (out.length >= MAX_PDFS) return
  const lower = name.toLowerCase()
  if (lower.endsWith('.pdf') || buf.subarray(0, 4).toString() === '%PDF') { out.push({ name, buf }); return }
  if ((lower.endsWith('.zip') || buf.subarray(0, 2).toString() === 'PK') && depth < 3) {
    const zip = await JSZip.loadAsync(buf)
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || /(^|\/)__MACOSX\//.test(entry.name)) continue
      const n = entry.name.toLowerCase()
      if (!n.endsWith('.pdf') && !n.endsWith('.zip')) continue
      await collectPdfs(entry.name.split('/').pop() || entry.name, await entry.async('nodebuffer'), out, depth + 1)
      if (out.length >= MAX_PDFS) return
    }
  }
}

/** Faktura Didox holati TTY'lari bo'yicha: bittasi muammoli — problem; hammasi yuborilgan — sent; aks holda waiting */
function invoiceDidox(groups: string[]): 'problem' | 'waiting' | 'sent' | null {
  if (!groups.length) return null
  if (groups.includes('problem')) return 'problem'
  return groups.every(g => g === 'sent') ? 'sent' : 'waiting'
}

/** Ro'yxat filtri (ro'yxat ham, "filtr bo'yicha hammasini tanlash" ham shu bilan — bir xil natija) */
async function invoiceWhere(orgId: string, query: any): Promise<any> {
    const req = { query }
    const status = String(req.query.status || 'all')
    const didox = String(req.query.didox || '')
    const tty = ttyWhere(String(req.query.tty || ''))
    const q = String(req.query.q || '').trim()
    const from = String(req.query.from || ''), to = String(req.query.to || '')
    const where: any = { orgId }
    // Kutilmoqda — rad etilgan / bekor qilingan fakturalarsiz (ularga TTY yozilmaydi, alohida bo'lim)
    if (status === 'pending') { where.written = false; where.AND = [ACTIVE_DOC] }
    if (status === 'written') where.written = true
    if (tty) Object.assign(where, tty)
    if (DAY_RE.test(from) || DAY_RE.test(to)) where.invoiceDate = { ...(DAY_RE.test(from) ? { gte: from } : {}), ...(DAY_RE.test(to) ? { lte: to } : {}) }
    // Didox holati bo'yicha filtr (yozilgan fakturalar TTY'lari orqali)
    if (didox === 'problem' || didox === 'waiting' || didox === 'sent') {
      const tw = await (prisma as any).buxTrip.findMany({ where: { orgId }, select: { invoiceId: true, didoxStatus: true, didoxLookedAt: true, didoxMismatch: true } })
      const per = new Map<string, string[]>()
      for (const t of tw) { const g = tripGroup(t); per.set(t.invoiceId, [...(per.get(t.invoiceId) || []), g]) }
      where.id = { in: [...per.entries()].filter(([, gs]) => invoiceDidox(gs) === didox).map(([id]) => id) }
    }
    if (q) where.OR = [
      { invoiceNumber: { contains: q, mode: 'insensitive' } },
      { buyerName: { contains: q, mode: 'insensitive' } },
      { buyerTin: { contains: q } },
      { contractNumber: { contains: q, mode: 'insensitive' } },
    ]
    // Yuklangan kun (UZT) — noto'g'ri yuklanganlarni ajratish uchun
    const up = String(req.query.uploaded || '')
    if (DAY_RE.test(up)) { const start = new Date(`${up}T00:00:00+05:00`); where.createdAt = { gte: start, lt: new Date(start.getTime() + 86400_000) } }
    return where
}

export async function listInvoices(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const where = await invoiceWhere(orgId, req.query)
    const take = Math.min(500, Math.max(1, parseInt(String(req.query.limit)) || 200))
    const [rows, total, counts] = await Promise.all([
      (prisma as any).buxInvoice.findMany({ where, orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }], take }),
      (prisma as any).buxInvoice.count({ where }),
      (prisma as any).buxInvoice.groupBy({ by: ['written'], where: { orgId, AND: [ACTIVE_DOC] }, _count: { _all: true }, _sum: { quantity: true } }),
    ])
    const voidCount = await (prisma as any).buxInvoice.count({ where: { orgId, didoxDocStatus: { in: NO_TTY_STATUSES } } })
    const ids = rows.map((r: any) => r.id)
    const tripRows = ids.length ? await (prisma as any).buxTrip.findMany({ where: { orgId, invoiceId: { in: ids } }, select: { invoiceId: true, ttnNumber: true, didoxStatus: true, didoxLookedAt: true, didoxMismatch: true } }) : []
    const tripMap = new Map<string, number>()
    const groupMap = new Map<string, string[]>()
    for (const t of tripRows) {
      tripMap.set(t.invoiceId, (tripMap.get(t.invoiceId) || 0) + 1)
      groupMap.set(t.invoiceId, [...(groupMap.get(t.invoiceId) || []), tripGroup(t)])
    }
    // Didox'da bor, saytda reysi yo'q TTY raqamlari — "Didox'da bekor qilingan" deb belgilash uchun
    const ownNos = new Set(tripRows.map((t: any) => `${t.invoiceId}|${ttyNoKey(t.ttnNumber)}`))
    const didoxOnly = (r: any) => (Array.isArray(r.ttyNumbers) ? r.ttyNumbers : []).map(String).filter((n: string) => !ownNos.has(`${r.id}|${ttyNoKey(n)}`))
    const summary = { pending: 0, written: 0, pendingTons: 0, writtenTons: 0, void: voidCount }
    for (const c of counts) {
      if (c.written) { summary.written = c._count._all; summary.writtenTons = num(c._sum.quantity) }
      else { summary.pending = c._count._all; summary.pendingTons = num(c._sum.quantity) }
    }
    res.json({ success: true, data: rows.map((r: any) => ({ ...serializeInvoice(r, tripMap.get(r.id) || 0), didox: invoiceDidox(groupMap.get(r.id) || []), didoxOnly: didoxOnly(r) })), total, summary })
  } catch (err) { next(err) }
}

/** PDF yoki ZIP fayllarni yuklash: matn ajratiladi, takrorlar aniqlanadi, yangilari saqlanadi */
/**
 * Avval yuklangan faktura PDF'i qayta yuklansa — tovar nomlari yangilanadi (eski o'qigich MXIK katalog nomini olardi).
 * Faqat tovarlar soni, MXIK va miqdori AYNAN mos bo'lsa; miqdor/narx/holat o'zgarmaydi.
 * Qopli/sochma belgisi faqat kutilayotgan fakturada va belgi bo'sh bo'lsa to'ldiriladi.
 */
async function refreshItemNames(orgId: string, id: string, fresh: any[], pending: boolean): Promise<boolean> {
  const inv = await (prisma as any).buxInvoice.findFirst({ where: { orgId, id, source: 'pdf' }, select: { items: true } })
  const old: any[] = Array.isArray(inv?.items) ? inv.items : []
  if (!old.length || old.length !== fresh.length) return false
  const same = old.every((o, i) => String(o.productMxik || '') === String(fresh[i].productMxik || '') && Math.abs(nativeTotal(o) - Number(fresh[i].quantity)) < 0.0005)
  if (!same) return false
  let changed = false
  const items = old.map((o, i) => {
    const f = fresh[i]
    const next = { ...o }
    if (f.productName && f.productName !== o.productName) { next.productName = f.productName; changed = true }
    if (f.catalogName && f.catalogName !== o.catalogName) { next.catalogName = f.catalogName; changed = true }
    if (pending && !o.packaging && (f.packaging === 'bag' || f.packaging === 'bulk')) { next.packaging = f.packaging; changed = true }
    return next
  })
  if (!changed) return false
  await (prisma as any).buxInvoice.updateMany({ where: { orgId, id }, data: { items } })
  return true
}

export async function uploadInvoices(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId, id: userId } = req.buxUser!
    // Sotuvchi STIR'i → korxona: aralash tashlangan fakturalarning har biri O'Z korxonasiga tushadi
    const companies: any[] = await (prisma as any).buxSettings.findMany({ where: { orgId: { in: await groupIds(homeOrgId) } }, select: { orgId: true, companyTin: true, companyName: true } })
    const own = companies.find(c => c.orgId === orgId)
    const allFiles = ((req as any).files as Express.Multer.File[] | undefined) || []
    if (!allFiles.length) throw new BuxError('PDF, ZIP yoki Excel fayllarni tanlang')
    // Didox arxivi (JSON) va ro'yxatlari (Excel) — holat tekshiruviga, qolgani — PDF o'quvchiga; ajratish avtomatik
    const didoxFiles: Express.Multer.File[] = [], files: Express.Multer.File[] = []
    for (const f of allFiles) (await isDidoxSource(Buffer.from(f.originalname, 'latin1').toString('utf8'), f.buffer) ? didoxFiles : files).push(f)
    const pdfs: { name: string; buf: Buffer }[] = []
    const failed: { fileName: string; reason: string; partial?: any; pdf?: string; foreign?: boolean }[] = []
    // O'qilmagan PDF'ning o'zi ham qaytariladi — foydalanuvchi bir bosishda ochib ko'radi (jami 30 MB gacha)
    let pdfBudget = 30 * 1024 * 1024
    const attach = (buf: Buffer) => { if (buf.length > pdfBudget) return undefined; pdfBudget -= buf.length; return buf.toString('base64') }
    for (const f of files) {
      const name = Buffer.from(f.originalname, 'latin1').toString('utf8')
      try { await collectPdfs(name, f.buffer, pdfs) } catch { failed.push({ fileName: name, reason: "ZIP arxivni ochib bo'lmadi" }) }
    }
    if (!pdfs.length && !failed.length && !didoxFiles.length) throw new BuxError('Fayllar ichida PDF topilmadi')

    const parsed: any[] = []
    const routedTo = new Map<string, any[]>()
    for (const p of pdfs) {
      try {
        const text = await pdfText(p.buf)
        const inv = parseInvoiceText(text)
        if (!inv.invoiceNumber || !inv.buyerTin) {
          const reason = text.replace(/\s+/g, '').length < 40
            ? "PDF ichida matn yo'q — skaner qilingan rasm"
            : !inv.invoiceNumber ? 'Faktura raqami va sanasi topilmadi — hisob-faktura emas bo\'lishi mumkin'
            : 'Xaridor STIR topilmadi'
          failed.push({ fileName: p.name, reason, partial: inv, pdf: attach(p.buf) })
          continue
        }
        // Sotuvchi — boshqa korxona: bu hisobga qo'shilmaydi (korxonalar aralashib ketmasin)
        if (isForeignSeller(inv.sellerTin, own?.companyTin)) {
          const other = companies.find(c => c.orgId !== orgId && c.companyTin === inv.sellerTin)
          if (other) { routedTo.set(other.orgId, [...(routedTo.get(other.orgId) || []), { ...inv, fileName: p.name }]); continue }
          failed.push({ fileName: p.name, foreign: true, reason: `Sotuvchi boshqa korxona (STIR ${inv.sellerTin}), Sozlamalardagi STIR — ${own.companyTin}` })
          continue
        }
        parsed.push({ ...inv, fileName: p.name })
      } catch { failed.push({ fileName: p.name, reason: "PDF fayl buzilgan yoki parol bilan himoyalangan", pdf: attach(p.buf) }) }
    }

    const result = { ...await storeParsed(orgId, userId, parsed), failed, routed: [] as { company: string; added: number; old: number }[], didox: null as any, didoxError: '' }
    for (const [org, list] of routedTo) {
      const r = await storeParsed(org, userId, list)
      result.routed.push({ company: companies.find(c => c.orgId === org)?.companyName || 'Boshqa korxona', added: r.added.length, old: r.pending.length + r.written.length + r.duplicates })
    }
    // Fakturalar tushgandan KEYIN — ro'yxatdagi holatlar yangi fakturalarga ham yozilsin
    if (didoxFiles.length) {
      try { result.didox = await runFullCheck(orgId, didoxFiles) } catch (e) {
        if (!(e instanceof BuxError)) throw e
        if (!pdfs.length) throw e
        result.didoxError = e.message
      }
    }
    res.json({
      success: true, data: result,
      message: `${result.added.length + (result.didox?.invoices?.added || 0)} ta yangi faktura qo'shildi` + (result.pending.length + result.written.length ? `, ${result.pending.length + result.written.length} tasi avval yuklangan` : '') + (result.renamed ? `, ${result.renamed} ta fakturada tovar nomi tuzatildi` : '') + (failed.length ? `, ${failed.length} ta fayl o'qilmadi` : ''),
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Excel/CSV yoki ichida Didox JSON/Excel bor arxiv (ichma-ich ham) — Didox manbasi; faqat PDF'li arxiv — yo'q */
async function isDidoxSource(name: string, buf: Buffer, depth = 0): Promise<boolean> {
  const low = name.toLowerCase()
  if (/\.(xlsx|xls|csv)$/.test(low)) return true
  if (low.endsWith('.pdf') || buf.subarray(0, 2).toString() !== 'PK' || depth > 3) return false
  let zip: JSZip
  try { zip = await JSZip.loadAsync(buf) } catch { return false }
  const entries = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)__MACOSX\//.test(e.name))
  if (entries.some(e => /\.(json|xlsx|csv)$/i.test(e.name))) return true
  for (const e of entries.filter(x => /\.zip$/i.test(x.name))) if (await isDidoxSource(e.name, await e.async('nodebuffer'), depth + 1)) return true
  return false
}

/** O'qilgan PDF fakturalarni bitta korxonaga yozish: takrorlar ajratiladi, mijoz kartochkasi yangilanadi */
async function storeParsed(orgId: string, userId: string, parsed: any[]) {
    const result = { added: [] as any[], pending: [] as any[], written: [] as any[], duplicates: 0, renamed: 0 }
    if (!parsed.length) return result
    // Takror tekshiruvi va yozish — bitta navbatda (ikki oynadan bir xil fayl yuklansa ham bitta faktura)
    const { statuses, createdIds } = await withOrgLock(orgId, async (tx: any) => {
      const existing = await tx.buxInvoice.findMany({
        where: { orgId }, select: { id: true, roamingId: true, buyerTin: true, invoiceNumber: true, invoiceDate: true, written: true },
      })
      const st = classifyInvoices(parsed, existing)
      const made = new Map<number, string>()
      for (let i = 0; i < parsed.length; i++) {
        if (st[i].status !== 'new') continue
        const p = parsed[i]
        const created = await tx.buxInvoice.create({
          data: {
            orgId, source: 'pdf', roamingId: p.roamingId || null, didoxId: p.didoxId || null,
            invoiceNumber: p.invoiceNumber.slice(0, 60), invoiceDate: p.invoiceDate || uzToday(),
            buyerTin: p.buyerTin, buyerName: (p.buyerName || '').slice(0, 250), buyerAddress: (p.buyerAddress || '').slice(0, 300) || null,
            contractNumber: p.contractNumber || null, contractDate: p.contractDate || null,
            quantity: p.quantity, totalSum: p.totalSum, packaging: null, items: p.items.map((it: any) => ({ ...it, packaging: it.packaging === 'unknown' ? null : it.packaging })),
            fileName: p.fileName.slice(0, 250), createdById: userId,
          },
        })
        made.set(i, created.id)
      }
      return { statuses: st, createdIds: made }
    })
    for (let i = 0; i < parsed.length; i++) {
      const p = parsed[i], st = statuses[i]
      const brief = { invoiceNumber: p.invoiceNumber, invoiceDate: p.invoiceDate, buyerName: p.buyerName, quantity: p.quantity, fileName: p.fileName }
      if (st.status === 'batch') { result.duplicates++; continue }
      // Avval manzilsiz saqlangan faktura qayta yuklansa — manzil to'ldiriladi
      if (st.existingId && p.buyerAddress) {
        await (prisma as any).buxInvoice.updateMany({ where: { orgId, id: st.existingId, buyerAddress: null }, data: { buyerAddress: p.buyerAddress.slice(0, 300) } })
      }
      if (st.existingId && await refreshItemNames(orgId, st.existingId, p.items, st.status === 'pending')) result.renamed++
      if (st.status !== 'new') {
        // Avval yuklangan faktura — mijoz rekvizitlari baribir yangilanadi (eski mijozlarni to'ldirish uchun)
        await upsertCustomer(orgId, p.buyerTin, p.buyerName, null, 'invoice', {
          legalAddress: p.buyerAddress, account: p.buyerAccount, mfo: p.buyerMfo, vatCode: p.buyerVatCode,
        }).catch(() => null)
      }
      if (st.status === 'pending') { result.pending.push(brief); continue }
      if (st.status === 'written') { result.written.push(brief); continue }
      await upsertCustomer(orgId, p.buyerTin, p.buyerName, null, 'invoice', {
        legalAddress: p.buyerAddress, account: p.buyerAccount, mfo: p.buyerMfo, vatCode: p.buyerVatCode,
      }).catch(() => null)
      result.added.push({ ...brief, id: createdIds.get(i) })
    }
    // Yangi IKPU'lar o'lchov kodi — fonda Soliq tasnifidan (Didox TTN uchun)
    ensureUnitCodes(orgId, parsed.flatMap((p: any) => p.items || [])).catch(() => null)
    return result
}

function manualData(b: any) {
  const invoiceNumber = String(b.invoiceNumber || '').trim().slice(0, 60)
  if (!invoiceNumber) throw new BuxError('Faktura raqami kiritilishi shart')
  const invoiceDate = String(b.invoiceDate || '')
  if (!DAY_RE.test(invoiceDate)) throw new BuxError('Faktura sanasi kiritilishi shart')
  const buyerTin = digitsOnly(b.buyerTin)
  if (buyerTin.length !== 9 && buyerTin.length !== 14) throw new BuxError("Xaridor STIR 9 xonali bo'lishi kerak")
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 50).map((it: any) => ({
    productName: String(it.productName || 'Sement').slice(0, 300),
    productMxik: digitsOnly(it.productMxik).slice(0, 20) || null,
    unitName: String(it.unitName || 'tonna').slice(0, 20),
    quantity: Math.max(0, num(it.quantity)),
    ...(num(it.unitQty) > 0 && isUnweighable(it) ? { unitQty: num(it.unitQty) } : {}),
    ...(digitsOnly(it.unitCode) ? { unitCode: digitsOnly(it.unitCode).slice(0, 12) } : {}),
    price: Math.max(0, num(it.price)),
    vatRate: num(it.vatRate), vatSum: num(it.vatSum),
    totalSum: num(it.totalSum) || Math.round((isUnweighable(it) ? nativeTotal(it) : num(it.quantity)) * num(it.price) * 100) / 100,
    packaging: ['bag', 'bulk'].includes(it.packaging) ? it.packaging : null,
  })).filter((it: any) => it.quantity > 0)
  const quantity = items.length ? items.reduce((s: number, it: any) => s + it.quantity, 0) : Math.max(0, num(b.quantity))
  if (quantity <= 0) throw new BuxError("Miqdor (tonna) 0 dan katta bo'lishi kerak")
  return {
    invoiceNumber, invoiceDate, buyerTin, buyerName: String(b.buyerName || '').trim().slice(0, 250),
    buyerAddress: String(b.buyerAddress || '').trim().slice(0, 300) || null,
    contractNumber: String(b.contractNumber || '').trim().slice(0, 60) || null,
    contractDate: DAY_RE.test(String(b.contractDate || '')) ? b.contractDate : null,
    quantity: Math.round(quantity * 1000) / 1000,
    totalSum: items.reduce((s: number, it: any) => s + it.totalSum, 0) || Math.max(0, num(b.totalSum)),
    packaging: ['bag', 'bulk'].includes(b.packaging) ? b.packaging : null,
    items,
    // O'qilmagan PDF'dan qo'lda kiritilgan bo'lsa — qaysi fayldan ekani (ro'yxatda belgi)
    ...(b.fileName ? { fileName: String(b.fileName).trim().slice(0, 200) } : {}),
  }
}

export async function createInvoice(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, id: userId } = req.buxUser!
    const data = manualData(req.body || {})
    const inv = await withOrgLock(orgId, async (tx: any) => {
    const existing = await tx.buxInvoice.findMany({
      where: { orgId, invoiceNumber: data.invoiceNumber }, select: { id: true, roamingId: true, buyerTin: true, invoiceNumber: true, invoiceDate: true, written: true },
    })
    if (classifyInvoices([data], existing)[0].status !== 'new') throw new BuxError(`${data.invoiceNumber} raqamli faktura shu sana va xaridor bilan allaqachon bor`, 409)
    return tx.buxInvoice.create({ data: { orgId, source: 'manual', ...data, createdById: userId } })
    })
    await upsertCustomer(orgId, data.buyerTin, data.buyerName, null, 'invoice').catch(() => null)
    res.status(201).json({ success: true, data: serializeInvoice(inv, 0) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function updateInvoice(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ex = await (prisma as any).buxInvoice.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Faktura topilmadi', 404)
    const data = manualData({ ...ex, quantity: num(ex.quantity), ...(req.body || {}) })
    // Raqam/sana/xaridor o'zgarsa — bu boshqa hujjat, eski Didox holati unga tegishli emas
    if (data.invoiceNumber !== ex.invoiceNumber || data.invoiceDate !== ex.invoiceDate || data.buyerTin !== ex.buyerTin) Object.assign(data, { didoxDocStatus: null, didoxDocStatusText: null, didoxDocStatusAt: null })
    const inv = await (prisma as any).buxInvoice.update({ where: { id: ex.id }, data })
    res.json({ success: true, data: serializeInvoice(inv) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Yuk turini belgilash: butun faktura (packaging) yoki alohida tovar (itemIndex) */
export async function setPackaging(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ex = await (prisma as any).buxInvoice.findFirst({ where: { id: req.params.id, orgId } })
    if (!ex) throw new BuxError('Faktura topilmadi', 404)
    const pkg = ['bag', 'bulk'].includes(req.body?.packaging) ? req.body.packaging : null
    const idx = req.body?.itemIndex
    let data: any
    if (idx === undefined || idx === null) {
      data = { packaging: pkg, items: (ex.items || []).map((it: any) => ({ ...it, packaging: null })) }
    } else {
      const items = [...(ex.items || [])]
      if (!items[idx]) throw new BuxError('Tovar topilmadi', 404)
      items[idx] = { ...items[idx], packaging: pkg }
      data = { items }
    }
    const inv = await (prisma as any).buxInvoice.update({ where: { id: ex.id }, data })
    res.json({ success: true, data: serializeInvoice(inv) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Taxta (m³), dona kabi tovarning umumiy og'irligi: tovarlarga hajmi nisbatida bo'linadi; fakturadagi miqdor saqlanadi */
export async function setTons(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const total = Math.round(num(String(req.body?.tons ?? '').replace(',', '.')) * 1000) / 1000
    if (!(total > 0) || total > 100000) throw new BuxError("Og'irlikni tonnada kiriting (masalan, 24.5)")
    const inv = await withOrgLock(orgId, async (tx: any) => {
      const ex = await tx.buxInvoice.findFirst({ where: { id: req.params.id, orgId } })
      if (!ex) throw new BuxError('Faktura topilmadi', 404)
      const old: any[] = Array.isArray(ex.items) ? ex.items : []
      if (!old.some(isUnweighable)) throw new BuxError('Bu faktura tonnada — og\'irlik kiritish shart emas')
      const trips = await tx.buxTrip.findMany({ where: { orgId, invoiceId: ex.id }, select: { ttnNumber: true } })
      if (trips.length) throw new BuxError(`Bu fakturaga TTY yozilgan (${trips.slice(0, 5).map((t: any) => t.ttnNumber).join(', ')}) — og'irlikni o'zgartirish uchun avval TTY'ni bekor qiling`, 409)
      const items = applyTons(old, total)
      if (items.some((it: any) => !(num(it.quantity) > 0))) throw new BuxError("Og'irlik juda kichik — tovarlarga bo'linmaydi")
      const quantity = Math.round(items.reduce((s: number, it: any) => s + num(it.quantity), 0) * 1000) / 1000
      // Didox'da yozilgan qism ham yangi og'irlikka mos tonnaga o'tadi
      const ttyQty = ex.ttyQty == null || !(num(ex.quantity) > 0) ? undefined : Math.round(num(ex.ttyQty) * quantity / num(ex.quantity) * 1000) / 1000
      return tx.buxInvoice.update({ where: { id: ex.id }, data: { items, quantity, ...(ttyQty === undefined ? {} : { ttyQty }) } })
    })
    res.json({ success: true, data: serializeInvoice(inv) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** "TTN yozildi" belgisini qo'lda almashtirish (masalan, TTN boshqa joyda yozilgan bo'lsa) */
export async function setWritten(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 1000) : []
    if (!ids.length) throw new BuxError('Fakturalarni tanlang')
    const written = req.body?.written !== false
    const r = await (prisma as any).buxInvoice.updateMany({ where: { orgId, id: { in: ids } }, data: { written, writtenAt: written ? new Date() : null } })
    res.json({ success: true, data: { count: r.count } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/**
 * O'chirish — faqat tanlangan id'lar, shu tashkilot ichida. TTN yozilgan faktura o'chirilmaydi
 * (reyslar jurnali va yaratilgan fayl unga tayangan) — avval "yozilmagan" qilish kerak.
 */
/** GET /invoices/ids — filtr bo'yicha hamma faktura ID'lari ("filtr bo'yicha hammasini tanlash"), 5000 tagacha */
export async function listInvoiceIds(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const where = await invoiceWhere(orgId, req.query)
    const rows = await (prisma as any).buxInvoice.findMany({ where, select: { id: true }, orderBy: [{ invoiceDate: 'desc' }, { createdAt: 'desc' }], take: MAX_DELETE + 1 })
    res.json({ success: true, data: { ids: rows.slice(0, MAX_DELETE).map((r: any) => r.id), truncated: rows.length > MAX_DELETE } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

const MAX_DELETE = 5000
export const DELETE_PHRASE = "O'CHIRISH"
/** Shundan ko'p faktura o'chirilsa — tasdiq so'zi kerak */
export const DELETE_CONFIRM_OVER = 50

/**
 * Ommaviy o'chirish — faqat aniq ID ro'yxati bo'yicha. Saytda TTY (reys) yaratilgan faktura o'chmaydi (reyslar va Didox'dagi
 * raqamlar unga bog'langan) — "yozilgan" belgisi bo'lsa-yu reysi yo'q bo'lsa (qo'lda / Didox arxividan) o'chadi.
 * 50 tadan ko'p — confirmPhrase; har o'chirish jurnalga yoziladi (bux_audit_logs).
 */
export async function deleteInvoices(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, id: userId, name: userName } = req.buxUser!
    const ids: string[] = Array.isArray(req.body?.ids) ? [...new Set(req.body.ids.map(String))].slice(0, MAX_DELETE) as string[] : []
    if (!ids.length) throw new BuxError('Fakturalarni tanlang')
    if (ids.length > DELETE_CONFIRM_OVER && String(req.body?.confirmPhrase || '').trim().toUpperCase() !== DELETE_PHRASE) {
      res.status(409).json({ success: false, code: 'CONFIRM_PHRASE', error: `${ids.length} ta faktura o'chiriladi — tasdiqlash uchun "${DELETE_PHRASE}" deb yozing` }); return
    }
    const withTrips = new Set<string>(((await (prisma as any).buxTrip.findMany({ where: { orgId, invoiceId: { in: ids } }, select: { invoiceId: true }, distinct: ['invoiceId'] })) as any[]).map(t => t.invoiceId))
    const deletable = ids.filter(id => !withTrips.has(id))
    const doomed = deletable.length ? await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: deletable } }, select: { id: true, invoiceNumber: true, invoiceDate: true, buyerTin: true } }) : []
    const blockedRows = withTrips.size ? await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...withTrips] } }, select: { invoiceNumber: true } }) : []
    const r = await prisma.$transaction(async (tx: any) => {
      const del = await tx.buxInvoice.deleteMany({ where: { orgId, id: { in: doomed.map((d: any) => d.id) } } })
      if (del.count) await tx.buxAuditLog.create({ data: { orgId, userId, userName, action: 'invoices.delete', details: { count: del.count, invoices: doomed.slice(0, 2000).map((d: any) => `${d.invoiceNumber} ${d.invoiceDate} ${d.buyerTin}`) } } })
      return del
    })
    const blocked = blockedRows.map((b: any) => b.invoiceNumber)
    res.json({
      success: true, data: { deleted: r.count, blocked: blocked.length, blockedNumbers: blocked.slice(0, 50) },
      message: `${r.count} ta faktura o'chirildi` + (blocked.length ? ` · ${blocked.length} tasiga saytda TTY yaratilgan — o'chirilmadi (avval TTY'ni bekor qiling)` : ''),
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

