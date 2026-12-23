// Buxgalteriya / ETTN — Didox bilan solishtirish: Didox'dan yuklab olingan ro'yxat ↔ saytda yaratilgan fayl reyslari.
// Natija reyslarga belgi (didoxStatus) sifatida yoziladi — oshadi; pasayish FAQAT ro'yxatda aniq rad/bekor bo'lsa. Miqdor ham solishtiriladi (didoxMismatch). Hech narsa o'chmaydi.
// "O'tmay qolganlar" fayli — saqlangan asl fayldan AYNAN o'sha qatorlar (raqam/ma'lumot o'zgarmaydi, yangi reys yaratilmaydi).

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError } from '../lib/buxCommon'
import { DIDOX_SHEET, DIDOX_HEADER, DIDOX_MERGES, DIDOX_DATA_ROW, colIndex, itemsOf } from '../lib/didoxRows'
import JSZip from 'jszip'
import { reconcileDidox, looksLikeImportTemplate, ReconError, Cell, ReconResult, waybillRow, WAYBILL_HEADER, mergeRecon, normNo, TripState } from '../lib/didoxReconcile'
import { ttyState, TtyState, lookedAtTargets, waybillMismatch } from '../lib/ttyControl'
import { parseWaybill, MWaybill } from '../lib/invoiceTtyMatch'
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
  for (const r of rows) ws.addRow(cells(r))
  for (const m of DIDOX_MERGES) ws.mergeCells(m)
  for (let r = 1; r < DIDOX_DATA_ROW - 1; r++) { const row = ws.getRow(r); row.font = { bold: true }; row.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' } }
  ws.columns.forEach(col => { col.width = 16 })
  for (const c of ['D', 'F', 'E', 'C']) ws.getColumn(c).numFmt = '@'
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

interface Sources { sheets: Cell[][][]; waybills: Cell[][]; skippedDocs: number; docs: MWaybill[] }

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
  src.sheets.push(await sheetRows(name, buf))
}

const RANK: Record<string, number> = { rejected: 1, draft: 2, sent: 3 }

/** Reysdagi tovar qatorlari soni (qopli/sochma guruhi bo'yicha) — faylga yoziladigan bilan bir xil */
export const tripItemRows = (inv: any, packaging: string) => inv ? itemsOf({
  invoice: { packaging: inv.packaging, quantity: Number(inv.quantity), items: Array.isArray(inv.items) ? inv.items : [] },
  packaging: packaging === 'bag' || packaging === 'bulk' ? packaging : 'any',
} as any).length : 1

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
  const src: Sources = { sheets: [], waybills: [], skippedDocs: 0, docs: [] }
  for (const f of files) await collectSources(f.originalname || 'fayl', f.buffer, src)
  const parts: Cell[][][] = [...src.sheets.filter(r => r.length)]
  if (src.waybills.length) parts.push([WAYBILL_HEADER, ...src.waybills])
  if (!parts.length) throw new BuxError("Faylda TTY topilmadi — Didox'dan TTY ro'yxati (Excel) yoki hujjatlar arxivini (zip) yuklang")
  const rows = parts.flat()
  const trips = await (prisma as any).buxTrip.findMany({ where: scopeWhere, orderBy: [{ date: 'asc' }, { ttnNumber: 'asc' }] })
  if (!trips.length) throw new BuxError("Solishtiriladigan TTY yo'q")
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
    const m = waybillMismatch(Number(t.quantity), tripItemRows(invById.get(t.invoiceId), t.packaging), docs)
    mismatch.set(m, [...(mismatch.get(m) || []), t.id])
  }
  await prisma.$transaction([
    ...[...mismatch.entries()].map(([m, ids]) => (prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: ids } }, data: { didoxMismatch: m, didoxQtyAt: now } })),
    ...Object.entries(groups).filter(([, ids]) => ids.length).map(([st, ids]) =>
      (prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: ids } }, data: { didoxStatus: st, didoxSource: 'auto', didoxCheckedAt: now, didoxLookedAt: now } })),
    ...(looked.length ? [(prisma as any).buxTrip.updateMany({ where: { orgId, id: { in: looked }, didoxStatus: null }, data: { didoxLookedAt: now } })] : []),
  ])

  // Natija: bitta fayl — uning hamma reysi; butun tashkilot — shu ro'yxat tegib o'tgan reyslar
  const touched = new Set<string>([...looked, ...Object.entries(result.trips).filter(([, st]) => st !== 'missing').map(([id]) => id)])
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
