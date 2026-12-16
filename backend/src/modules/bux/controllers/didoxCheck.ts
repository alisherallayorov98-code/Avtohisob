// Buxgalteriya / ETTN — Didox bilan solishtirish: Didox'dan yuklab olingan ro'yxat ↔ saytda yaratilgan fayl reyslari.
// Natija reyslarga belgi (didoxStatus) sifatida yoziladi — faqat oshadi (yuborilgan hech qachon pasaymaydi), hech narsa o'chmaydi.
// "O'tmay qolganlar" fayli — saqlangan asl fayldan AYNAN o'sha qatorlar (raqam/ma'lumot o'zgarmaydi, yangi reys yaratilmaydi).

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, uzToday } from '../lib/buxCommon'
import { DIDOX_SHEET, DIDOX_HEADER, DIDOX_MERGES, DIDOX_DATA_ROW, colIndex } from '../lib/didoxRows'
import JSZip from 'jszip'
import { reconcileDidox, looksLikeImportTemplate, ReconError, Cell, TripState, ReconResult, waybillRow, WAYBILL_HEADER, mergeRecon } from '../lib/didoxReconcile'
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
async function sheetRows(name: string, buf: Buffer): Promise<Cell[][]> {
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

interface Sources { sheets: Cell[][][]; waybills: Cell[][]; skippedDocs: number }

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
    if (row) src.waybills.push(row); else src.skippedDocs++
    return
  }
  src.sheets.push(await sheetRows(name, buf))
}

const RANK: Record<string, number> = { rejected: 1, draft: 2, sent: 3 }

export async function didoxCheck(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { id: req.params.id, orgId } })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    const files = ((req.files as Express.Multer.File[]) || [])
    if (!files.length) throw new BuxError("Didox'dan yuklab olingan ro'yxat faylini tanlang")
    const src: Sources = { sheets: [], waybills: [], skippedDocs: 0 }
    for (const f of files) await collectSources(f.originalname || 'fayl', f.buffer, src)
    const parts: Cell[][][] = [...src.sheets.filter(r => r.length)]
    if (src.waybills.length) parts.push([WAYBILL_HEADER, ...src.waybills])
    if (!parts.length) throw new BuxError("Faylda TTY topilmadi — Didox'dan TTY ro'yxati (Excel) yoki hujjatlar arxivini (zip) yuklang")
    const rows = parts.flat()
    const trips = await (prisma as any).buxTrip.findMany({ where: { orgId, batchId: b.id }, orderBy: [{ invoiceNumber: 'asc' }, { ttnNumber: 'asc' }] })
    if (!trips.length) throw new BuxError("Bu faylda reys yo'q")
    // Har TTY necha qatordan iborat (ko'p tovarli) — takrorni to'g'ri aniqlash uchun
    const itemRows = new Map<string, number>()
    const C = colIndex('C')
    for (const r of await storedRows(Buffer.from(b.file))) { const k = String(r[C] ?? ''); itemRows.set(k, (itemRows.get(k) || 0) + 1) }
    const settings = await loadSettings(orgId)

    // Har manba (har Excel, arxiv JSON'lari) alohida solishtiriladi — ustun tartibi har birida boshqa
    const reconTrips = trips.map((t: any) => ({ id: t.id, ttnNumber: t.ttnNumber, date: t.date, buyerTin: t.buyerTin, itemRows: itemRows.get(t.ttnNumber) || 1 }))
    const results: ReconResult[] = []
    let lastErr = ''
    for (const part of parts) {
      try { results.push(reconcileDidox(part, reconTrips, settings.companyTin || '')) } catch (e) { if (e instanceof ReconError) lastErr = e.message; else throw e }
    }
    if (!results.length) throw new BuxError(lastErr || "Faylda bu ETTN faylining TTY'lari topilmadi", 422)
    const result = mergeRecon(results)

    // Belgilar faqat oshadi: avval "yuborilgan" bo'lgan reys keyingi ro'yxatda bo'lmasa ham "yuborilgan" qoladi
    const now = new Date()
    const groups: Record<string, string[]> = { sent: [], draft: [], rejected: [] }
    for (const t of trips) {
      const st = result.trips[t.id]
      if (st !== 'missing' && (RANK[st] || 0) > (RANK[t.didoxStatus] || 0)) groups[st].push(t.id)
    }
    await prisma.$transaction(Object.entries(groups).filter(([, ids]) => ids.length).map(([st, ids]) =>
      (prisma as any).buxTrip.updateMany({ where: { orgId, batchId: b.id, id: { in: ids } }, data: { didoxStatus: st, didoxCheckedAt: now } })))

    const fresh = await (prisma as any).buxTrip.findMany({ where: { orgId, batchId: b.id }, select: { id: true, didoxStatus: true } })
    const finalState = new Map<string, TripState>(fresh.map((t: any) => [t.id, (t.didoxStatus || 'missing') as TripState]))
    const view = (t: any) => ({ id: t.id, ttnNumber: t.ttnNumber, date: t.date, buyerName: t.buyerName, buyerTin: t.buyerTin, plateNumber: t.plateNumber, quantity: Number(t.quantity) })
    const byState = (s: TripState) => trips.filter((t: any) => finalState.get(t.id) === s).map(view)
    const foreign = result.rows.filter(r => r.kind === 'foreign')
    const suspect = result.rows.filter(r => r.kind === 'suspect')
    const sent = byState('sent'), missing = byState('missing'), draft = byState('draft'), rejected = byState('rejected')

    res.json({
      success: true,
      data: {
        total: trips.length,
        counts: { sent: sent.length, missing: missing.length, draft: draft.length, rejected: rejected.length, foreign: foreign.length, suspect: suspect.length, duplicates: result.duplicates.length },
        newlySent: groups.sent.length,
        missing, draft, rejected,
        suspect: suspect.slice(0, 200),
        foreign: foreign.slice(0, 200),
        duplicates: result.duplicates,
        warnings: result.warnings,
        fileRows: rows.length - (src.waybills.length ? 1 : 0),
        archiveDocs: src.waybills.length,
        skippedDocs: src.skippedDocs,
      },
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** O'tmay qolgan (Didox'da topilmagan) TTY'lar — saqlangan fayldan AYNAN o'sha qatorlar, tartib raqami qayta */
export async function downloadMissing(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { id: req.params.id, orgId } })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    const trips = await (prisma as any).buxTrip.findMany({ where: { orgId, batchId: b.id }, select: { ttnNumber: true, didoxStatus: true } })
    if (!trips.some((t: any) => t.didoxStatus)) throw new BuxError("Avval Didox ro'yxati bilan solishtiring")
    const missing = new Set(trips.filter((t: any) => !t.didoxStatus).map((t: any) => t.ttnNumber))
    if (!missing.size) throw new BuxError("O'tmay qolgan TTY yo'q — hammasi Didox'da bor")
    const C = colIndex('C'), A = colIndex('A')
    const rows = (await storedRows(Buffer.from(b.file))).filter(r => missing.has(String(r[C] ?? '')))
    const seq = new Map<string, number>()
    for (const r of rows) {
      const k = String(r[C])
      if (!seq.has(k)) seq.set(k, seq.size + 1)
      r[A] = seq.get(k)!
    }
    if (seq.size !== missing.size) throw new BuxError(`Asl faylda ${missing.size - seq.size} ta TTY qatori topilmadi — faylni qayta yarating`, 409)
    const buffer = await writeDidoxWorkbook(rows)
    const fileName = `TTN_Didox_qayta_${uzToday().split('-').reverse().join('.')}_${seq.size}reys.xlsx`
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('X-File-Name', encodeURIComponent(fileName))
    res.setHeader('Access-Control-Expose-Headers', 'X-File-Name, Content-Disposition')
    res.send(buffer)
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
