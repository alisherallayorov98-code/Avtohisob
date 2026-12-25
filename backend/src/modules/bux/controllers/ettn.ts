// Buxgalteriya / ETTN — avto-taqsimot, ELEX Excel yaratish, yaratilgan fayllar, reyslar hisoboti, bosh sahifa.

import { Response, NextFunction } from 'express'
import ExcelJS from 'exceljs'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { BuxError, handleBuxError, num, uzToday, DAY_RE } from '../lib/buxCommon'
import { bulkAutoDispatch, isAvailable } from '../lib/splitter'
import { validateAllocations, EttnAllocation, isoDate } from '../lib/ettnRows'
import { buildDidoxRows, validateDidox, didoxWarnings, DidoxSettings, FILE_LAYOUT, colIndex } from '../lib/didoxRows'
import { checkDidoxRows } from '../lib/didoxFileCheck'
import { preflightFor } from './ttyAnalysis'
import { ACTIVE_DOC } from './invoiceTty'
import { ttyBlockReason, ttyStatusWarning } from '../lib/invoiceStatus'
import { duplicateReason, twinInvoices } from '../lib/ttyDuplicate'
import { voidDeletedTrips } from './ttyVoid'
import { writeDidoxWorkbook, storedRows, batchTripWhere } from './didoxCheck'
import { ttyState, tripGroup, waitingDays } from '../lib/ttyControl'
import { planTtnDate, checkTtnDate, DEFAULT_BACKDATE_DAYS } from '../lib/ttnDate'
import { buildReport, PACKAGING_LABEL } from '../lib/ttnReport'
import { Packaging, packagingGroups } from '../lib/cargoType'
import { coverageOf, remainingItems, assignItems, loadWarnings, Coverage, ItemQty } from '../lib/tripItems'
import { withOrgLock } from './orgLock'
import { groupIds } from './companies'
import { guessRegion } from '../lib/addressGuess'
import { searchCompanyByTin, soliqConfigured } from '../lib/soliqApi'
import { loadSettings, ensureUnitCodes } from './settings'
import { serializeInvoice } from './invoices'
import { serializeVehicle } from './vehicles'
import { upsertCustomer, cleanAddresses, presentAddresses } from './customers'
import { resolveStreetHouse } from '../lib/streetHouse'
import { addressStatus, isValidSoato } from '../lib/customerProfile'

const r3 = (n: number) => Math.round(n * 1000) / 1000
const statusErrors = (invoices: any[]) => invoices.map(i => [i, ttyBlockReason(i)]).filter(x => x[1]).map(([i, why]) => `Faktura № ${i.invoiceNumber}: ${why}`)
const pkgOf = (v: unknown): Packaging => (v === 'bag' || v === 'bulk' ? v : 'any')

/**
 * Har faktura uchun TTY sanasi: foydalanuvchi tanlagani (body.dates) yoki avtomatik qoida
 * (lib/ttnDate — bugundan N kun ortgacha faktura sanasi, eskiroq bo'lsa bugun + kechikkan belgisi).
 */
function resolveTtnDates(invoices: any[], rawDates: unknown, today: string, backdateDays: number) {
  const user: Record<string, unknown> = rawDates && typeof rawDates === 'object' ? (rawDates as any) : {}
  const out: Record<string, { date: string; auto: string; lateDays: number; backdated: boolean; future: boolean; error: string | null }> = {}
  for (const inv of invoices) {
    const invDate = isoDate(inv.invoiceDate)
    const auto = planTtnDate(invDate, today, backdateDays)
    const u = String(user[inv.id] ?? '')
    const date = DAY_RE.test(u) ? u : auto.date
    const chk = checkTtnDate(invDate, date, today, backdateDays)
    out[inv.id] = { date, auto: auto.date, lateDays: chk.lateDays, backdated: chk.backdated, future: auto.future, error: chk.error }
  }
  return out
}
const backdateOf = (s: any) => (Number.isFinite(Number(s?.ttnBackdateDays)) ? Number(s.ttnBackdateDays) : DEFAULT_BACKDATE_DAYS)

async function loadInvoices(orgId: string, ids: string[]) {
  if (!ids.length) throw new BuxError('Fakturalarni tanlang')
  const rows = await (prisma as any).buxInvoice.findMany({ where: { orgId, id: { in: ids } } })
  if (rows.length !== new Set(ids).size) throw new BuxError("Ba'zi fakturalar topilmadi — sahifani yangilang", 404)
  const order = new Map(ids.map((id, i) => [id, i]))
  return rows.sort((a: any, b: any) => (order.get(a.id)! - order.get(b.id)!))
}

const MAX_PLAN = 500
const tooMany = (n: number) => { if (n > MAX_PLAN) throw new BuxError(`Bir martada ${MAX_PLAN} tagacha faktura tanlang (hozir ${n} ta)`) }

/** Har faktura: saytdagi TTY'lari, hali yozilmagan miqdor va tovarlar qoldig'i */
async function loadCoverage(orgId: string, invoices: any[]) {
  const trips: any[] = await (prisma as any).buxTrip.findMany({ where: { orgId, invoiceId: { in: invoices.map(i => i.id) } }, orderBy: { createdAt: 'asc' } })
  const out = new Map<string, { cov: Coverage; trips: any[]; items: number[] }>()
  for (const inv of invoices) {
    const own = trips.filter(t => t.invoiceId === inv.id)
    const cov = coverageOf({ quantity: num(inv.quantity), ttyStatus: inv.ttyStatus, ttyQty: num(inv.ttyQty), ttyNumbers: inv.ttyNumbers }, own.map(t => ({ quantity: num(t.quantity), ttnNumber: t.ttnNumber, didoxStatus: t.didoxStatus })))
    const kept: ItemQty[] | null = cov.topUp && !cov.didoxOnly && own.every(t => Array.isArray(t.items)) ? own.flatMap(t => t.items as ItemQty[]) : null
    out.set(inv.id, { cov, trips: own, items: remainingItems((inv.items || []).map((it: any) => num(it.quantity)), cov.target, kept) })
  }
  return out
}
type CoverMap = Awaited<ReturnType<typeof loadCoverage>>
const coveredErrors = (invoices: any[], cover: CoverMap) => invoices.filter(i => cover.get(i.id)!.cov.target <= 0).map(i => {
  const c = cover.get(i.id)!
  const nums = [...c.trips.map(t => t.ttnNumber), ...c.cov.didoxNumbers]
  return `Faktura № ${i.invoiceNumber}: TTY to'liq yozilgan (${nums.slice(0, 6).join(', ')}${nums.length > 6 ? '…' : ''}) — qayta yozilmaydi. Muammoli TTY'ni "TTY nazorati"da qayta yuboring` + (c.cov.didoxNumbers.length ? `. Didox'da bekor qilingan bo'lsa — faktura menyusida "Didox'dagi TTY bekor qilingan"` : '')
})
/** Holatni solishtirish uchun iz: boshqa oynada o'zgargan bo'lsa fayl yaratilmaydi */
const stateKey = (invoices: any[], trips: any[]) => JSON.stringify([
  invoices.map(i => [i.id, i.written, i.didoxDocStatus, num(i.quantity), num(i.ttyQty), i.ttyNumbers]).sort(), trips.map(t => [t.id, t.didoxStatus, t.attempts]).sort(),
])

/** Shu mashinalarning BOSHQA korxonalardagi reyslari (faqat ogohlantirish va navbat uchun — hisobga qo'shilmaydi) */
async function otherCompanyTrips(homeOrgId: string, orgId: string, vehicles: any[], days: string[]) {
  const out: Record<string, Record<string, number>> = {}
  const others = (await groupIds(homeOrgId)).filter(x => x !== orgId)
  if (!others.length || !vehicles.length) return out
  const key = (p: unknown) => String(p || '').replace(/\s+/g, '').toUpperCase()
  const mine = new Map<string, string>(vehicles.map(v => [key(v.plateNumber), v.id]))
  const rows = await (prisma as any).buxTrip.groupBy({ by: ['plateNumber', 'date'], where: { orgId: { in: others }, date: { in: days } }, _count: { _all: true } })
  for (const r of rows) {
    const id = mine.get(key(r.plateNumber))
    if (id) { const d = (out[r.date] ||= {}); d[id] = (d[id] || 0) + r._count._all }
  }
  return out
}

/** Shu kuni mashinalar bajargan reyslar (tanlangan fakturalarniki hisobga olinmaydi — ular qayta yoziladi) */
async function tripsOnDay(orgId: string, day: string, excludeInvoiceIds: string[]) {
  const rows = await (prisma as any).buxTrip.groupBy({
    by: ['vehicleId'], where: { orgId, date: day, vehicleId: { not: null }, invoiceId: { notIn: excludeInvoiceIds } }, _count: { _all: true },
  })
  const out: Record<string, number> = {}
  for (const r of rows) out[r.vehicleId] = r._count._all
  return out
}

/**
 * POST /ettn/plan — tanlangan fakturalar uchun avtomatik taqsimot taklifi.
 * body: { invoiceIds, dates?: { [invoiceId]: 'YYYY-MM-DD' }, packaging?: { [invoiceId]: 'bag'|'bulk'|null } }
 * Kunlik reys limiti har faktura TTY sanasi bo'yicha alohida hisoblanadi.
 */
export async function planEttn(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const ids: string[] = Array.isArray(req.body?.invoiceIds) ? [...new Set<string>(req.body.invoiceIds.map(String))] : []
    tooMany(ids.length)
    const today = uzToday()
    const overrides: Record<string, string | null> = req.body?.packaging && typeof req.body.packaging === 'object' ? req.body.packaging : {}
    const invoices = await loadInvoices(orgId, ids)
    const fleet = await (prisma as any).buxVehicle.findMany({ where: { orgId }, orderBy: { plateNumber: 'asc' } })
    const settings = await loadSettings(orgId)
    const backdateDays = backdateOf(settings)
    const ttnDates = resolveTtnDates(invoices, req.body?.dates, today, backdateDays)
    // Didox'da yoki saytda allaqachon TTY yozilgan qism ayiriladi — faqat qolgani taqsimlanadi
    const cover = await loadCoverage(orgId, invoices)

    const dispatchInput = invoices.map((inv: any) => {
      const has = Object.prototype.hasOwnProperty.call(overrides, inv.id)
      const pkg = has ? (['bag', 'bulk'].includes(String(overrides[inv.id])) ? overrides[inv.id] : null) : inv.packaging
      return {
        id: inv.id, buyerTin: inv.buyerTin, quantity: cover.get(inv.id)!.cov.target, packaging: pkg,
        items: (inv.items || []).map((it: any, i: number) => ({ ...it, quantity: cover.get(inv.id)!.items[i], ...(has ? { packaging: null } : {}) })).filter((it: any) => it.quantity > 0),
      }
    })
    const vehicles = fleet.map((v: any) => ({ ...serializeVehicle(v) }))
    // Har TTY sanasi uchun alohida taqsimot — o'sha kungi mavjud reyslar limitga qo'shiladi
    const days = [...new Set(Object.values(ttnDates).map(d => d.date))].sort()
    const tripsOn: Record<string, Record<string, number>> = {}
    const allocations: ReturnType<typeof bulkAutoDispatch>['allocations'] = []
    const remainingInvoices: ReturnType<typeof bulkAutoDispatch>['remainingInvoices'] = []
    const rewritten = ids.filter(id => !cover.get(id)!.cov.topUp)
    const otherOn = await otherCompanyTrips(homeOrgId, orgId, vehicles, days)
    for (const day of days) {
      tripsOn[day] = await tripsOnDay(orgId, day, rewritten)
      const group = dispatchInput.filter((d: any) => ttnDates[d.id].date === day && d.quantity > 0)
      const r = bulkAutoDispatch(group, vehicles, tripsOn[day], day, otherOn[day])
      allocations.push(...r.allocations)
      remainingInvoices.push(...r.remainingInvoices)
    }

    const tins = [...new Set(invoices.map((i: any) => i.buyerTin))] as string[]
    const customers = await (prisma as any).buxCustomer.findMany({ where: { orgId, tin: { in: tins } } })

    // Tushirish manzili taklifi: 1) mijozga saqlangan manzil 2) Soliq bazasi (sozlangan bo'lsa, natija mijozga saqlanadi)
    // 3) fakturadagi xaridor manzili — viloyat/tuman matndan aniqlanadi, topilmasa korxona viloyati
    const savedByTin = new Map<string, any[]>(customers.map((c: any) => [c.tin, c.addresses || []]))
    const soliqByTin = new Map<string, { addressText: string; oblastCode: string; rayonCode: string; verified: boolean }>()
    const missing = tins.filter(t => !addressStatus(savedByTin.get(t) || []).ok)
    if (missing.length && soliqConfigured(settings)) {
      await Promise.all(missing.slice(0, 20).map(async tin => {
        const info = await searchCompanyByTin(tin, settings).catch(() => null)
        if (!info?.address) return
        const verified = info.exact !== false && isValidSoato(info.oblastCode, info.rayonCode)
        const addr = { addressText: info.address.slice(0, 300), oblastCode: info.oblastCode, rayonCode: info.rayonCode, verified, src: 'soliq' as const }
        soliqByTin.set(tin, addr)
        await upsertCustomer(orgId, tin, info.name, addr, 'soliq', { director: info.director || '', vatCode: info.vatCode || '' }).catch(() => null)
      }))
    }
    const suggested: Record<string, { address: { addressText: string; oblastCode: string; rayonCode: string; street?: string; house?: string }; source: 'saved' | 'soliq' | 'invoice' | 'none'; exact: boolean }> = {}
    for (const inv of invoices) {
      const savedList = savedByTin.get(inv.buyerTin) || []
      const sq = soliqByTin.get(inv.buyerTin)
      if (savedList[0] && (addressStatus(savedList).ok || !sq)) { suggested[inv.id] = { address: savedList[0], source: 'saved', exact: addressStatus(savedList).ok }; continue }
      if (sq) { suggested[inv.id] = { address: sq, source: 'soliq', exact: sq.verified }; continue }
      // ELEX'dan kelgan faktura — viloyat/tuman rasmiy ma'lumotdan
      if (inv.buyerOblastCode && inv.buyerRayonCode) {
        suggested[inv.id] = { address: { addressText: inv.buyerAddress || '', oblastCode: inv.buyerOblastCode, rayonCode: inv.buyerRayonCode }, source: 'invoice', exact: true }
        continue
      }
      const g = guessRegion(inv.buyerAddress, inv.buyerOblastCode || settings.loadingOblast || '1726')
      suggested[inv.id] = inv.buyerAddress
        ? { address: { addressText: inv.buyerAddress, oblastCode: g.oblastCode, rayonCode: g.rayonCode }, source: 'invoice', exact: g.matched === 'district' }
        : { address: { addressText: '', oblastCode: g.oblastCode, rayonCode: '' }, source: 'none', exact: false }
    }
    // Elektron TTY: ko'cha va uy alohida maydon — taklifda ajratib beriladi; uy topilmasa "aniq" emas
    for (const s of Object.values(suggested)) {
      const sh = resolveStreetHouse(s.address)
      s.address = { ...s.address, ...sh }
      if (!sh.street || !sh.house) s.exact = false
    }
    res.json({
      success: true,
      data: {
        today,
        backdateDays,
        statusErrors: [...statusErrors(invoices), ...coveredErrors(invoices, cover)],
        ttnDates,
        tripsOn,
        invoices: invoices.map((inv: any, i: number) => ({
          ...serializeInvoice(inv), effectivePackaging: dispatchInput[i].packaging ?? null,
          // Oynada "fakturadagi miqdor" — yozilishi kerak bo'lgan qoldiq; to'liq miqdor alohida
          quantity: dispatchInput[i].quantity, fullQuantity: num(inv.quantity), topUp: cover.get(inv.id)!.cov.topUp,
          groups: dispatchInput[i].quantity > 0 ? packagingGroups(dispatchInput[i]) : [],
        })),
        allocations,
        remaining: remainingInvoices,
        vehicles: vehicles.map((v: any) => ({ ...v, available: isAvailable(v, today), tripsToday: tripsOn[today]?.[v.id] || 0 })),
        addresses: Object.fromEntries(customers.map((c: any) => [c.tin, presentAddresses(c.addresses)])),
        suggested,
        soliqEnabled: soliqConfigured(settings),
        loading: { oblastCode: settings.loadingOblast, rayonCode: settings.loadingRayon, addressText: settings.loadingAddress, ...resolveStreetHouse({ addressText: settings.loadingAddress }) },
      },
    })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

interface GenAlloc { invoiceId: string; vehicleId: string; quantity: number; packaging?: string; address?: { oblastCode?: string; rayonCode?: string; addressText?: string } }

/**
 * POST /ettn/generate — ELEX/Didox import Excel. Xatolar (majburiy maydon, ortiqcha taqsimot) — 422, tasdiq bilan ham o'tmaydi.
 * Ogohlantirishlar BITTA javobda: 409 CONFIRM, sections: [{ code, title, details, danger }]; tasdiq — body.confirmed: [code].
 * danger (DUPLICATE) — Didox'da ikki marta bo'lishi mumkin, foydalanuvchi alohida belgi qo'yadi.
 * Muvaffaqiyatda: fayl saqlanadi, reyslar jurnali yangilanadi, fakturalar "yozildi" bo'ladi.
 */
export async function generateEttn(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId, name: userName, id: userId } = req.buxUser!
    const raw: GenAlloc[] = Array.isArray(req.body?.allocations) ? req.body.allocations : []
    if (raw.length > 2000) throw new BuxError(`Bitta faylga 2000 tagacha reys (hozir ${raw.length} ta) — fakturalarni bo'lib yozing`)
    if (!raw.length) throw new BuxError("Taqsimot bo'sh — kamida bitta reys kerak")
    const today = uzToday()
    const ids = [...new Set(raw.map(a => String(a.invoiceId)))]
    tooMany(ids.length)
    const invoices = await loadInvoices(orgId, ids)
    // Birinchi qoida: Didox holati tasdiqlanmagan / rad / bekor fakturaga TTY yozilmaydi (tasdiq bilan ham o'tmaydi)
    const blocked = statusErrors(invoices)
    if (blocked.length) { res.status(422).json({ success: false, error: "Bu fakturalarga TTY yozib bo'lmaydi", errors: blocked }); return }
    const cover = await loadCoverage(orgId, invoices)
    const covered = coveredErrors(invoices, cover)
    if (covered.length) { res.status(409).json({ success: false, error: covered[0], errors: covered }); return }
    const isTopUp = (id: string) => cover.get(id)!.cov.topUp
    const allTrips = [...cover.values()].flatMap(c => c.trips)
    const invMap = new Map(invoices.map((i: any) => [i.id, i]))
    const settings = await loadSettings(orgId)
    const backdateDays = backdateOf(settings)
    const ttnDates = resolveTtnDates(invoices, req.body?.dates, today, backdateDays)
    const vIds = [...new Set(raw.map(a => String(a.vehicleId)))]
    const vehicles = await (prisma as any).buxVehicle.findMany({ where: { orgId, id: { in: vIds } } })
    const vMap = new Map(vehicles.map((v: any) => [v.id, v]))
    if (vehicles.length !== vIds.length) throw new BuxError("Ba'zi mashinalar topilmadi — taqsimotni qayta tuzing", 404)

    const list: EttnAllocation[] = raw.map(a => {
      const inv: any = invMap.get(String(a.invoiceId)), v: any = vMap.get(String(a.vehicleId))
      return {
        invoice: {
          id: inv.id, invoiceNumber: inv.invoiceNumber, invoiceDate: inv.invoiceDate, contractNumber: inv.contractNumber, contractDate: inv.contractDate,
          buyerTin: inv.buyerTin, quantity: num(inv.quantity), packaging: inv.packaging, items: inv.items || [],
          usedTtyNumbers: [...(Array.isArray(inv.ttyNumbers) ? inv.ttyNumbers : []), ...(Array.isArray(inv.ttyVoidNumbers) ? inv.ttyVoidNumbers : []),
            ...cover.get(inv.id)!.trips.filter(t => isTopUp(inv.id) || t.didoxStatus === 'rejected').map(t => t.ttnNumber)],
        },
        vehicle: {
          plateNumber: v.plateNumber, trailerPlate: v.trailerPlate, driverPinfl: v.driverPinfl, ownerType: v.ownerType,
          vehicleModel: v.vehicleModel, trailerModel: v.trailerModel, carrierTin: v.carrierTin, customerTin: v.customerTin,
        },
        quantity: r3(num(a.quantity)),
        packaging: pkgOf(a.packaging),
        address: { oblastCode: a.address?.oblastCode || '1726', rayonCode: a.address?.rayonCode || '1', addressText: String(a.address?.addressText || '').slice(0, 300), ...resolveStreetHouse(a.address) },
        ttnDate: ttnDates[inv.id].date,
      }
    })

    // Har reysga aniq tovar: yig'indi reysga ham, fakturaning har bir tovariga ham teng chiqadi
    for (const inv of invoices) {
      if (!(inv.items || []).length) continue
      const mine = list.filter(a => a.invoice.id === inv.id)
      const assigned = assignItems(inv, cover.get(inv.id)!.items, mine.map(a => ({ quantity: a.quantity, packaging: a.packaging })))
      if (assigned) mine.forEach((a, i) => { a.itemQty = assigned[i] })
    }

    const didoxSettings: DidoxSettings = {
      companyTin: settings.companyTin, loadingOblast: settings.loadingOblast, loadingRayon: settings.loadingRayon,
      loadingAddress: settings.loadingAddress, loadingResponsiblePinfl: settings.loadingResponsiblePinfl,
      deliveryCostPerKm: num(settings.deliveryCostPerKm),
      // Kodi yo'q yangi IKPU — Soliq tasnifidan avtomatik (saqlanadi)
      unitCodes: await ensureUnitCodes(orgId, list.flatMap(a => a.invoice.items || [])),
    }
    const errors = [...validateAllocations(list), ...validateDidox(list, didoxSettings)]
    for (const a of list) {
      const n = `Faktura № ${a.invoice.invoiceNumber}`
      if (!a.address.street && !a.address.addressText) errors.push(`${n}: tushirish manzili kiritilmagan`)
      else if (!a.address.street) errors.push(`${n}: tushirish manzilida ko'cha kiritilmagan`)
      else if (!a.address.house) errors.push(`${n}: tushirish manzilida uy raqami kiritilmagan`)
    }
    { const ld = resolveStreetHouse({ addressText: settings.loadingAddress })
      if (!ld.street || !ld.house) errors.push("Yuklash manzilida ko'cha va uy raqami kerak — Sozlamalar bo'limida kiriting") }
    for (const inv of invoices) if (ttnDates[inv.id].error) errors.push(`Faktura № ${inv.invoiceNumber}: ${ttnDates[inv.id].error}`)
    const sums = new Map<string, number>()
    for (const a of list) sums.set(a.invoice.id, r3((sums.get(a.invoice.id) || 0) + a.quantity))
    const partial: string[] = []
    for (const inv of invoices) {
      const s = sums.get(inv.id) || 0, q = cover.get(inv.id)!.cov.target
      if (s > q + 0.001) errors.push(`Faktura № ${inv.invoiceNumber}: taqsimlangan ${s} t yozilishi kerak bo'lgan ${q} t dan ko'p${q < num(inv.quantity) ? ` (faktura ${num(inv.quantity)} t, qolganiga TTY bor)` : ''}`)
      else if (s < q - 0.001) partial.push(`№ ${inv.invoiceNumber}: ${s} / ${q} t`)
    }
    if (errors.length) { res.status(422).json({ success: false, error: 'Excel yaratib bo\'lmaydi — kamchiliklarni tuzating', errors: [...new Set(errors)] }); return }
    const confirmed = new Set<string>(Array.isArray(req.body?.confirmed) ? req.body.confirmed.map(String) : [])
    const sections: { code: string; title: string; details: string[]; danger?: boolean }[] = []
    const ask = (code: string, title: string, details: string[], danger = false) => { if (details.length && !confirmed.has(code)) sections.push({ code, title, details: details.slice(0, 60), ...(danger ? { danger } : {}) }) }

    // Didox'da ikki marta bo'lishi mumkin: eski TTY'lari Didox'da bo'lishi mumkin bo'lgan yoki ikki nusxada saqlangan faktura
    const dup: string[] = [], rewrite: string[] = []
    for (const i of invoices.filter((x: any) => x.written && !isTopUp(x.id))) {
      const trips = cover.get(i.id)!.trips
      const risky = trips.map(t => [t.ttnNumber, duplicateReason(t, i.ttyNumbers)]).filter(x => x[1])
      if (risky.length) dup.push(`№ ${i.invoiceNumber}: ${risky.length} ta eski TTY (${risky.slice(0, 4).map(x => x[0]).join(', ')}${risky.length > 4 ? '…' : ''}) — ${risky[0][1]}`)
      else if (!trips.length && !cover.get(i.id)!.cov.didoxOnly) dup.push(`№ ${i.invoiceNumber}: "TTN yozilgan" deb belgilangan, lekin saytda TTY'si yo'q — boshqa joyda yozilgan bo'lishi mumkin`)
      else if (trips.length) rewrite.push(`№ ${i.invoiceNumber}: Didox'dan o'tmagan ${trips.length} ta TTY o'rniga yangisi yoziladi`)
    }
    const same = await (prisma as any).buxInvoice.findMany({ where: { orgId, buyerTin: { in: [...new Set(invoices.map((i: any) => i.buyerTin))] as string[] }, invoiceDate: { in: [...new Set(invoices.map((i: any) => i.invoiceDate))] as string[] } }, select: { id: true, invoiceNumber: true, invoiceDate: true, buyerTin: true, written: true, ttyStatus: true } })
    for (const i of twinInvoices(invoices as any[], same)) dup.push(`№ ${i.invoiceNumber}: shu raqam, sana va xaridor bilan saytda yana bir nusxasi bor — ortiqchasini o'chiring`)
    ask('DUPLICATE', "Didox'da ikki marta bo'lishi mumkin", dup, true)
    ask('REWRITE', 'Eski TTY almashtiriladi', rewrite)
    ask('STATUS', 'Fakturaning Didox holati tasdiqlanmagan', invoices.map((i: any) => [i.invoiceNumber, ttyStatusWarning(i)]).filter((x: any) => x[1]).map(([n, w]: any) => `№ ${n}: ${w}`))
    ask('PARTIAL', "To'liq taqsimlanmagan", partial)
    // Qisman TTY Didox'ning o'zida yozilgan: miqdor avtomatik ayirilgan; ko'p tovarli bo'lsa qaysi tovar qolganini odam tasdiqlaydi
    ask('DIDOX_HAS_TTY', "Didox'da qisman TTY bor — qolgan miqdor tovarlarga nisbat bo'yicha bo'lindi", invoices.filter((i: any) => cover.get(i.id)!.cov.didoxOnly > 0 && (i.items || []).length > 1)
      .map((i: any) => { const c = cover.get(i.id)!.cov; return `№ ${i.invoiceNumber}: Didox'da ${c.didoxOnly} / ${num(i.quantity)} (${c.didoxNumbers.join(', ')}), yoziladi ${c.target}` }))
    ask('BACKDATE', `Sana ${backdateDays} kundan ko'p orqada — faqat mijoz rozi bo'lsa`, invoices.filter((i: any) => ttnDates[i.id].backdated)
      .map((i: any) => `№ ${i.invoiceNumber}: TTY ${ttnDates[i.id].date.split('-').reverse().join('.')}`))
    // Farq tahlili: avval Didox'dan o'tmagan mashina/tashuvchi/mijoz, o'rganilgan Didox xatolari, ko'p tovarli TTY
    if (!confirmed.has('RISK')) {
      const days = [...new Set(invoices.map((i: any) => ttnDates[i.id].date))] as string[]
      const onDay: Record<string, Record<string, number>> = {}
      for (const d of days) onDay[d] = await tripsOnDay(orgId, d, ids.filter(id => !isTopUp(id)))
      const loads = loadWarnings(list.map((a, i) => { const v: any = vMap.get(String(raw[i].vehicleId)); return { vehicleId: v.id, plate: v.plateNumber, date: a.ttnDate!, quantity: a.quantity, maxCapacity: num(v.maxCapacity), maxDailyTrips: v.maxDailyTrips || 2 } }), onDay, await otherCompanyTrips(homeOrgId, orgId, vehicles, days))
      ask('RISK', 'Mashina va Didox tekshiruvi', [...loads, ...await preflightFor(orgId, list.map((a, i) => ({ a, vehicleId: String(raw[i].vehicleId) })), didoxSettings).catch(() => [] as string[]), ...didoxWarnings(list)])
    }
    if (sections.length) {
      res.status(409).json({ success: false, code: 'CONFIRM', error: 'Fayl yaratishdan oldin tekshiring', sections }); return
    }
    const built = buildDidoxRows(list, didoxSettings)
    // Tayyor fayl qatorlarining o'zi tekshiriladi — bitta xato bo'lsa ham fayl berilmaydi
    const fileErrors = checkDidoxRows(built.rows)
    if (fileErrors.length) { res.status(422).json({ success: false, error: "Didox bu faylni qabul qilmaydi — tuzating", errors: fileErrors.slice(0, 100) }); return }

    const buffer = await writeDidoxWorkbook(built.rows)

    const totalTons = r3(list.reduce((s, a) => s + a.quantity, 0))
    const stamp = today.split('-').reverse().join('.')
    const fileName = `TTN_Didox_${stamp}_${list.length}reys.xlsx`

    const batch = await withOrgLock(orgId, async (tx: any) => {
      // Tugma ikki marta bosilsa yoki boshqa oynada yozilsa — ikkinchi fayl (bir xil TTY raqamlari bilan) chiqmaydi
      const [nowInv, nowTrips] = [await tx.buxInvoice.findMany({ where: { orgId, id: { in: ids } } }), await tx.buxTrip.findMany({ where: { orgId, invoiceId: { in: ids } } })]
      if (stateKey(nowInv, nowTrips) !== stateKey(invoices, allTrips)) throw new BuxError("Bu fakturalar hozirgina o'zgardi (fayl allaqachon yaratilgan bo'lishi mumkin) — \"Yaratilgan fayllar\"ni tekshiring", 409)
      const b = await tx.buxEttnBatch.create({
        data: { orgId, fileName, file: buffer, invoiceCount: invoices.length, tripCount: list.length, totalTons, createdById: userId, createdByName: userName },
      })
      await voidDeletedTrips(tx, orgId, nowTrips.filter((t: any) => !isTopUp(t.invoiceId)))
      await tx.buxTrip.deleteMany({ where: { orgId, invoiceId: { in: ids.filter(id => !isTopUp(id)) } } })
      await tx.buxTrip.createMany({
        data: list.map((a, i) => {
          const inv: any = invMap.get(a.invoice.id), v: any = vMap.get(String(raw[i].vehicleId))
          return {
            orgId, batchId: b.id, date: ttnDates[inv.id].date, lateDays: ttnDates[inv.id].lateDays, invoiceId: inv.id, invoiceNumber: inv.invoiceNumber, ttnNumber: built.ttnNumbers[i],
            buyerTin: inv.buyerTin, buyerName: inv.buyerName, packaging: a.packaging, vehicleId: v.id, plateNumber: v.plateNumber,
            quantity: a.quantity, createdByName: userName, fileLayout: FILE_LAYOUT, ...(a.itemQty ? { items: a.itemQty } : {}),
            // Tushirish manzili — qayta yuborish faylini hozirgi ma'lumot bilan qurish uchun
            addrOblast: a.address.oblastCode, addrRayon: a.address.rayonCode, addrStreet: a.address.street || null,
            addrHouse: a.address.house || null, addrText: a.address.addressText || null,
          }
        }),
      })
      await tx.buxInvoice.updateMany({ where: { orgId, id: { in: ids } }, data: { written: true, writtenAt: new Date() } })
      return b
    })

    // Tushirish manzillari mijozga eslab qolinadi (keyingi safar avtomatik taklif)
    const seen = new Set<string>()
    for (const a of list) {
      const inv: any = invMap.get(a.invoice.id)
      const addr = cleanAddresses([a.address])[0]
      if (!addr) continue
      const k = `${inv.buyerTin}|${addr.addressText}|${addr.oblastCode}|${addr.rayonCode}`
      if (seen.has(k)) continue
      seen.add(k)
      // ETTN'da ishlatilgan manzil — foydalanuvchi tasdig'i
      await upsertCustomer(orgId, inv.buyerTin, inv.buyerName, { ...addr, verified: true, src: 'ettn' }, 'invoice').catch(() => null)
    }

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`)
    res.setHeader('X-Batch-Id', batch.id)
    res.setHeader('X-File-Name', encodeURIComponent(fileName))
    res.setHeader('Access-Control-Expose-Headers', 'X-Batch-Id, X-File-Name, Content-Disposition')
    res.send(buffer)
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function listBatches(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rows = await (prisma as any).buxEttnBatch.findMany({
      where: { orgId: req.buxUser!.orgId }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, kind: true, fileName: true, invoiceCount: true, tripCount: true, totalTons: true, createdByName: true, createdAt: true },
    })
    // Didox bilan solishtirish holati: nechta TTY Didox'da tasdiqlangan
    const ids = rows.map((r: any) => r.id)
    const tripRows = ids.length ? await (prisma as any).buxTrip.findMany({
      where: { orgId: req.buxUser!.orgId, OR: [{ batchId: { in: ids } }, { retryBatchId: { in: ids } }] },
      select: { batchId: true, retryBatchId: true, didoxStatus: true, didoxLookedAt: true, didoxMismatch: true },
    }) : []
    const didox = new Map<string, { sent: number; checked: boolean; problem: number }>()
    const add = (id: string, t: any) => {
      const d = didox.get(id) || { sent: 0, checked: false, problem: 0 }
      if (t.didoxStatus || t.didoxLookedAt) d.checked = true
      const st = ttyState(t)
      if (st === 'sent') d.sent++
      if (tripGroup(t) === 'problem') d.problem++
      didox.set(id, d)
    }
    for (const t of tripRows) { add(t.batchId, t); if (t.retryBatchId) add(t.retryBatchId, t) }
    res.json({ success: true, data: rows.map((r: any) => ({ ...r, totalTons: num(r.totalTons), didoxSent: didox.get(r.id)?.sent ?? 0, didoxProblem: didox.get(r.id)?.problem ?? 0, didoxChecked: didox.get(r.id)?.checked ?? false })) })
  } catch (err) { next(err) }
}

export async function getBatch(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = await (prisma as any).buxEttnBatch.findFirst({
      where: { id: req.params.id, orgId },
      select: { id: true, kind: true, fileName: true, invoiceCount: true, tripCount: true, totalTons: true, createdByName: true, createdAt: true },
    })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    const trips = await (prisma as any).buxTrip.findMany({ where: batchTripWhere(orgId, b), orderBy: [{ invoiceNumber: 'asc' }, { ttnNumber: 'asc' }] })
    res.json({ success: true, data: { ...b, totalTons: num(b.totalTons), trips: trips.map((t: any) => ({ ...t, quantity: num(t.quantity), state: ttyState(t) })) } })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

export async function downloadBatch(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { id: req.params.id, orgId: req.buxUser!.orgId } })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    // Eski tuzilishdagi ko'p tovarli fayl (Didox uni alohida TTY'larga bo'ladi) — arxiv uchun beriladi, nomi ogohlantiradi
    const broken = (await storedRows(Buffer.from(b.file))).some(r => Number(r[colIndex('AX')]) > 1 && String(r[colIndex('A')] ?? '') !== '')
    const name = `${broken ? 'XATO_Didoxga_yuklamang_' : ''}${b.fileName}`
    res.setHeader('X-File-Name', encodeURIComponent(name))
    res.setHeader('Access-Control-Expose-Headers', 'X-File-Name, Content-Disposition')
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
    res.send(Buffer.from(b.file))
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

/**
 * Faylni bekor qilish — faqat shu fayl reyslari o'chiriladi; boshqa reysi qolmagan fakturalar
 * yana "TTN yozilmagan" holatiga qaytadi. Sabab majburiy emas, lekin tasdiq frontendda.
 */
export async function cancelBatch(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const b = await (prisma as any).buxEttnBatch.findFirst({ where: { id: req.params.id, orgId }, select: { id: true, kind: true } })
    if (!b) throw new BuxError('Fayl topilmadi', 404)
    if (b.kind === 'retry') {
      // Qayta yuborish fayli — TTY'lar o'chmaydi, faqat shu faylga bog'lanish olib tashlanadi
      await prisma.$transaction([
        (prisma as any).buxTrip.updateMany({ where: { orgId, retryBatchId: b.id }, data: { retryBatchId: null } }),
        (prisma as any).buxEttnBatch.delete({ where: { id: b.id } }),
      ])
      res.json({ success: true, message: "Qayta yuborish fayli o'chirildi (TTY'lar TTY nazoratida qoldi)" })
      return
    }
    await withOrgLock(orgId, async (tx: any) => {
    const sentCount = await tx.buxTrip.count({ where: { orgId, batchId: b.id, didoxStatus: 'sent' } })
    if (sentCount) throw new BuxError(`Bu fayldagi ${sentCount} ta TTY Didox'da yuborilgan — faylni butunlay bekor qilib bo'lmaydi. Kerakli TTY'larni "TTY nazorati"da alohida bekor qiling`, 409)
      const trips = await tx.buxTrip.findMany({ where: { orgId, batchId: b.id } })
      const invIds = [...new Set(trips.map((t: any) => t.invoiceId))] as string[]
      await voidDeletedTrips(tx, orgId, trips)
      await tx.buxTrip.deleteMany({ where: { orgId, batchId: b.id } })
      const still = await tx.buxTrip.findMany({ where: { orgId, invoiceId: { in: invIds } }, select: { invoiceId: true }, distinct: ['invoiceId'] })
      const keep = new Set(still.map((t: any) => t.invoiceId))
      const reset = invIds.filter(id => !keep.has(id))
      if (reset.length) await tx.buxInvoice.updateMany({ where: { orgId, id: { in: reset } }, data: { written: false, writtenAt: null } })
      await tx.buxEttnBatch.delete({ where: { id: b.id } })
    })
    res.json({ success: true, message: 'Fayl bekor qilindi, fakturalar qayta yozish uchun qaytarildi' })
  } catch (err) { if (!handleBuxError(err, res)) next(err) }
}

function periodOf(req: BuxRequest) {
  const today = uzToday()
  const to = DAY_RE.test(String(req.query.to || '')) ? String(req.query.to) : today
  const from = DAY_RE.test(String(req.query.from || '')) ? String(req.query.from) : to.slice(0, 8) + '01'
  return { from, to }
}

async function reportData(orgId: string, from: string, to: string) {
  const trips = await (prisma as any).buxTrip.findMany({ where: { orgId, date: { gte: from, lte: to } }, orderBy: { date: 'asc' } })
  return { trips, report: buildReport(trips.map((t: any) => ({ ...t, quantity: num(t.quantity) })), from, to) }
}

export async function getReport(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { from, to } = periodOf(req)
    const { report } = await reportData(req.buxUser!.orgId, from, to)
    res.json({ success: true, data: { from, to, ...report, labels: PACKAGING_LABEL } })
  } catch (err) { next(err) }
}

export async function exportReportXlsx(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { from, to } = periodOf(req)
    const { trips, report } = await reportData(req.buxUser!.orgId, from, to)
    const fmtD = (d: string) => d.split('-').reverse().join('.')
    const wb = new ExcelJS.Workbook()
    const head = (ws: ExcelJS.Worksheet, cols: { header: string; key: string; width: number }[]) => {
      ws.columns = cols
      ws.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } }
      ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } }
      ws.views = [{ state: 'frozen', ySplit: 1 }]
    }
    const s1 = wb.addWorksheet('Xulosa')
    head(s1, [{ header: "Ko'rsatkich", key: 'k', width: 34 }, { header: 'Reys', key: 't', width: 10 }, { header: 'Tonna', key: 'q', width: 14 }])
    s1.addRow({ k: `Davr: ${fmtD(from)} — ${fmtD(to)}` })
    s1.addRow({ k: 'Jami', t: report.totalTrips, q: report.totalTons }).font = { bold: true }
    if (report.lateTrips) s1.addRow({ k: 'Shundan kechikkan fakturalar reysi', t: report.lateTrips })
    for (const [k, v] of Object.entries(report.byType)) s1.addRow({ k: PACKAGING_LABEL[k] || k, t: v.trips, q: v.tons })
    const s2 = wb.addWorksheet("Mashinalar bo'yicha")
    head(s2, [{ header: 'Davlat raqami', key: 'p', width: 18 }, { header: 'Reys', key: 't', width: 10 }, { header: 'Tonna', key: 'q', width: 14 }])
    report.byVehicle.forEach(v => s2.addRow({ p: v.plateNumber, t: v.trips, q: v.tons }))
    const s3 = wb.addWorksheet("Mijozlar bo'yicha")
    head(s3, [{ header: 'STIR', key: 'tin', width: 14 }, { header: 'Mijoz', key: 'n', width: 40 }, { header: 'Reys', key: 't', width: 10 }, { header: 'Tonna', key: 'q', width: 14 }])
    report.byBuyer.forEach(b => s3.addRow({ tin: b.buyerTin, n: b.buyerName, t: b.trips, q: b.tons }))
    const s4 = wb.addWorksheet('Reyslar')
    head(s4, [
      { header: 'Sana', key: 'd', width: 12 }, { header: 'TTN №', key: 'ttn', width: 16 }, { header: 'Faktura', key: 'inv', width: 14 },
      { header: 'Mijoz', key: 'b', width: 36 }, { header: 'Yuk turi', key: 'pk', width: 20 }, { header: 'Mashina', key: 'p', width: 14 }, { header: 'Tonna', key: 'q', width: 10 },
      { header: 'Kechikkan (kun)', key: 'late', width: 16 },
    ])
    trips.forEach((t: any) => s4.addRow({ d: fmtD(t.date), ttn: t.ttnNumber, inv: t.invoiceNumber, b: t.buyerName, pk: PACKAGING_LABEL[t.packaging] || t.packaging, p: t.plateNumber, q: num(t.quantity), late: t.lateDays > 0 ? t.lateDays : '' }))
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    res.setHeader('Content-Disposition', `attachment; filename="Reyslar_${fmtD(from)}_${fmtD(to)}.xlsx"`)
    res.send(Buffer.from(await wb.xlsx.writeBuffer()))
  } catch (err) { next(err) }
}

/** Bosh sahifa: kutilayotgan fakturalar, bugungi va oylik reyslar, 14 kunlik dinamika, so'nggi fayllar */
export async function getDashboard(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.buxUser!
    const today = uzToday()
    const d14 = uzToday(new Date(Date.now() - 13 * 86400_000))
    const monthStart = today.slice(0, 8) + '01'
    const [pending, vehicles, trips14, monthTrips, batches, customers] = await Promise.all([
      (prisma as any).buxInvoice.aggregate({ where: { orgId, written: false, AND: [ACTIVE_DOC] }, _count: { _all: true }, _sum: { quantity: true } }),
      (prisma as any).buxVehicle.findMany({ where: { orgId }, select: { id: true, isActive: true, pausedUntil: true, didoxBlocked: true } }),
      (prisma as any).buxTrip.findMany({ where: { orgId, date: { gte: d14 < monthStart ? d14 : monthStart } }, select: { date: true, quantity: true, packaging: true, vehicleId: true } }),
      (prisma as any).buxTrip.aggregate({ where: { orgId, date: { gte: monthStart, lte: today } }, _count: { _all: true }, _sum: { quantity: true } }),
      (prisma as any).buxEttnBatch.findMany({ where: { orgId }, orderBy: { createdAt: 'desc' }, take: 5, select: { id: true, fileName: true, tripCount: true, totalTons: true, createdByName: true, createdAt: true } }),
      (prisma as any).buxCustomer.count({ where: { orgId } }),
    ])
    // TTY nazorati: Didox'dan o'tmagan / uzoq tasdiqlanmagan TTY'lar
    const openTrips = await (prisma as any).buxTrip.findMany({
      where: { orgId, OR: [{ didoxStatus: null }, { didoxStatus: { not: 'sent' } }, { didoxMismatch: { not: null } }] },
      select: { didoxMismatch: true, didoxStatus: true, didoxLookedAt: true, createdAt: true, retriedAt: true },
    })
    const tty = { problem: 0, waiting: 0, waitingOld: 0 }
    for (const t of openTrips) {
      const g = tripGroup(t)
      if (g === 'problem') tty.problem++
      else if (g === 'waiting') { tty.waiting++; if (waitingDays(t, today) >= 3) tty.waitingOld++ }
    }
    // Faktura ↔ Didox TTY: TTY yozilmagan (saytda ham) va qisman yozilgan fakturalar
    const noTty = await (prisma as any).buxInvoice.findMany({ where: { orgId, OR: [{ ttyStatus: 'none', written: false }, { ttyStatus: 'partial' }], AND: [ACTIVE_DOC] }, select: { ttyStatus: true, invoiceDate: true } })
    const invoiceTty = { none: 0, noneOld: 0, partial: 0 }
    for (const i of noTty) {
      if (i.ttyStatus === 'partial') invoiceTty.partial++
      else { invoiceTty.none++; if (Math.round((Date.parse(today) - Date.parse(i.invoiceDate)) / 86400_000) >= 3) invoiceTty.noneOld++ }
    }
    const days: { date: string; trips: number; tons: number }[] = []
    for (let i = 13; i >= 0; i--) days.push({ date: uzToday(new Date(Date.now() - i * 86400_000)), trips: 0, tons: 0 })
    const dayMap = new Map(days.map(d => [d.date, d]))
    let todayTrips = 0, todayTons = 0
    const busy = new Set<string>()
    for (const t of trips14) {
      const d = dayMap.get(t.date)
      if (d) { d.trips++; d.tons = r3(d.tons + num(t.quantity)) }
      if (t.date === today) { todayTrips++; todayTons = r3(todayTons + num(t.quantity)); if (t.vehicleId) busy.add(t.vehicleId) }
    }
    const available = vehicles.filter((v: any) => isAvailable(v as any, today)).length
    res.json({
      success: true,
      data: {
        today,
        pending: { count: pending._count._all, tons: num(pending._sum.quantity) },
        todayStats: { trips: todayTrips, tons: todayTons, vehiclesBusy: busy.size },
        month: { trips: monthTrips._count._all, tons: num(monthTrips._sum.quantity) },
        fleet: { total: vehicles.length, available, repair: vehicles.filter((v: any) => v.isActive && v.pausedUntil && v.pausedUntil >= today).length, didoxBlocked: vehicles.filter((v: any) => v.didoxBlocked).length },
        customers,
        tty,
        invoiceTty,
        days,
        recentBatches: batches.map((b: any) => ({ ...b, totalTons: num(b.totalTons) })),
      },
    })
  } catch (err) { next(err) }
}
