// Buxgalteriya / ETTN — Didox bilan solishtirish: Didox'dan yuklab olingan ro'yxat ↔ saytda yaratilgan fayl reyslari.
// Natija reyslarga belgi (didoxStatus) sifatida yoziladi — oshadi; pasayish FAQAT ro'yxatda aniq rad/bekor bo'lsa. Miqdor ham solishtiriladi (didoxMismatch). Hech narsa o'chmaydi.
// "O'tmay qolganlar" fayli — saqlangan asl fayldan AYNAN o'sha qatorlar (raqam/ma'lumot o'zgarmaydi, yangi reys yaratilmaydi).

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError } from '../lib/buxCommon'
import { DIDOX_SHEET, DIDOX_HEADER, DIDOX_MERGES, DIDOX_DATA_ROW, colIndex, itemsOf, amountsOf } from '../lib/didoxRows'
import JSZip from 'jszip'
import { reconcileDidox, looksLikeImportTemplate, ReconError, Cell, ReconResult, waybillRow, WAYBILL_HEADER, mergeRecon, normNo, normDate, TripState } from '../lib/didoxReconcile'
import { ttyState, TtyState, lookedAtTargets, waybillMismatch } from '../lib/ttyControl'
import { groupByTty, reportMessage, ReportRow } from '../lib/didoxFileCheck'
import { parseWaybill, MWaybill } from '../lib/invoiceTtyMatch'
import { storedItemQty } from '../lib/tripItems'
import { loadSettings } from './settings'

const DIDOX_COLS = DIDOX_HEADER[0].length

/** Didox TTN import fayli: asl shablon sarlavhasi (3 qator, birlashtirilgan kataklar), ma'lumot 5-qatordan */
export async function writeDidoxWorkbook(rows: (string | number | null)[][]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'AutoHisob Buxgalteriya'
  const ws = wb.addWorksheet(DIDOX_SHEET)
  const cells = (r: (string | number | null)[]) => r.map(v => (v === '' ? null : v)) // bo'sh katak — haqiqatan bo'sh (Didox '' ni qiymat deb o'qimasin)
  for (const h of DIDOX_HEADER) ws.addRow(cells(h))
  while (ws.rowCount < DIDOX_DATA_ROW - 1) ws.addRow([])
  // Didox yo'riqnomasi: hamma maydon MATN formatida (JShShIR/IKPU raqam bo'lib buzilmasin)
  for (const r of rows) {
    const row = ws.addRow(cells(r).map(v => (v === null || v === undefined ? null : String(v))))
    row.eachCell(c => { c.numFmt = '@' })
  }
  for (const m of DIDOX_MERGES) ws.mergeCells(m)
  for (let r = 1; r < DIDOX_DATA_ROW - 1; r++) { const row = ws.getRow(r); row.font = { bold: true }; row.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' } }
  ws.columns.forEach(col => { col.width = 16 })
  return Buffer.from(await wb.xlsx.writeBuffer())
}

function plain(v: ExcelJS.CellValue): Cell {
  if (v === null || v === undefined) return null
  if (v instanceof Date || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v
  const o: any = v
  if (o.richText) return o.richText.map((t: any) => t.text).join('')
  if ('result' in o) return plain(o.result)
  if (o.text !== undefined) return String(o.text)
  return String(o)
}

/** Saqlangan ETTN faylining ma'lumot qatorlari (62 ustun) */
export async function storedRows(file: Buffer): Promise<(string | number | null)[][]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(file as any)
  const ws = wb.worksheets[0]
  const out: (string | number | null)[][] = []
  for (let r = DIDOX_DATA_ROW; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const vals: (string | number | null)[] = []
    for (let c = 1; c <= DIDOX_COLS; c++) {
      const v = plain(row.getCell(c).value)
      vals.push(v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'boolean' ? String(v) : (v ?? null) as any)
    }
    if (vals.some(v => v !== null && v !== '')) out.push(vals)
  }
  return out
}

/** Bitta jadval fayli (xlsx yoki csv) qatorlari — har varaq ketma-ket */
export async function sheetRows(name: string, buf: Buffer): Promise<Cell[][]> {
  const low = name.toLowerCase()
  if (low.endsWith('.xls')) throw new BuxError(`${name}: eski .xls formati — Excel'da "xlsx" qilib saqlab, qayta yuklang`)
  if (low.endsWith('.csv')) {
    const text = buf.toString('utf8').replace(/^\uFEFF/, '')
    const first = text.split('\n')[0]
    const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','
    return text.split(/\r?\n/).filter(l => l.trim()).map(l => l.split(sep).map(c => c.replace(/^"|"$/g, '').trim()))
  }
  const wb = new ExcelJS.Workbook()
  try { await wb.xlsx.load(buf as any) } catch { throw new BuxError(`${name}: Excel fayl o'qilmadi — Didox'dan xlsx, csv yoki zip arxiv yuklang`) }
  const out: Cell[][] = []
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, row => {
      const vals: Cell[] = []
      row.eachCell({ includeEmpty: true }, (cell, col) => { vals[col - 1] = plain(cell.value) })
      out.push(vals)
    })
  }
  if (looksLikeImportTemplate(out, DIDOX_HEADER as string[][])) {
    throw new BuxError(`${name}: bu saytda yaratilgan IMPORT fayli. Didox'ning o'zidan yuborilgan TTY ro'yxati yoki hujjatlar arxivini (zip) yuklang`)
  }
  return out
}

/** Didox import shabloni ko'rinishidagi fayl (Didox xatolar bilan qaytargan bo'lishi mumkin) — katak izohlari bilan; boshqa fayl — null */
async function reportRows(buf: Buffer): Promise<ReportRow[] | null> {
  const wb = new ExcelJS.Workbook()
  try { await wb.xlsx.load(buf as any) } catch { return null }
  const out: ReportRow[] = []
  for (const ws of wb.worksheets) {
    ws.eachRow({ includeEmpty: false }, row => {
      const cells: any[] = [], notes: string[] = []
      row.eachCell({ includeEmpty: true }, (cell, col) => {
        const v = plain(cell.value)
        cells[col - 1] = v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'boolean' ? String(v) : v
        const n: any = cell.note
        if (n) notes.push(typeof n === 'string' ? n : (n.texts || []).map((t: any) => t.text).join(''))
      })
      out.push({ cells: Array.from(cells), notes })
    })
  }
  return looksLikeImportTemplate(out.map(r => r.cells), DIDOX_HEADER as string[][]) ? out.slice(DIDOX_DATA_ROW - 2) : null
}

/** Xato fayli ↔ biz yozgan fayl: { reys id → Didox xabari } */
async function readReportErrors(orgId: string, trips: any[], reports: ReportRow[][]): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  const files = new Map<string, Map<string, any[][]>>()
  const byNo = new Map<string, any[]>()
  for (const t of trips) { const k = normNo(t.ttnNumber); byNo.set(k, [...(byNo.get(k) || []), t]) }
  for (const rep of reports) {
    for (const [no, rows] of groupByTty(rep, r => r.cells)) {
      const cands = byNo.get(no) || []
      const day = normDate(rows[0].cells[colIndex('D')])
      const t = cands.length === 1 ? cands[0] : cands.find((x: any) => x.date === day)
      if (!t || t.didoxStatus === 'sent') continue
      const bid = t.retryBatchId || t.batchId
      if (bid && !files.has(bid)) {
        const b = await (prisma as any).buxEttnBatch.findFirst({ where: { orgId, id: bid }, select: { file: true } })
        files.set(bid, b ? groupByTty(await storedRows(Buffer.from(b.file)), r => r) : new Map())
      }
      const ours = files.get(bid)?.get(no)
      if (!ours) continue
      const msg = reportMessage(rows, ours, DIDOX_COLS)
      if (msg) out.set(t.id, msg)
    }
  }
  return out
}

interface Sources { sheets: Cell[][][]; waybills: Cell[][]; skippedDocs: number; docs: MWaybill[]; reports: ReportRow[][] }

/**
 * Yuklangan fayl → manbalar. Didox hujjatlar arxivi: zip ichida har hujjat alohida zip (json + pdf + imzo);
 * TTY JSON'lari qatorga aylanadi, hisob-faktura va boshqa hujjatlar o'tkaziladi. Ichma-ich 3 darajagacha.
 */
async function collectSources(name: string, buf: Buffer, src: Sources, depth = 0): Promise<void> {
  const low = name.toLowerCase()
  if (low.endsWith('.zip')) {
    if (depth > 3) return
    let zip: JSZip
    try { zip = await JSZip.loadAsync(buf) } catch { throw new BuxError(`${name}: zip arxiv ochilmadi`) }
    for (const e of Object.values(zip.files)) {
      if (e.dir) continue
      const n = e.name.toLowerCase()
      if (n.endsWith('.zip') || n.endsWith('.json') || n.endsWith('.xlsx') || n.endsWith('.csv')) {
        await collectSources(e.name, await e.async('nodebuffer'), src, depth + 1)
      }
    }
    return
  }
  if (low.endsWith('.json')) {
    let doc: unknown
    try { doc = JSON.parse(buf.toString('utf8').replace(/^\uFEFF/, '')) } catch { src.skippedDocs++; return }
    const row = waybillRow(doc)
    const w = row && parseWaybill(doc)
    if (w) src.docs.push(w)
    if (row) src.waybills.push(row); else src.skippedDocs++
    return
  }
  const report = low.endsWith('.xlsx') ? await reportRows(buf) : null
  if (report) { src.reports.push(report); return }
  src.sheets.push(await sheetRows(name, buf))
}

const RANK: Record<string, number> = { rejected: 1, draft: 2, sent: 3 }

/** Reysdagi tovar qatorlari soni (qopli/sochma guruhi bo'yicha) — faylga yoziladigan bilan bir xil */
export const tripItemRows = (inv: any, packaging: string, items?: unknown) => Array.isArray(items) && items.length ? items.length : inv ? itemsOf({
  invoice: { packaging: inv.packaging, quantity: Number(inv.quantity), items: Array.isArray(inv.items) ? inv.items : [] },
  packaging: packaging === 'bag' || packaging === 'bulk' ? packaging : 'any',
} as any).length : 1

/** Reysning Didox'dagi miqdori: og'irligi kiritilgan taxtada — m³, qolganida tonnaning o'zi */
export function tripAmount(inv: any, t: any): number {
  const items = Array.isArray(inv?.items) ? inv.items : []
  if (!items.some((it: any) => Number(it.unitQty) > 0)) return Number(t.quantity)
  const parts = amountsOf({
    invoice: { packaging: inv.packaging, quantity: Number(inv.quantity), items }, quantity: Number(t.quantity),
    packaging: t.packaging === 'bag' || t.packaging === 'bulk' ? t.packaging : 'any', itemQty: storedItemQty(t.items, items, Number(t.quantity)),
  } as any)
  return Math.round(parts.reduce((s, p) => s + p.amount, 0) * 1000) / 1000
}

/** Fayl reyslari: asosiy fayl — batchId, qayta yuborish fayli — retryBatchId */
export const batchTripWhere = (orgId: string, b: { id: string; kind?: string | null }) =>
  b.kind === 'retry' ? { orgId, retryBatchId: b.id } : { orgId, batchId: b.id }

export const tripView = (t: any) => ({
  id: t.id, ttnNumber: t.ttnNumber, invoiceNumber: t.invoiceNumber, date: t.date, buyerName: t.buyerName, buyerTin: t.buyerTin,
  plateNumber: t.plateNumber, vehicleId: t.vehicleId, quantity: Number(t.quantity), attempts: t.attempts ?? 1,
})

/**
 * Didox ro'yxati/arxivi ↔ reyslar. scopeWhere — qaysi reyslar bilan solishtiriladi (bitta fayl yoki butun tashkilot).
 * Holat faqat OSHADI (yuborilgan hech qachon pasaymaydi). Ro'yxat qamragan sanadagi topilmagan reys — didoxLookedAt
 * (= "o'tmay qolgan"); qamrovdan tashqaridagi reys "tasdiq kutilmoqda"ligicha qoladi.
 */
export async function runDidoxCheck(orgId: string, scopeWhere: any, files: Express.Multer.File[], wholeScope: boolean) {
  if (!files.length) throw new BuxError("Didox'dan yuklab olingan arxiv (zip) yoki ro'yxat faylini tanlang")
  const src: Sources = { sheets: [], waybills: [], skippedDocs: 0, docs: [], reports: [] }
  for (const f of files) await collectSources(f.originalname || 'fayl', f.buffer, src)
  const parts: Cell[][][] = [...src.sheets.filter(r => r.length)]
  if (src.waybills.length) parts.push([WAYBILL_HEADER, ...src.waybills])
  if (!parts.length && !src.reports.length) throw new BuxError("Faylda TTY topilmadi — Didox'dan TTY ro'yxati (Excel) yoki hujjatlar arxivini (zip) yuklang")
  const rows = parts.flat()
  const trips = await (prisma as any).buxTrip.findMany({ where: scopeWhere, orderBy: [{ date: 'asc' }, { ttnNumber: 'asc' }] })
  if (!trips.length) throw new BuxError("Solishtiriladigan TTY yo'q")
  const reportErrors = await readReportErrors(orgId, trips, src.reports)
  if (!parts.length && !reportErrors.size) throw new BuxError("Bu saytda yaratilgan import fayli, unda Didox xatosi topilmadi. Didox'dan TTY ro'yxati, hujjatlar arxivi (zip) yoki Didox xatolar bilan qaytargan faylni yuklang")
  // Har TTY necha qatordan iborat bo'lishi mumkin (ko'p tovarli) — takrorni to'g'ri aniqlash uchun: faktura tovarlari soni
  const invs = await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(trips.map((t: any) => t.invoiceId))] } }, select: { id: true, items: true, packaging: true, quantity: true } })
  const itemCount = new Map<string, number>(invs.map((i: any) => [i.id, Array.isArray(i.items) ? Math.max(1, i.items.length) : 1]))
  const settings = await loadSettings(orgId)

  // Har manba (har Excel, arxiv JSON'lari) alohida solishtiriladi — ustun tartibi har birida boshqa
  const reconTrips = trips.map((t: any) => ({ id: t.id, ttnNumber: t.ttnNumber, date: t.date, buyerTin: t.buyerTin, itemRows: itemCount.get(t.invoiceId) || 1 }))
  const results: ReconResult[] = []
  const listed: Record<string, TripState> = {} // faqat ro'yxat (Excel) — haqiqiy holat ustuni shunda; arxivda holat yo'q
  let lastErr = ''
  for (const part of parts) {
    try {
      const r = reconcileDidox(part, reconTrips, settings.companyTin || '')
      results.push(r)
      if (src.sheets.includes(part) && r.columns.status !== null) for (const [id, st] of Object.entries(r.trips)) if (st !== 'missing' && (!listed[id] || RANK[st] > RANK[listed[id]])) listed[id] = st
    } catch (e) { if (e instanceof ReconError) lastErr = e.message; else throw e }
  }
  // Faqat xato fayli yuklangan — ro'yxat yo'q, boshqa TTY'lar holati o'zgarmaydi
  if (!results.length && reportErrors.size) results.push({ columns: { number: 0, date: null, sender: null, buyer: null, status: null, headerRow: null }, coverage: null, rows: [], trips: Object.fromEntries(trips.map((t: any) => [t.id, 'missing' as TripState])), duplicates: [], warnings: [] })
  if (!results.length) throw new BuxError(lastErr || "Faylda bizning TTY'lar topilmadi", 422)
  const result = mergeRecon(results)

  const now = new Date()
  const groups: Record<string, string[]> = { sent: [], draft: [], rejected: [] }
  for (const t of trips) {
    // Ro'yxat aniq aytgan holat arxivdan ustun: Didox'da keyin bekor/rad qilingan TTY "yuborilgan" bo'lib qolmasin
    const st = result.trips[t.id] = listed[t.id] || result.trips[t.id]
    if (st === 'rejected' && t.didoxStatus !== 'rejected') { groups.rejected.push(t.id); continue }
    // Qo'lda "Didox'da bekor qilindi" — arxiv (holatsiz) uni qaytarib "yuborilgan" qilmaydi
    if (!listed[t.id] && t.didoxStatus === 'rejected' && t.didoxSource === 'manual') continue
    if (st !== 'missing' && (RANK[st] || 0) > (RANK[t.didoxStatus] || 0)) groups[st].push(t.id)
  }
  const looked = lookedAtTargets(trips, result.trips, result.coverage)
  // Miqdor/hujjatlar soni — arxivdagi rasmiy TTY JSON'i bilan (har yuklashda qayta hisoblanadi)
  const company = String(settings.companyTin || '').replace(/\D/g, '')
  const docsBy = new Map<string, MWaybill[]>()
  for (const d of src.docs) {
    if (company && d.sellerTin && d.sellerTin !== company) continue
    const k = `${normNo(d.no)}|${d.date}|${d.buyerTin}`
    docsBy.set(k, [...(docsBy.get(k) || []), d])
  }
  const invById = new Map<string, any>(invs.map((i: any) => [i.id, i]))
  const mismatch = new Map<string | null, string[]>()
  for (const t of trips) {
    const docs = docsBy.get(`${normNo(t.ttnNumber)}|${t.date}|${String(t.buyerTin).replace(/\D/g, '')}`)
    if (!docs || t.didoxSource === 'manual') continue // qo'lda tekshirilgan — odam qarori ustun
    const m = waybillMismatch(tripAmount(invById.get(t.invoiceId), t), tripItemRows(invById.get(t.invoiceId), t.packaging, t.items), docs)
    mismatch.set(m, [...(mismatch.get(m) || []), t.id])
  }
  await prisma.$transaction([
    ...[...reportErrors.entries()].map(([id, text]) => (prisma as any).buxTrip.updateMany({ where: { orgId, id, OR: [{ didoxStatus: null }, { didoxStatus: { not: 'sent' } }] }, data: { didoxError: text, didoxErrorAt: now, didoxErrorByName: 'Didox fayli', didoxLookedAt: now } })),
    ...[...mismatch.entries()].map(([m, ids]) => (prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: ids } }, data: { didoxMismatch: m, didoxQtyAt: now } })),
    ...Object.entries(groups).filter(([, ids]) => ids.length).map(([st, ids]) =>
      (prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: ids } }, data: { didoxStatus: st, didoxSource: 'auto', didoxCheckedAt: now, didoxLookedAt: now } })),
    ...(looked.length ? [(prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: looked }, didoxStatus: null }, data: { didoxLookedAt: now } })] : []),
  ])

  // Natija: bitta fayl — uning hamma reysi; butun tashkilot — shu ro'yxat tegib o'tgan reyslar
  const touched = new Set<string>([...reportErrors.keys(), ...looked, ...Object.entries(result.trips).filter(([, st]) => st !== 'missing').map(([id]) => id)])
  const scope = wholeScope ? trips : trips.filter((t: any) => touched.has(t.id))
  const fresh = await (prisma as any).buxTrip.findMany({ where: { orgId, id: { in: scope.map((t: any) => t.id) } } })
  const byState = (st: TtyState) => fresh.filter((t: any) => ttyState(t) === st).map(tripView)
  const foreign = result.rows.filter(r => r.kind === 'foreign')
  const suspect = result.rows.filter(r => r.kind === 'suspect')
  const sent = byState('sent'), missing = byState('missing'), draft = byState('draft'), rejected = byState('rejected'), waiting = byState('waiting')
  return {
    total: fresh.length,
    counts: { sent: sent.length, missing: missing.length, draft: draft.length, rejected: rejected.length, waiting: waiting.length, foreign: foreign.length, suspect: suspect.length, duplicates: result.duplicates.length },
    newlySent: groups.sent.length,
    reportErrors: fresh.filter((t: any) => reportErrors.has(t.id) && t.didoxStatus !== 'sent').map((t: any) => ({ ttnNumber: t.ttnNumber, text: reportErrors.get(t.id) })),
    coverage: result.coverage,
    missing, draft, rejected, waiting,
    suspect: suspect.slice(0, 200),
    foreign: foreign.slice(0, 200),
    duplicates: result.duplicates,
    warnings: [
      ...result.warnings,
      ...((n: number) => (n ? [`${n} ta TTY'ning Didox'dagi miqdori yoki soni saytdagidan FARQ qiladi — TTY nazorati → Muammoli bo'limida ko'ring`] : []))([...mismatch.entries()].reduce((s, [m, ids]) => s + (m ? ids.length : 0), 0)),
    ],
    fileRows: rows.length - (src.waybills.length ? 1 : 0),
    archiveDocs: src.waybills.length,
    skippedDocs: src.skippedDocs,
  }
}

/** Bitta fayl bo'yicha solishtirish */
export async function didoxCheck(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { id: req.params.id, orgId }, select: { id: true, kind: true } })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    const data = await runDidoxCheck(orgId, batchTripWhere(orgId, b), (req.files as Express.Multer.File[]) || [], true)
    res.json({ success: true, data })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
