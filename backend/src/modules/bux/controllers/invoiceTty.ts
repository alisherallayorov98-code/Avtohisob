// Buxgalteriya / ETTN — "Qaysi fakturaga TTY yozilgan, qaysiga yo'q": Didox hujjatlar arxivi (fakturalar + TTY'lar)
// ↔ saytdagi fakturalar. Arxivdagi saytda yo'q faktura avtomatik qo'shiladi; har fakturaga TTY qamrovi yoziladi.
// Moslash — lib/invoiceTtyMatch.ts (pure). TTY nazorati (reyslar holati) bilan BIR yuklashda ishlaydi (checkAllTty).

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { handleBuxError, num, uzToday } from '../lib/buxCommon'
import { parseRoamingFactura, RoamingInvoice } from '../lib/roamingFactura'
import { ttyNoKey, parseWaybill, facturaWaybillIds, matchInvoiceTty, MWaybill, MInvoice, TtyCover } from '../lib/invoiceTtyMatch'
import { upsertCustomer } from './customers'
import { loadSettings, ensureUnitCodes } from './settings'
import { sheetRows } from './didoxCheck'
import { withOrgLock } from './orgLock'
import { pdfText } from './pdfRead'
import { parseInvoiceText } from '../lib/invoiceText'
import { nativeTotal, invoiceNeedsTons } from '../lib/itemWeight'
import { parseInvoiceList, resolveStatuses, listAsOf, ListRow, NO_TTY_STATUSES, STATUS_FRESH_HOURS, DocStatus } from '../lib/invoiceStatus'

/** Rad etilgan / bekor qilingan fakturalar TTY talab qilmaydi */
export const ACTIVE_DOC = { OR: [{ didoxDocStatus: null }, { didoxDocStatus: { notIn: NO_TTY_STATUSES } }] }

const RANK: Record<string, number> = { none: 0, partial: 1, full: 2 }
const MAX_DAYS = 10

type DocFactura = RoamingInvoice & { waybillLocalIds: string[]; file: string; fromPdf?: boolean }
interface Rejected { file: string; reason: string; invoiceNumber?: string; invoiceDate?: string; buyerName?: string }
interface Docs { facturas: DocFactura[]; waybills: MWaybill[]; sheets: { name: string; buf: Buffer }[]; rejected: Rejected[] }

/** Yuklash hisoboti: arxivdagi HAR bir hujjat (TTY'lardan tashqari) bitta qator — hech narsa jimgina tushib qolmaydi */
export interface DocResult extends Rejected {
  outcome: 'added' | 'exists' | 'rejected'
  id?: string; needsTons?: boolean
  /** Hozir qaysi bo'limda turibdi */
  place?: 'pending' | 'written' | 'void'
}

/** Arxiv (zip ichida zip) → faktura va TTY JSON'lari. Manba — JSON; PDF faqat JSON yo'q yoki buzuq bo'lsa */
export async function collectDocs(name: string, buf: Buffer, out: Docs, depth = 0): Promise<void> {
  const low = name.toLowerCase()
  if (low.endsWith('.zip') || buf.subarray(0, 2).toString() === 'PK' && !low.endsWith('.xlsx')) {
    if (depth > 3) { out.rejected.push({ file: name, reason: 'Arxiv ichida arxiv juda chuqur' }); return }
    let zip: JSZip
    try { zip = await JSZip.loadAsync(buf) } catch { out.rejected.push({ file: name, reason: "ZIP arxiv ochilmadi (fayl buzuq)" }); return }
    const entries = Object.values(zip.files).filter(e => !e.dir && !/(^|\/)__MACOSX\//.test(e.name))
    const base = (n: string) => n.replace(/\.[^.]+$/, '').toLowerCase()
    const pdfs = entries.filter(e => /\.pdf$/i.test(e.name))
    const jsons = entries.filter(e => /\.json$/i.test(e.name))
    for (const e of jsons) {
      const pdf = pdfs.find(p => base(p.name) === base(e.name)) || (jsons.length === 1 && pdfs.length === 1 ? pdfs[0] : undefined)
      const bad = readJson(e.name, await e.async('nodebuffer'), out)
      if (!bad) continue
      if (pdf && bad.broken) await facturaFromPdf(pdf.name, await pdf.async('nodebuffer'), out)
      else out.rejected.push(bad)
    }
    if (!jsons.length) for (const p of pdfs) await facturaFromPdf(p.name, await p.async('nodebuffer'), out)
    for (const e of entries) if (/\.(zip|xlsx|csv)$/i.test(e.name)) await collectDocs(e.name, await e.async('nodebuffer'), out, depth + 1)
    return
  }
  if (low.endsWith('.xlsx') || low.endsWith('.csv')) { out.sheets.push({ name, buf }); return }
  if (low.endsWith('.json')) { const bad = readJson(name, buf, out); if (bad) out.rejected.push(bad) }
}

/** Bitta JSON hujjat; olinmasa — sababi (broken — PDF'dan o'qib ko'rish kerak) */
function readJson(file: string, buf: Buffer, out: Docs): (Rejected & { broken?: boolean }) | null {
  let doc: any
  try { doc = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')) } catch { return { file, reason: "JSON fayl buzuq", broken: true } }
  const w = parseWaybill(doc)
  if (w) { out.waybills.push(w); return null }
  const f = parseRoamingFactura(doc)
  if (!f) return { file, reason: 'Hisob-faktura emas (boshqa turdagi hujjat)' }
  if (!f.buyerTin) return { file, reason: "Xaridor STIR'i yo'q", invoiceNumber: f.invoiceNumber, invoiceDate: f.invoiceDate, buyerName: f.buyerName }
  out.facturas.push({ ...f, file, waybillLocalIds: facturaWaybillIds(doc) })
  return null
}

const mostCommon = (xs: string[]) => {
  const c = new Map<string, number>()
  for (const x of xs) if (x) c.set(x, (c.get(x) || 0) + 1)
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || ''
}
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400_000).toISOString().slice(0, 10)
const daysSince = (d: string, today: string) => Math.max(0, Math.round((Date.parse(today) - Date.parse(d)) / 86400_000))

/** JSON yo'q yoki buzuq bo'lsa — faktura PDF'dan o'qiladi */
async function facturaFromPdf(file: string, buf: Buffer, out: Docs): Promise<void> {
  let p
  try { p = parseInvoiceText(await pdfText(buf)) } catch { out.rejected.push({ file, reason: "JSON yo'q, PDF ham o'qilmadi" }); return }
  if (!p.invoiceNumber || !p.buyerTin) {
    out.rejected.push({ file, reason: !p.invoiceNumber ? "Hisob-faktura emas yoki raqami o'qilmadi" : "Xaridor STIR'i topilmadi", invoiceNumber: p.invoiceNumber, invoiceDate: p.invoiceDate, buyerName: p.buyerName }); return
  }
  out.facturas.push({
    file, fromPdf: true, waybillLocalIds: [], roamingId: p.roamingId || '', invoiceNumber: p.invoiceNumber, invoiceDate: p.invoiceDate, sellerTin: p.sellerTin,
    buyerTin: p.buyerTin, buyerName: p.buyerName || '', buyerAddress: p.buyerAddress || '', buyerOblastCode: null, buyerRayonCode: null,
    buyerDetails: { director: '', accountant: '', phone: '', account: p.buyerAccount, mfo: p.buyerMfo, vatCode: p.buyerVatCode },
    contractNumber: p.contractNumber, contractDate: p.contractDate, quantity: p.quantity, totalSum: p.totalSum,
    items: p.items.map(it => ({ ...it, packaging: it.packaging === 'unknown' ? null : it.packaging, unitCode: null })),
  })
}

/** Arxivdagi faktura saytda bormi (Roaming ID yoki raqam+sana+xaridor); yo'q bo'lsa qo'shiladi, bo'lsa bo'sh maydonlari to'ldiriladi */
async function saveFactura(orgId: string, inv: DocFactura): Promise<{ id: string; added: boolean }> {
  const r = await withOrgLock(orgId, tx => saveFacturaTx(tx, orgId, inv))
  if (r.added) {
    const official = inv.buyerOblastCode && inv.buyerRayonCode && inv.buyerAddress
      ? { addressText: inv.buyerAddress.slice(0, 300), oblastCode: inv.buyerOblastCode, rayonCode: inv.buyerRayonCode, verified: true, src: 'elex' as const }
      : null
    await upsertCustomer(orgId, inv.buyerTin, inv.buyerName, official, 'invoice', { legalAddress: inv.buyerAddress, ...inv.buyerDetails }).catch(() => null)
  }
  return r
}

async function saveFacturaTx(tx: any, orgId: string, inv: DocFactura): Promise<{ id: string; added: boolean }> {
  const existing = (inv.roamingId && await tx.buxInvoice.findFirst({ where: { orgId, roamingId: inv.roamingId } }))
    || await tx.buxInvoice.findFirst({ where: { orgId, buyerTin: inv.buyerTin, invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate } })
  if (existing) {
    const data: any = {}
    if (!existing.roamingId && inv.roamingId) data.roamingId = inv.roamingId
    if (!existing.buyerAddress && inv.buyerAddress) data.buyerAddress = inv.buyerAddress.slice(0, 300)
    if (!existing.buyerOblastCode && inv.buyerOblastCode) { data.buyerOblastCode = inv.buyerOblastCode; data.buyerRayonCode = inv.buyerRayonCode }
    if (!existing.contractNumber && inv.contractNumber) { data.contractNumber = inv.contractNumber; data.contractDate = inv.contractDate || null }
    if (Object.keys(data).length) await tx.buxInvoice.update({ where: { id: existing.id }, data })
    return { id: existing.id, added: false }
  }
  const created = await tx.buxInvoice.create({
    data: {
      orgId, source: inv.fromPdf ? 'pdf' : 'didox', roamingId: inv.roamingId || null,
      invoiceNumber: inv.invoiceNumber.slice(0, 60), invoiceDate: inv.invoiceDate || uzToday(),
      buyerTin: inv.buyerTin, buyerName: inv.buyerName.slice(0, 250), buyerAddress: inv.buyerAddress.slice(0, 300) || null,
      buyerOblastCode: inv.buyerOblastCode, buyerRayonCode: inv.buyerRayonCode,
      contractNumber: inv.contractNumber || null, contractDate: inv.contractDate || null,
      quantity: inv.quantity, totalSum: inv.totalSum, packaging: null, items: inv.items,
    },
  })
  return { id: created.id, added: true }
}

const isWeighed = (inv: any) => Array.isArray(inv.items) && inv.items.some((it: any) => num(it.unitQty) > 0)
const nativeSum = (inv: any) => (isWeighed(inv) ? inv.items.reduce((s: number, it: any) => s + nativeTotal(it), 0) : num(inv.quantity))

/** Hisobot qatorlariga hozirgi bo'lim: "allaqachon bor" faktura qayerda turganini foydalanuvchi qidirib yurmasin */
async function placeResults(orgId: string, results: DocResult[]): Promise<DocResult[]> {
  const ids = [...new Set(results.map(r => r.id).filter(Boolean))] as string[]
  const rows = ids.length ? await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, written: true, didoxDocStatus: true, items: true } }) : []
  const by = new Map<string, any>(rows.map((r: any) => [r.id, r]))
  return results.map(r => {
    const inv = r.id ? by.get(r.id) : null
    if (!inv) return r
    return { ...r, place: NO_TTY_STATUSES.includes(inv.didoxDocStatus) ? 'void' : inv.written ? 'written' : 'pending', needsTons: invoiceNeedsTons(inv) }
  })
}

/**
 * Didox arxivi → fakturalar TTY qamrovi. Arxivda faktura ham, TTY ham bo'lmasa — null (Excel ro'yxati — faqat TTY nazorati).
 * Holat faqat OSHADI (to'liq → qisman/yo'q bo'lib tushmaydi: arxiv to'liq bo'lmasligi mumkin), TTY raqamlari birlashadi.
 * Didox'da TTY'si to'liq bo'lgan, saytda TTY yozilmagan faktura "yozilgan" bo'ladi — saytda ikkinchi marta yozilmasin.
 */
export async function runInvoiceTtyCheck(orgId: string, files: Express.Multer.File[]) {
  const docs: Docs = { facturas: [], waybills: [], sheets: [], rejected: [] }
  // multer nomni latin1 deb beradi — kirill nomlar hisobotda buzilmasin
  for (const f of files) await collectDocs(Buffer.from(f.originalname || 'fayl', 'latin1').toString('utf8'), f.buffer, docs)
  const settings = await loadSettings(orgId)
  const companyTin = String(settings.companyTin || '').replace(/\D/g, '') || mostCommon(docs.facturas.map(f => f.sellerTin)) || mostCommon(docs.waybills.map(w => w.sellerTin))
  // Didox fakturalar ro'yxati (Excel/CSV): holat — rad etilgan / bekor qilingan
  const listRows: ListRow[] = []
  for (const sh of docs.sheets) {
    let rows
    try { rows = await sheetRows(sh.name, sh.buf) } catch { continue }
    const parsed = parseInvoiceList(rows, companyTin)
    if (parsed) listRows.push(...parsed)
  }
  if (!docs.facturas.length && !docs.waybills.length && !listRows.length && !docs.rejected.length) return null
  const docStatus = listRows.length ? await applyDocStatuses(orgId, listRows) : null
  const ourFacturas = docs.facturas.filter(f => !companyTin || !f.sellerTin || f.sellerTin === companyTin)
  const results: DocResult[] = docs.rejected.map(r => ({ ...r, outcome: 'rejected' as const }))
  const line = (f: DocFactura) => ({ file: f.file, invoiceNumber: f.invoiceNumber, invoiceDate: f.invoiceDate, buyerName: f.buyerName })
  for (const f of docs.facturas) if (!ourFacturas.includes(f)) results.push({ ...line(f), outcome: 'rejected', reason: `Sotuvchi boshqa korxona (STIR ${f.sellerTin}), tanlangan korxona — ${companyTin}` })
  const uniq = new Map<string, DocFactura>()
  const repeats: { f: DocFactura; key: string }[] = []
  for (const f of ourFacturas) {
    const key = f.roamingId || `${f.invoiceNumber}|${f.invoiceDate}|${f.buyerTin}`
    if (uniq.has(key)) repeats.push({ f, key }); else uniq.set(key, f)
  }

  let added = 0
  const localIds = new Map<string, string[]>()
  const savedId = new Map<string, string>()
  for (const [key, f] of uniq) {
    if (!f.items.length) { results.push({ ...line(f), outcome: 'rejected', reason: "Fakturada miqdori bor tovar qatori yo'q" }); continue }
    let r: { id: string; added: boolean }
    // Bittasi yozilmasa qolganlari to'xtamaydi, lekin sababi hisobotda ko'rinadi
    try { r = await saveFactura(orgId, f) } catch (e: any) {
      console.error('[Bux] faktura saqlanmadi', orgId, f.invoiceNumber, e?.message)
      results.push({ ...line(f), outcome: 'rejected', reason: "Bazaga yozishda xato — shu faylni qayta yuklang" }); continue
    }
    savedId.set(key, r.id)
    results.push({ ...line(f), id: r.id, outcome: r.added ? 'added' : 'exists', reason: '' })
    if (r.added) added++
    if (f.waybillLocalIds.length) localIds.set(r.id, f.waybillLocalIds)
  }
  for (const { f, key } of repeats) results.push({ ...line(f), id: savedId.get(key), outcome: savedId.has(key) ? 'exists' : 'rejected', reason: 'Shu faylda ikki marta uchradi' })
  if (added) ensureUnitCodes(orgId, [...uniq.values()].flatMap(f => f.items)).catch(() => null)

  // Davr: arxivdagi bizning fakturalar va TTY'lar sanalari
  const ourWaybills = docs.waybills.filter(w => !companyTin || w.sellerTin === companyTin)
  const dates = [...[...uniq.values()].map(f => f.invoiceDate), ...ourWaybills.map(w => w.date)].filter(Boolean).sort()
  const period = dates.length ? { from: dates[0], to: dates[dates.length - 1] } : null
  if (!period) return { facturas: uniq.size, added, notOurs: docs.facturas.length - ourFacturas.length, waybills: 0, foreign: docs.waybills.length, period: null, counts: { full: 0, partial: 0, none: 0 }, none: [], partial: [], orphans: [], docStatus, results: await placeResults(orgId, results) }

  const rows = await (prisma as any).buxInvoice.findMany({
    where: { orgId, invoiceDate: { gte: shiftDay(period.from, -MAX_DAYS), lte: period.to } },
    select: { id: true, invoiceNumber: true, invoiceDate: true, buyerTin: true, buyerName: true, contractNumber: true, quantity: true, items: true, written: true, ttyStatus: true, ttyQty: true, ttyNumbers: true, ttyVoidNumbers: true, didoxDocStatus: true },
  })
  // Rad etilgan / bekor qilingan faktura TTY talab qilmaydi va unga TTY bog'lanmaydi
  const mInv: MInvoice[] = rows.filter((r: any) => !NO_TTY_STATUSES.includes(r.didoxDocStatus)).map((r: any) => ({
    id: r.id, invoiceNumber: r.invoiceNumber, invoiceDate: r.invoiceDate, buyerTin: r.buyerTin, contractNumber: r.contractNumber,
    // Didox TTY'sida miqdor fakturadagi birlikda (taxta — m³), saytda esa tonna
    quantity: nativeSum(r), items: (Array.isArray(r.items) ? r.items : []).map((it: any) => ({ mxik: String(it.productMxik || ''), qty: nativeTotal(it) })),
    ...(isWeighed(r) ? { tolerance: 0.05 } : {}),
    waybillLocalIds: localIds.get(r.id),
  }))
  // Odam "Didox'da bekor qilingan" degan TTY'lar arxivda turaveradi (holatsiz) — qamrovga sanalmaydi
  const voided = new Map<string, string>()
  for (const r of rows) for (const n of Array.isArray(r.ttyVoidNumbers) ? r.ttyVoidNumbers : []) voided.set(`${ttyNoKey(String(n))}|${r.buyerTin}`, r.invoiceDate)
  const live = docs.waybills.filter(w => { const from = voided.get(`${ttyNoKey(w.no)}|${w.buyerTin}`); return !from || w.date < from })
  const m = matchInvoiceTty(mInv, live, companyTin, { maxDays: MAX_DAYS, period })

  // Saytda TTY yozilgan fakturalar (reyslar bor) — avtomatik "yozilgan" qilinmaydi, ular o'z holatida
  const ids = Object.keys(m.perInvoice)
  const withTrips = new Set<string>((ids.length ? await (prisma as any).buxTrip.findMany({ where: { orgId, invoiceId: { in: ids } }, select: { invoiceId: true }, distinct: ['invoiceId'] }) : []).map((t: any) => t.invoiceId))
  const now = new Date()
  const today = uzToday()
  const byId = new Map<string, any>(rows.map((r: any) => [r.id, r]))
  const final: Record<string, { status: TtyCover; qty: number; numbers: string[] }> = {}
  let autoWritten = 0
  await prisma.$transaction(async (tx: any) => {
    for (const [id, c] of Object.entries(m.perInvoice)) {
      const old = byId.get(id)
      const oldNums: string[] = Array.isArray(old.ttyNumbers) ? old.ttyNumbers : []
      const keepOld = old.ttyStatus && RANK[old.ttyStatus] > RANK[c.status]
      const status = (keepOld ? old.ttyStatus : c.status) as TtyCover
      const numbers = [...new Set([...oldNums, ...c.numbers])]
      const inTons = isWeighed(old) ? (status === 'full' ? num(old.quantity) : Math.round(c.qty * num(old.quantity) / nativeSum(old) * 1000) / 1000) : c.qty
      const qty = Math.max(num(old.ttyQty), inTons)
      final[id] = { status, qty, numbers }
      const data: any = { ttyStatus: status, ttyQty: qty, ttyNumbers: numbers, ttyMatch: c.match || old.ttyMatch || null, ttyCheckedAt: now }
      if (status === 'full' && !old.written && !withTrips.has(id)) { data.written = true; data.writtenAt = now; autoWritten++ }
      await tx.buxInvoice.update({ where: { id }, data })
    }
  }, { timeout: 60000 })

  const view = (id: string) => {
    const r = byId.get(id)
    return { id, invoiceNumber: r.invoiceNumber, invoiceDate: r.invoiceDate, buyerName: r.buyerName, buyerTin: r.buyerTin, quantity: num(r.quantity), ttyQty: final[id].qty, numbers: final[id].numbers, days: daysSince(r.invoiceDate, today), hasSiteTty: withTrips.has(id) }
  }
  const list = (st: TtyCover) => ids.filter(id => final[id].status === st && !(st === 'none' && withTrips.has(id))).map(view).sort((a, b) => b.days - a.days)
  const none = list('none'), partial = list('partial')
  return {
    facturas: uniq.size, added, notOurs: docs.facturas.length - ourFacturas.length,
    waybills: ourWaybills.length, foreign: m.foreign, period, autoWritten,
    counts: { full: ids.filter(id => final[id].status === 'full').length, partial: partial.length, none: none.length },
    none: none.slice(0, 300), partial: partial.slice(0, 300), docStatus, results: await placeResults(orgId, results),
    orphans: m.orphans.slice(0, 200).map(w => ({ no: w.no, date: w.date, buyerTin: w.buyerTin, plate: w.plate, qty: Math.round(w.products.reduce((s, p) => s + p.amount, 0) * 1000) / 1000 })),
  }
}

/**
 * Ro'yxatdagi holatlarni saytdagi fakturalarga yozish (oxirgi ro'yxat ustun — faktura qayta imzolanishi mumkin).
 * Natija: holatlar soni, saytda topilmaganlar, rad/bekor qilingan fakturalar (saytda TTY yozilganlari alohida belgi bilan).
 */
async function applyDocStatuses(orgId: string, list: ListRow[]) {
  const numbers = [...new Set(list.map(r => r.number.trim()))]
  const invs = await (prisma as any).buxInvoice.findMany({
    where: { orgId, invoiceNumber: { in: numbers } },
    select: { id: true, invoiceNumber: true, invoiceDate: true, buyerTin: true, buyerName: true, quantity: true, didoxDocStatus: true, didoxDocStatusAt: true },
  })
  const asOf = listAsOf(list)
  const byStatus: Record<string, number> = {}
  const hit = new Map<string, any>()
  for (const r of list) {
    byStatus[r.status] = (byStatus[r.status] || 0) + 1
  }
  const { statuses, unmatched: unknown } = resolveStatuses(list, invs as any[])
  const invBy = new Map<string, any>(invs.map((i: any) => [i.id, i]))
  // Eski ro'yxat yangiroq holatni bosmaydi (bekor/rad — istisno: u har doim yoziladi)
  const changed = statuses.filter(c => { const at = invBy.get(c.id).didoxDocStatusAt; return NO_TTY_STATUSES.includes(c.status) || !at || new Date(at) <= asOf })
  const groups = new Map<string, { status: DocStatus; text: string; ids: string[] }>()
  for (const c of changed) {
    hit.set(c.id, { ...invBy.get(c.id), status: c.status })
    const k = `${c.status}|${c.text}`
    const g = groups.get(k); if (g) g.ids.push(c.id); else groups.set(k, { status: c.status, text: c.text, ids: [c.id] })
  }
  await prisma.$transaction([...groups.values()].map(g => (prisma as any).buxInvoice.updateMany({ where: { orgId, id: { in: g.ids } }, data: { didoxDocStatus: g.status, didoxDocStatusText: g.text, didoxDocStatusAt: asOf } })))
  const voidIds = [...hit.values()].filter(v => NO_TTY_STATUSES.includes(v.status)).map(v => v.id)
  const tripInv = new Set<string>((voidIds.length ? await (prisma as any).buxTrip.findMany({ where: { orgId, invoiceId: { in: voidIds } }, select: { invoiceId: true }, distinct: ['invoiceId'] }) : []).map((t: any) => t.invoiceId))
  const voided = voidIds.map(id => { const v = hit.get(id); return { id, invoiceNumber: v.invoiceNumber, invoiceDate: v.invoiceDate, buyerName: v.buyerName, quantity: num(v.quantity), status: v.status as DocStatus, hasSiteTty: tripInv.has(id) } })
  return { stale: Date.now() - asOf.getTime() > STATUS_FRESH_HOURS * 3600_000, rows: list.length, matched: changed.length, unknown, byStatus, voided: voided.slice(0, 300), voidedWithTty: voided.filter(v => v.hasSiteTty).length }
}

/** Fakturalar ro'yxati uchun TTY qamrovi filtri: none — TTY yozilmagan (saytda ham yozilmagan), partial — qisman */
export function ttyWhere(tty: string): any | null {
  if (tty === 'none') return { ttyStatus: 'none', written: false, AND: [ACTIVE_DOC] }
  if (tty === 'partial') return { ttyStatus: 'partial', AND: [ACTIVE_DOC] }
  if (tty === 'void') return { didoxDocStatus: { in: NO_TTY_STATUSES } }
  if (tty === 'full') return { ttyStatus: 'full' }
  return null
}

/** GET /invoices/tty-export?tty=none|partial|all — rahbar uchun Excel: TTY yozilmagan / qisman fakturalar */
export async function exportInvoiceTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const tty = String(req.query.tty || 'all')
    const where: any = { orgId, ...(ttyWhere(tty) || { ttyStatus: { in: ['none', 'partial'] }, AND: [ACTIVE_DOC] }) }
    const rows = await (prisma as any).buxInvoice.findMany({ where, orderBy: [{ invoiceDate: 'asc' }], take: 20000 })
    const today = uzToday()
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('TTY qamrovi')
    ws.columns = [
      { header: 'Faktura №', key: 'no', width: 14 }, { header: 'Sana', key: 'date', width: 12 }, { header: 'Xaridor', key: 'buyer', width: 40 },
      { header: 'STIR', key: 'tin', width: 12 }, { header: 'Miqdor', key: 'qty', width: 10 }, { header: "TTY'dagi miqdor", key: 'ttyQty', width: 14 },
      { header: 'Holat', key: 'st', width: 16 }, { header: 'Necha kun', key: 'days', width: 10 }, { header: 'TTY raqamlari', key: 'nums', width: 40 },
    ]
    ws.getRow(1).font = { bold: true }
    const label: Record<string, string> = { none: 'TTY yozilmagan', partial: 'Qisman', full: "To'liq" }
    for (const r of rows) ws.addRow({
      no: r.invoiceNumber, date: r.invoiceDate.split('-').reverse().join('.'), buyer: r.buyerName, tin: r.buyerTin, qty: num(r.quantity),
      ttyQty: num(r.ttyQty), st: label[r.ttyStatus] || '', days: daysSince(r.invoiceDate, today), nums: (Array.isArray(r.ttyNumbers) ? r.ttyNumbers : []).join(', '),
    })
    const buf = Buffer.from(await wb.xlsx.writeBuffer())
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="TTY_qamrovi_${today}.xlsx"`)
    res.send(buf)
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

