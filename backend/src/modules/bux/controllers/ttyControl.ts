// Buxgalteriya / ETTN — "TTY nazorati": barcha fayllardagi TTY'lar bitta ro'yxatda (Didox holati bilan),
// o'tmay qolganlar sababi (hozirgi ma'lumot qayta tekshiriladi), qayta yuborish fayli (o'sha TTY raqami, YANGI ma'lumot),
// qo'lda "yuborilgan" belgisi, TTY'ni bekor qilib qayta taqsimlash, Excel.

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num, uzToday, DAY_RE } from '../lib/buxCommon'
import { validateAllocations, EttnAllocation } from '../lib/ettnRows'
import { buildDidoxRows, validateDidox, DidoxSettings, colIndex, FILE_LAYOUT } from '../lib/didoxRows'
import { checkDidoxRows } from '../lib/didoxFileCheck'
import { resolveStreetHouse } from '../lib/streetHouse'
import { ttyState, ttyGroup, tripIssues, waitingDays, fixTarget, reverseDidoxAddress, TtyState, FixTarget } from '../lib/ttyControl'
import { ttyBlockReason, ttyStatusWarning } from '../lib/invoiceStatus'
import { loadSettings, ensureUnitCodes } from './settings'
import { runDidoxCheck, tripItemRows, storedRows, writeDidoxWorkbook } from './didoxCheck'
import { runInvoiceTtyCheck } from './invoiceTty'
import { storedItemQty } from '../lib/tripItems'
import { withOrgLock } from './orgLock'
import { voidDeletedTrips } from './ttyVoid'
import { duplicateReason } from '../lib/ttyDuplicate'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const STATE_LABEL: Record<TtyState, string> = { sent: 'Yuborilgan', draft: 'Qoralama', rejected: 'Rad etilgan', missing: "O'tmay qolgan", waiting: 'Tasdiq kutilmoqda' }

export interface Reason { text: string; fix: FixTarget; vehicleId?: string | null; buyerTin?: string | null; invoiceId?: string | null; invoiceNumber?: string | null }

function didoxSettingsOf(settings: any, unitCodes: Record<string, string>): DidoxSettings {
  return {
    companyTin: settings.companyTin, loadingOblast: settings.loadingOblast, loadingRayon: settings.loadingRayon,
    loadingAddress: settings.loadingAddress, loadingResponsiblePinfl: settings.loadingResponsiblePinfl,
    deliveryCostPerKm: num(settings.deliveryCostPerKm), unitCodes,
  }
}

/**
 * TTY'lar uchun HOZIRGI ma'lumot (faktura, mashina, sozlamalar) bilan allocation qurish va har birini tekshirish.
 * Manzil: reysda saqlangan → bo'lmasa asl fayl qatoridan tiklanadi. TTY raqami va sanasi o'zgarmaydi.
 */
export async function freshAllocations(orgId: string, trips: any[]) {
  const settings = await loadSettings(orgId)
  const invoices = await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(trips.map(t => t.invoiceId))] } } })
  const invMap = new Map<string, any>(invoices.map((i: any) => [i.id, i]))
  const vIds = [...new Set(trips.map(t => t.vehicleId).filter(Boolean))] as string[]
  const vehicles = vIds.length ? await (prisma as any).buxVehicle.findMany({ where: { orgId, id: { in: vIds } } }) : []
  const vMap = new Map<string, any>(vehicles.map((v: any) => [v.id, v]))

  // Manzili saqlanmagan eski reyslar — asl fayl qatoridan (AN/AO/AP)
  const fileRows = new Map<string, Map<string, (string | number | null)[]>>()
  const needFile = [...new Set(trips.filter(t => !t.addrOblast && t.batchId).map(t => t.batchId))] as string[]
  for (const bid of needFile) {
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { orgId, id: bid }, select: { file: true } })
    if (!b) continue
    const m = new Map<string, (string | number | null)[]>()
    for (const r of await storedRows(Buffer.from(b.file))) { const k = String(r[colIndex('C')] ?? ''); if (!m.has(k)) m.set(k, r) }
    fileRows.set(bid, m)
  }
  const addressOf = (t: any) => {
    if (t.addrOblast) return { oblastCode: t.addrOblast, rayonCode: t.addrRayon || '', street: t.addrStreet || '', house: t.addrHouse || '', addressText: t.addrText || '' }
    const r = fileRows.get(t.batchId)?.get(t.ttnNumber)
    return r ? reverseDidoxAddress(r[colIndex('AN')], r[colIndex('AO')], r[colIndex('AP')]) : null
  }

  const unitCodes = await ensureUnitCodes(orgId, invoices.flatMap((i: any) => i.items || []))
  const ds = didoxSettingsOf(settings, unitCodes)
  const settingsErrors = validateDidox([], ds)
  { const ld = resolveStreetHouse({ addressText: settings.loadingAddress })
    if (!ld.street || !ld.house) settingsErrors.push("Yuklash manzilida ko'cha va uy raqami kerak — Sozlamalar bo'limida kiriting") }
  const settingsSet = new Set(settingsErrors)

  const ok: { trip: any; alloc: EttnAllocation }[] = []
  const blocked: { trip: any; reasons: Reason[] }[] = []
  const warnings = new Set<string>()
  for (const t of trips) {
    const inv = invMap.get(t.invoiceId), v = t.vehicleId ? vMap.get(t.vehicleId) : null
    const reason = (text: string): Reason => ({ text, fix: fixTarget(text), vehicleId: t.vehicleId, buyerTin: t.buyerTin, invoiceId: t.invoiceId, invoiceNumber: t.invoiceNumber })
    if (!inv) { blocked.push({ trip: t, reasons: [reason("Faktura o'chirilgan — TTY'ni bekor qilib, fakturani qayta yuklang")] }); continue }
    const why = ttyBlockReason(inv)
    if (why) { blocked.push({ trip: t, reasons: [reason(`Faktura № ${inv.invoiceNumber}: ${why}`)] }); continue }
    if (!v) { blocked.push({ trip: t, reasons: [reason(`Mashina ${t.plateNumber} ro'yxatda yo'q — TTY'ni bekor qilib, boshqa mashina bilan qayta taqsimlang`)] }); continue }
    const address = addressOf(t)
    if (!address) { blocked.push({ trip: t, reasons: [reason("Tushirish manzili topilmadi — TTY'ni bekor qilib, qayta taqsimlang")] }); continue }
    const alloc: EttnAllocation = {
      invoice: {
        id: inv.id, invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate, contractNumber: inv.contractNumber, contractDate: inv.contractDate,
        buyerTin: inv.buyerTin, quantity: num(inv.quantity), packaging: inv.packaging, items: inv.items || [],
      },
      vehicle: {
        plateNumber: v.plateNumber, trailerPlate: v.trailerPlate, driverPinfl: v.driverPinfl, ownerType: v.ownerType,
        vehicleModel: v.vehicleModel, trailerModel: v.trailerModel, carrierTin: v.carrierTin, customerTin: v.customerTin,
      },
      quantity: num(t.quantity), packaging: (t.packaging === 'bag' || t.packaging === 'bulk') ? t.packaging : 'any',
      address: { oblastCode: address.oblastCode, rayonCode: address.rayonCode, addressText: address.addressText, street: address.street, house: address.house },
      ttnDate: t.date, ttnNumber: t.ttnNumber,
      itemQty: storedItemQty(t.items, inv.items || [], num(t.quantity)),
    }
    const errs = [...validateAllocations([alloc]), ...validateDidox([alloc], ds)].filter(e => !settingsSet.has(e))
    if (!address.street) errs.push(`Faktura № ${inv.invoiceNumber}: tushirish manzilida ko'cha kiritilmagan`)
    else if (!address.house) errs.push(`Faktura № ${inv.invoiceNumber}: tushirish manzilida uy raqami kiritilmagan`)
    if (!errs.length) errs.push(...checkDidoxRows(buildDidoxRows([alloc], ds).rows))
    if (errs.length) { blocked.push({ trip: t, reasons: [...new Set(errs)].map(reason) }); continue }
    ok.push({ trip: t, alloc })
    const w = ttyStatusWarning(inv)
    if (w) warnings.add(`Faktura № ${inv.invoiceNumber}: ${w}`)
  }
  return { ok, blocked, warnings: [...warnings], settingsErrors: settingsErrors.map(text => ({ text, fix: fixTarget(text) } as Reason)), ds }
}

function parseFilters(req: BuxRequest) {
  const group = String(req.query.group || 'problem')
  const q = String(req.query.q || '').trim().toLowerCase()
  const from = String(req.query.from || ''), to = String(req.query.to || '')
  const batchId = String(req.query.batchId || '')
  return { group, q, from: DAY_RE.test(from) ? from : '', to: DAY_RE.test(to) ? to : '', batchId }
}

async function filteredTrips(req: BuxRequest) {
  const { orgId } = req.buxUser!
  const f = parseFilters(req)
  const where: any = { orgId }
  if (f.from || f.to) where.date = { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lte: f.to } : {}) }
  if (f.batchId) where.OR = [{ batchId: f.batchId }, { retryBatchId: f.batchId }]
  const all = await (prisma as any).buxTrip.findMany({ where, orderBy: [{ date: 'desc' }, { ttnNumber: 'asc' }], take: 20000 })
  const today = uzToday()
  const invRows = all.length ? await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(all.map((t: any) => t.invoiceId))] as string[] } }, select: { id: true, didoxDocStatus: true, items: true, packaging: true, quantity: true } }) : []
  const invBy = new Map<string, any>(invRows.map((i: any) => [i.id, i]))
  const searched = f.q ? all.filter((t: any) => [t.ttnNumber, t.invoiceNumber, t.buyerName, t.buyerTin, t.plateNumber].some(x => String(x || '').toLowerCase().includes(f.q))) : all
  const withState = searched.map((t: any) => { const st = ttyState(t); const inv = invBy.get(t.invoiceId); const issues = tripIssues(t, inv && { didoxDocStatus: inv.didoxDocStatus, itemRows: tripItemRows(inv, t.packaging, t.items) }); return { t, st, issues, grp: issues.length ? 'problem' : ttyGroup(st), days: waitingDays(t, today) } })
  const counts = { problem: 0, waiting: 0, sent: 0, all: withState.length, waitingOld: 0 }
  for (const x of withState) { counts[x.grp as 'problem' | 'waiting' | 'sent']++; if (x.grp === 'waiting' && x.days >= 3) counts.waitingOld++ }
  const list = f.group === 'all' ? withState : withState.filter((x: any) => x.grp === f.group)
  return { orgId, list, counts, f }
}

async function batchNames(orgId: string, list: any[]) {
  const ids = [...new Set(list.flatMap((x: any) => [x.t.batchId, x.t.retryBatchId]).filter(Boolean))] as string[]
  const rows = ids.length ? await (prisma as any).buxEttnBatch.findMany({ where: { orgId, id: { in: ids } }, select: { id: true, fileName: true, kind: true } }) : []
  return new Map<string, any>(rows.map((b: any) => [b.id, b]))
}

export async function listTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, list, counts } = await filteredTrips(req)
    const page = list.slice(0, 1000)
    // Muammoli TTY'lar sababi — hozirgi ma'lumot bilan qayta tekshiriladi
    const problemTrips = page.filter((x: any) => x.grp === 'problem' && x.st !== 'sent').map((x: any) => x.t).slice(0, 400)
    const reasons = new Map<string, Reason[]>()
    let settingsErrors: Reason[] = []
    if (problemTrips.length) {
      const fa = await freshAllocations(orgId, problemTrips)
      for (const b of fa.blocked) reasons.set(b.trip.id, b.reasons)
      for (const o of fa.ok) reasons.set(o.trip.id, [])
      settingsErrors = fa.settingsErrors
    }
    const names = await batchNames(orgId, page)
    res.json({
      success: true,
      counts,
      settingsErrors,
      total: list.length,
      data: page.map(({ t, st, days, issues }: any) => ({
        issues,
        id: t.id, ttnNumber: t.ttnNumber, invoiceId: t.invoiceId, invoiceNumber: t.invoiceNumber, date: t.date,
        buyerName: t.buyerName, buyerTin: t.buyerTin, plateNumber: t.plateNumber, vehicleId: t.vehicleId, packaging: t.packaging,
        quantity: num(t.quantity), state: st, days, attempts: t.attempts ?? 1, lateDays: t.lateDays,
        batch: names.get(t.batchId) || null, retryBatch: t.retryBatchId ? names.get(t.retryBatchId) || null : null, retriedAt: t.retriedAt,
        didoxSource: t.didoxSource, didoxNote: t.didoxNote, markedBy: t.didoxMarkedByName, markedAt: t.didoxMarkedAt,
        didoxError: t.didoxError, didoxErrorBy: t.didoxErrorByName, reassignedFrom: t.reassignedFrom, reassignedBy: t.reassignedByName,
        reasons: reasons.get(t.id),
      })),
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Didox arxivi/ro'yxatlari: avval fakturalar (arxivdagi yangi faktura qo'shiladi, holatlar), keyin reyslar holati — bitta yuklashda */
export async function runFullCheck(orgId: string, files: Express.Multer.File[]) {
  if (!files.length) throw new BuxError("Didox'dan yuklab olingan arxiv (zip) yoki ro'yxat faylini tanlang")
  const invoices = await runInvoiceTtyCheck(orgId, files)
  let tty: any = null
  let ttyError = ''
  try { tty = await runDidoxCheck(orgId, { orgId }, files, false) } catch (e) { if (e instanceof BuxError && invoices) ttyError = e.message; else throw e }
  return { ...(tty || {}), tty: !!tty, ttyError, invoices }
}

/** Barcha fayllar bo'yicha Didox arxivi/ro'yxati — qaysi faylga tegishliligini sayt o'zi topadi */
export async function checkAllTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    res.json({ success: true, data: await runFullCheck(req.buxUser!.orgId, (req.files as Express.Multer.File[]) || []) })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

async function pickTrips(orgId: string, raw: unknown) {
  const ids = Array.isArray(raw) ? [...new Set(raw.map(String))].slice(0, 2000) : []
  if (!ids.length) throw new BuxError("TTY tanlanmagan")
  return (prisma as any).buxTrip.findMany({ where: { orgId, id: { in: ids } }, orderBy: [{ date: 'asc' }, { ttnNumber: 'asc' }] })
}

/**
 * Qayta yuborish fayli: tanlangan (yuborilmagan) TTY'lar — o'sha raqam va sana, HOZIRGI ma'lumot bilan.
 * dryRun — faqat tekshiruv (qaysilari tayyor, qaysilari nima sababdan to'xtaydi). Didox'da bo'lishi mumkin bo'lgani
 * (lib/ttyDuplicate) — faqat includeDraft ("Didox'da yo'qligini tekshirdim") bilan, aks holda ikki marta bo'ladi.
 */
export async function retryTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, name: userName, id: userId } = req.buxUser!
    const trips = await pickTrips(orgId, req.body?.ids)
    const includeDraft = !!req.body?.includeDraft
    const skipped: { trip: any; reasons: Reason[] }[] = []
    const candidates: any[] = []
    const invNos = new Map<string, unknown>((await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: [...new Set(trips.map((t: any) => t.invoiceId))] as string[] } }, select: { id: true, ttyNumbers: true } })).map((i: any) => [i.id, i.ttyNumbers]))
    let needCheck = 0
    for (const t of trips) {
      const why = duplicateReason(t, invNos.get(t.invoiceId))
      if (ttyState(t) === 'sent') skipped.push({ trip: t, reasons: [{ text: "Didox'da yuborilgan — qayta yuborilmaydi", fix: 'invoice' }] })
      else {
        if (why) needCheck++
        if (why && !includeDraft) skipped.push({ trip: t, reasons: [{ text: `Ikki marta ketishi mumkin: ${why}`, fix: 'invoice' }] })
        else candidates.push(t)
      }
    }
    const fa = candidates.length ? await freshAllocations(orgId, candidates) : { ok: [], blocked: [], warnings: [] as string[], settingsErrors: [] as Reason[], ds: {} as DidoxSettings }
    const blocked = [...skipped, ...fa.blocked]
    const view = (t: any) => ({ id: t.id, ttnNumber: t.ttnNumber, invoiceNumber: t.invoiceNumber, date: t.date, buyerName: t.buyerName, plateNumber: t.plateNumber, quantity: num(t.quantity), state: ttyState(t), attempts: t.attempts ?? 1 })

    if (req.body?.dryRun) {
      res.json({ success: true, data: {
        ready: fa.settingsErrors.length ? [] : fa.ok.map(o => view(o.trip)),
        blocked: [...blocked.map(b => ({ ...view(b.trip), reasons: b.reasons })), ...(fa.settingsErrors.length ? fa.ok.map(o => ({ ...view(o.trip), reasons: fa.settingsErrors })) : [])],
        settingsErrors: fa.settingsErrors, needCheck, warnings: fa.warnings,
      } })
      return
    }
    if (fa.settingsErrors.length) { res.status(422).json({ success: false, error: 'Sozlamalardagi kamchilikni tuzating', errors: fa.settingsErrors.map(e => e.text) }); return }
    if (!fa.ok.length) { res.status(422).json({ success: false, error: "Qayta yuborishga tayyor TTY yo'q — avval sabablarni tuzating", errors: blocked.flatMap(b => b.reasons.map(r => `${b.trip.ttnNumber}: ${r.text}`)).slice(0, 50) }); return }

    const built = buildDidoxRows(fa.ok.map(o => o.alloc), fa.ds)
    const buffer = await writeDidoxWorkbook(built.rows)
    const totalTons = r3(fa.ok.reduce((s, o) => s + num(o.trip.quantity), 0))
    const fileName = `TTN_Didox_qayta_${uzToday().split('-').reverse().join('.')}_${fa.ok.length}reys.xlsx`
    const now = new Date()
    const batch = await withOrgLock(orgId, async (tx: any) => {
      const b = await tx.buxEttnBatch.create({
        data: { orgId, kind: 'retry', fileName, file: buffer, invoiceCount: new Set(fa.ok.map(o => o.trip.invoiceId)).size, tripCount: fa.ok.length, totalTons, createdById: userId, createdByName: userName },
      })
      for (const o of fa.ok) {
        const a = o.alloc.address
        // Shu orada boshqa oynada qayta yuborilgan yoki holati o'zgargan bo'lsa — ikkinchi fayl berilmaydi
        const u = await tx.buxTrip.updateMany({
          where: { orgId, id: o.trip.id, attempts: o.trip.attempts, didoxStatus: o.trip.didoxStatus },
          data: {
            attempts: { increment: 1 }, retryBatchId: b.id, retriedAt: now, didoxLookedAt: null, didoxStatus: null, didoxSource: null,
            didoxMismatch: null, didoxQtyAt: null, fileLayout: FILE_LAYOUT,
            addrOblast: a.oblastCode, addrRayon: a.rayonCode, addrStreet: a.street || null, addrHouse: a.house || null, addrText: a.addressText || null,
          },
        })
        if (!u.count) throw new BuxError(`TTY ${o.trip.ttnNumber} hozirgina o'zgardi (fayl allaqachon yaratilgan bo'lishi mumkin) — sahifani yangilang`, 409)
      }
      return b
    })
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('X-Batch-Id', batch.id)
    res.setHeader('X-File-Name', encodeURIComponent(fileName))
    res.setHeader('X-Skipped', String(blocked.length))
    res.setHeader('Access-Control-Expose-Headers', 'X-Batch-Id, X-File-Name, X-Skipped, Content-Disposition')
    res.send(buffer)
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/** Qo'lda belgi: "yuborilgan" (izoh majburiy) yoki qo'lda qo'yilgan belgini olib tashlash */
export async function markTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, name: userName } = req.buxUser!
    const trips = await pickTrips(orgId, req.body?.ids)
    const ids = trips.map((t: any) => t.id)
    if (req.body?.cancelled) {
      // Didox'da bekor qilingan (buxgalter o'zi tekshirgan) — TTY qayta yuborishga yoki o'chirishga ochiladi
      const note = String(req.body?.note || '').trim().slice(0, 300)
      if (note.length < 3) throw new BuxError("Izoh yozing (masalan: \"Didox'da bekor qilindi\")")
      const r = await (prisma as any).buxTrip.updateMany({
        where: { orgId, id: { in: ids } },
        data: { didoxStatus: 'rejected', didoxSource: 'manual', didoxNote: note, didoxMarkedByName: userName, didoxMarkedAt: new Date(), didoxMismatch: null, didoxQtyAt: null, fileLayout: FILE_LAYOUT },
      })
      res.json({ success: true, message: `${r.count} ta TTY "Didox'da bekor qilingan" deb belgilandi` })
      return
    }
    if (req.body?.sent) {
      const note = String(req.body?.note || '').trim().slice(0, 300)
      if (note.length < 3) throw new BuxError('Izoh yozing (masalan: "Didox\'da qo\'lda yuborildi")')
      const r = await (prisma as any).buxTrip.updateMany({
        where: { orgId, id: { in: ids } },
        data: { didoxMismatch: null, didoxQtyAt: new Date(), didoxStatus: 'sent', didoxSource: 'manual', didoxNote: note, didoxMarkedByName: userName, didoxMarkedAt: new Date(), didoxCheckedAt: new Date() },
      })
      res.json({ success: true, message: `${r.count} ta TTY "yuborilgan" deb belgilandi` })
      return
    }
    const r = await (prisma as any).buxTrip.updateMany({
      where: { orgId, id: { in: ids }, didoxSource: 'manual' },
      data: { didoxStatus: null, didoxSource: null, didoxNote: null, didoxMarkedByName: null, didoxMarkedAt: null, didoxQtyAt: null },
    })
    res.json({ success: true, message: r.count ? `${r.count} ta TTY'dan qo'lda qo'yilgan belgi olib tashlandi` : "Qo'lda belgilangan TTY tanlanmagan (Didox'dan kelgan belgi o'zgarmaydi)" })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/**
 * TTY'ni bekor qilish (qayta taqsimlash uchun): faqat Didox'da YUBORILMAGAN TTY'lar o'chadi; boshqa TTY'si
 * qolmagan faktura yana "Kutilmoqda". Tasdiq majburiy.
 */
export async function cancelTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    if (req.body?.confirm !== true) throw new BuxError('Tasdiq kerak')
    const trips = await pickTrips(orgId, req.body?.ids)
    const del = trips.filter((t: any) => ttyState(t) !== 'sent')
    const kept = trips.length - del.length
    if (!del.length) throw new BuxError("Tanlangan TTY'lar Didox'da yuborilgan — ularni bekor qilib bo'lmaydi")
    const invIds = [...new Set(del.map((t: any) => t.invoiceId))] as string[]
    const reset = await withOrgLock(orgId, async (tx: any) => {
      const now = await tx.buxTrip.findMany({ where: { orgId, id: { in: del.map((t: any) => t.id) }, OR: [{ didoxStatus: null }, { didoxStatus: { not: 'sent' } }] } })
      await voidDeletedTrips(tx, orgId, now)
      await tx.buxTrip.deleteMany({ where: { orgId, id: { in: now.map((t: any) => t.id) } } })
      const still = await tx.buxTrip.findMany({ where: { orgId, invoiceId: { in: invIds } }, select: { invoiceId: true }, distinct: ['invoiceId'] })
      const keep = new Set(still.map((t: any) => t.invoiceId))
      const back = invIds.filter(id => !keep.has(id))
      if (back.length) await tx.buxInvoice.updateMany({ where: { orgId, id: { in: back } }, data: { written: false, writtenAt: null } })
      return back.length
    })
    res.json({ success: true, message: `${del.length} ta TTY bekor qilindi, ${reset} ta faktura qayta taqsimlash uchun "Kutilmoqda"ga qaytdi` + (kept ? ` (${kept} tasi Didox'da yuborilgan — tegilmadi)` : '') })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function exportTty(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, list } = await filteredTrips(req)
    const names = await batchNames(orgId, list)
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('TTY')
    ws.columns = [
      { header: 'TTY №', key: 'ttn', width: 12 }, { header: 'Sana', key: 'date', width: 12 }, { header: 'Faktura №', key: 'inv', width: 12 },
      { header: 'Mijoz', key: 'buyer', width: 36 }, { header: 'STIR', key: 'tin', width: 12 }, { header: 'Mashina', key: 'plate', width: 14 },
      { header: 'Miqdor, t', key: 'qty', width: 10 }, { header: 'Didox holati', key: 'state', width: 18 }, { header: 'Urinish', key: 'att', width: 8 },
      { header: 'Kun', key: 'days', width: 6 }, { header: 'Fayl', key: 'file', width: 34 }, { header: 'Izoh', key: 'note', width: 30 },
    ]
    ws.getRow(1).font = { bold: true }
    for (const { t, st, days, issues } of list) {
      ws.addRow({
        ttn: t.ttnNumber, date: t.date.split('-').reverse().join('.'), inv: t.invoiceNumber, buyer: t.buyerName, tin: t.buyerTin, plate: t.plateNumber,
        qty: num(t.quantity), state: STATE_LABEL[st as TtyState], att: t.attempts ?? 1, days: st === 'sent' ? '' : days,
        file: names.get(t.retryBatchId || t.batchId)?.fileName || '', note: issues.length ? issues.join('; ') : t.didoxNote ? `${t.didoxNote} (${t.didoxMarkedByName || ''})` : '',
      })
    }
    const fileName = `TTY_nazorati_${uzToday().split('-').reverse().join('.')}.xlsx`
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.send(Buffer.from(await wb.xlsx.writeBuffer()))
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}
