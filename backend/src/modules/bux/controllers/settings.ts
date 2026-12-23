// Buxgalteriya — tashkilot sozlamalari (yuklash manzili, Soliq API) va desktop AvtoETTN'dan import.

import { Response, NextFunction } from 'express'
import { resolveStreetHouse } from '../lib/streetHouse'
import { DEFAULT_UNIT_CODES } from '../lib/didoxRows'
import { fetchTasnifUnitCode } from '../lib/tasnifUnit'
import { prisma } from '../../../lib/prisma'
import { BuxRequest } from '../middleware/buxAuth'
import { testSoliq, soliqConfigured, resolveSoliq } from '../lib/soliqApi'
import { isForeignSeller } from '../lib/companies'
import { tinOwner } from './companies'
import { classifyInvoices } from '../lib/invoiceDedupe'
import { digitsOnly, num, uzToday, DAY_RE } from '../lib/buxCommon'

const clip = (v: unknown, n = 300) => (v === undefined || v === null ? null : String(v).trim().slice(0, n) || null)

/** IKPU (17 raqam) -> o'lchov birligi kodi (raqam) */
export function cleanUnitCodes(v: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  if (!v || typeof v !== 'object') return out
  for (const [k, c] of Object.entries(v as Record<string, unknown>).slice(0, 300)) {
    const ikpu = digitsOnly(k), code = digitsOnly(c)
    if (ikpu.length === 17 && code && code.length <= 12) out[ikpu] = code
  }
  return out
}

/**
 * Didox TTN o'lchov kodlari: tovarlar ichida kodi yo'q IKPU'lar Soliq tasnifidan olinadi va bux_settings.unitCodes'ga
 * saqlanadi (qo'lda kiritilgan / ELEX'dan o'rganilgan kod ustun, bosilmaydi). Qaytadi — tashkilotning to'liq jadvali.
 */
export async function ensureUnitCodes(orgId: string, items: { productMxik?: unknown; unitName?: unknown; unitCode?: unknown }[]): Promise<Record<string, string>> {
  const cur = await (prisma as any).buxSettings.findUnique({ where: { orgId }, select: { unitCodes: true } }).catch(() => null)
  const codes: Record<string, string> = { ...((cur?.unitCodes as Record<string, string>) || {}) }
  const want = new Map<string, string>()
  for (const it of items) {
    const ikpu = digitsOnly(it?.productMxik)
    if (ikpu.length !== 17 || codes[ikpu] || DEFAULT_UNIT_CODES[ikpu] || digitsOnly(it?.unitCode) || want.has(ikpu)) continue
    want.set(ikpu, String(it?.unitName || 'tonna'))
  }
  if (!want.size) return codes
  let added = false
  for (const [ikpu, unit] of [...want].slice(0, 20)) {
    const code = await fetchTasnifUnitCode(ikpu, unit)
    if (code) { codes[ikpu] = code; added = true }
  }
  if (added && cur) await (prisma as any).buxSettings.update({ where: { orgId }, data: { unitCodes: codes } }).catch(() => null)
  return codes
}

export async function loadSettings(orgId: string) {
  return (await (prisma as any).buxSettings.findUnique({ where: { orgId } }))
    ?? { orgId, loadingOblast: '1726', loadingRayon: '13', deliveryCostPerKm: 1, soliqApiUrl: null, soliqApiKey: null, companyName: null, companyTin: null, loadingAddress: null, ttnBackdateDays: 5, loadingResponsiblePinfl: null, unitCodes: {} }
}

export async function getSettings(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const s = await loadSettings(req.buxUser!.orgId)
    // Didox TTN: fakturalardagi IKPU'lar va ularning o'lchov birligi kodi (qo'lda / ELEX'dan o'rganilgan / standart)
    const invs = await (prisma as any).buxInvoice.findMany({ where: { orgId: req.buxUser!.orgId }, select: { items: true }, orderBy: { invoiceDate: 'desc' }, take: 3000 })
    const names = new Map<string, string>()
    for (const inv of invs) for (const it of (inv.items as any[]) || []) {
      const ikpu = digitsOnly(it?.productMxik)
      if (ikpu.length === 17 && !names.has(ikpu)) names.set(ikpu, String(it?.productName || '').slice(0, 120))
    }
    const own = await ensureUnitCodes(req.buxUser!.orgId, [...names.keys()].map(productMxik => ({ productMxik })))
    const unitCodeRows = [...new Set([...names.keys(), ...Object.keys(own)])].sort().map(ikpu => ({
      ikpu, name: names.get(ikpu) || '', code: own[ikpu] || DEFAULT_UNIT_CODES[ikpu] || '', saved: Boolean(own[ikpu]),
    }))
    const { soliqApiKey, elexTokenHash: _e, ...rest } = s as any
    res.json({ success: true, data: { ...rest, deliveryCostPerKm: num(s.deliveryCostPerKm), hasSoliqKey: Boolean(soliqApiKey), soliqUsable: soliqConfigured(s), soliqSource: soliqConfigured(s) ? resolveSoliq(s).source : 'none', loading: resolveStreetHouse({ addressText: s.loadingAddress }), unitCodeRows } })
  } catch (err) { next(err) }
}

export async function saveSettings(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, homeOrgId } = req.buxUser!
    const b = req.body || {}
    const dup = await tinOwner(homeOrgId, digitsOnly(b.companyTin), orgId)
    if (dup) { res.status(409).json({ success: false, error: `Bu STIR boshqa korxonangizda bor: ${dup}` }); return }
    if (orgId !== homeOrgId && !digitsOnly(b.companyTin)) { res.status(422).json({ success: false, error: "Korxona STIR'i bo'sh bo'lmasin" }); return }
    const data: any = {
      companyName: clip(b.companyName, 200), companyTin: digitsOnly(b.companyTin) || null,
      loadingOblast: String(b.loadingOblast || '1726'), loadingRayon: String(b.loadingRayon || '1'),
      loadingAddress: clip(b.loadingAddress), deliveryCostPerKm: Math.max(0, num(b.deliveryCostPerKm)),
      soliqApiUrl: clip(b.soliqApiUrl, 500),
    }
    if (b.loadingResponsiblePinfl !== undefined) {
      const p = digitsOnly(b.loadingResponsiblePinfl)
      if (p && p.length !== 14) { res.status(422).json({ success: false, error: "Mas'ul shaxs JShShIR'i 14 raqam bo'lishi kerak" }); return }
      data.loadingResponsiblePinfl = p || null
    }
    if (b.unitCodes !== undefined) data.unitCodes = cleanUnitCodes(b.unitCodes)
    if (b.ttnBackdateDays !== undefined) data.ttnBackdateDays = Math.min(30, Math.max(0, Math.floor(num(b.ttnBackdateDays))))
    // Kalit faqat yangisi yozilsa almashadi; null — o'chirish; bo'sh/undefined — o'zgarmaydi
    if (b.soliqApiKey === null) data.soliqApiKey = null
    else if (typeof b.soliqApiKey === 'string' && b.soliqApiKey.trim()) data.soliqApiKey = b.soliqApiKey.trim().slice(0, 500)
    await (prisma as any).buxSettings.upsert({ where: { orgId }, create: { orgId, ...data }, update: data })
    res.json({ success: true, message: 'Sozlamalar saqlandi' })
  } catch (err) { next(err) }
}

export async function testSoliqHandler(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const s = await loadSettings(req.buxUser!.orgId)
    res.json({ success: true, data: await testSoliq(String(req.body?.tin || ''), s) })
  } catch (err) { next(err) }
}

const plateKey = (p: unknown) => String(p || '').replace(/\s+/g, '').toUpperCase()

/**
 * Desktop AvtoETTN'ning db.json faylidan import. Bir nechta kompaniya (profil) bo'lsa —
 * profileId so'raladi. Takrorlar o'tkazib yuboriladi: mashina — davlat raqami, mijoz — STIR,
 * faktura — Roaming ID yoki STIR+raqam+sana. Sozlamalar faqat bo'sh maydonlarga yoziladi.
 */
export async function importDesktop(req: BuxRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId, name: actorName } = req.buxUser!
    const file = (req as any).file as Express.Multer.File | undefined
    if (!file) { res.status(400).json({ success: false, error: 'db.json faylini tanlang' }); return }
    let db: any
    try { db = JSON.parse(file.buffer.toString('utf8')) } catch { res.status(400).json({ success: false, error: "Fayl JSON emas — AvtoETTN'ning db.json faylini tanlang" }); return }
    const profiles: any[] = db?.profiles ? Object.values(db.profiles) : [db]
    if (!profiles.length || !profiles.every(p => p && typeof p === 'object')) { res.status(400).json({ success: false, error: "Faylda AvtoETTN ma'lumoti topilmadi" }); return }
    let profile = profiles[0]
    if (profiles.length > 1) {
      const pid = String(req.body?.profileId || '')
      profile = profiles.find(p => p.id === pid)
      if (!profile) {
        res.status(409).json({ success: false, error: 'Fayl ichida bir nechta kompaniya bor — qaysi birini import qilishni tanlang', profiles: profiles.map(p => ({ id: p.id, name: p.name })) })
        return
      }
    }

    const stats = { vehicles: 0, customers: 0, invoices: 0, trips: 0, skipped: 0 }

    // Sozlamalar — faqat bo'sh maydonlar
    const ps = profile.settings || {}
    const cur = await loadSettings(orgId)
    if (isForeignSeller(ps.senderTin, cur.companyTin)) { res.status(409).json({ success: false, error: `Fayl boshqa korxonaniki (STIR ${digitsOnly(ps.senderTin)}). Avval o'sha korxonaga o'ting` }); return }
    const setData: any = {}
    if (!cur.companyName && ps.senderName) setData.companyName = clip(ps.senderName, 200)
    if (!cur.companyTin && ps.senderTin) setData.companyTin = digitsOnly(ps.senderTin)
    if (!cur.loadingAddress && ps.loadingAddress) setData.loadingAddress = clip(ps.loadingAddress)
    if (ps.loadingOblast && (!cur.loadingAddress)) { setData.loadingOblast = String(ps.loadingOblast); setData.loadingRayon = String(ps.loadingRayon || '1') }
    if (ps.deliveryCostPerKm && num(cur.deliveryCostPerKm) === 1) setData.deliveryCostPerKm = num(ps.deliveryCostPerKm)
    // Desktop'dagi namuna manzil (my-api.soliq.local, example.com) ishlamaydi — ko'chirilmaydi
    if (!cur.soliqApiUrl && ps.soliqApiUrl && ps.soliqApiKey && soliqConfigured({ soliqApiUrl: ps.soliqApiUrl, soliqApiKey: ps.soliqApiKey })) {
      setData.soliqApiUrl = clip(ps.soliqApiUrl, 500)
      if (!cur.soliqApiKey) setData.soliqApiKey = clip(ps.soliqApiKey, 500)
    }
    if (Object.keys(setData).length) await (prisma as any).buxSettings.upsert({ where: { orgId }, create: { orgId, ...setData }, update: setData })

    // Mashinalar
    const existingV = await (prisma as any).buxVehicle.findMany({ where: { orgId }, select: { id: true, plateNumber: true } })
    const vehicleIdMap = new Map<string, string>()
    const byPlate = new Map<string, string>(existingV.map((v: any) => [plateKey(v.plateNumber), v.id]))
    for (const v of profile.vehicles || []) {
      const key = plateKey(v.plateNumber)
      if (!key) continue
      if (byPlate.has(key)) { vehicleIdMap.set(v.id, byPlate.get(key)!); stats.skipped++; continue }
      const created = await (prisma as any).buxVehicle.create({
        data: {
          orgId, plateNumber: String(v.plateNumber).trim(), vehicleModel: clip(v.vehicleModel, 100), trailerPlate: clip(v.trailerPlate, 30),
          trailerModel: clip(v.trailerModel, 100), driverName: clip(v.driverName, 150), driverPinfl: digitsOnly(v.driverPinfl) || null,
          driverPhone: clip(v.driverPhone, 30), maxCapacity: Math.max(0, num(v.maxCapacity)), maxDailyTrips: Math.max(1, parseInt(v.maxDailyTrips) || 2),
          cargoType: ['bag', 'bulk'].includes(v.cargoType) ? v.cargoType : 'any', ownerType: v.vehicleOwnerType === 'third_party' ? 'third_party' : 'own',
          customerTin: digitsOnly(v.customerTin) || null, carrierName: clip(v.carrierName, 150), carrierTin: digitsOnly(v.carrierTin) || null,
          isActive: v.isActive !== false, pausedUntil: DAY_RE.test(String(v.pausedUntil || '')) ? v.pausedUntil : null,
        },
      })
      byPlate.set(key, created.id); vehicleIdMap.set(v.id, created.id); stats.vehicles++
    }

    // Mijozlar (manzillar birlashtiriladi)
    for (const c of profile.customers || []) {
      const tin = digitsOnly(c.tin)
      if (!tin) continue
      const addrs = (c.addresses || []).filter((a: any) => a && a.addressText).map((a: any) => ({
        addressText: String(a.addressText).slice(0, 300), oblastCode: String(a.oblastCode || '1726'), rayonCode: String(a.rayonCode || '1'),
      }))
      const ex = await (prisma as any).buxCustomer.findUnique({ where: { orgId_tin: { orgId, tin } } })
      if (ex) {
        const have = new Set((ex.addresses || []).map((a: any) => `${a.addressText}|${a.oblastCode}|${a.rayonCode}`))
        const merged = [...(ex.addresses || []), ...addrs.filter((a: any) => !have.has(`${a.addressText}|${a.oblastCode}|${a.rayonCode}`))]
        await (prisma as any).buxCustomer.update({ where: { id: ex.id }, data: { addresses: merged } })
        stats.skipped++
      } else {
        await (prisma as any).buxCustomer.create({ data: { orgId, tin, name: String(c.name || tin).slice(0, 250), addresses: addrs, source: 'import' } })
        stats.customers++
      }
    }

    // Fakturalar
    const written = new Set<string>(profile.writtenInvoiceIds || [])
    const existingInv = await (prisma as any).buxInvoice.findMany({
      where: { orgId }, select: { id: true, roamingId: true, buyerTin: true, invoiceNumber: true, invoiceDate: true, written: true },
    })
    const list: any[] = (profile.manualInvoices || []).filter((i: any) => i && i.invoiceNumber)
    const statuses = classifyInvoices(list, existingInv)
    const invoiceIdMap = new Map<string, string>()
    for (let i = 0; i < list.length; i++) {
      const inv = list[i]
      if (statuses[i].status !== 'new') { if (statuses[i].existingId) invoiceIdMap.set(inv.id, statuses[i].existingId!); stats.skipped++; continue }
      const created = await (prisma as any).buxInvoice.create({
        data: {
          orgId, source: 'import', roamingId: inv.roamingId || null, didoxId: inv.didoxId || null,
          invoiceNumber: String(inv.invoiceNumber).slice(0, 60), invoiceDate: String(inv.invoiceDate || uzToday()).slice(0, 10),
          buyerTin: digitsOnly(inv.buyerTin), buyerName: String(inv.buyerName || '').slice(0, 250), buyerAddress: clip(inv.buyerAddress),
          contractNumber: clip(inv.contractNumber, 60), contractDate: clip(inv.contractDate, 10),
          quantity: num(inv.quantity), totalSum: num(inv.totalSum), packaging: ['bag', 'bulk'].includes(inv.packaging) ? inv.packaging : null,
          items: Array.isArray(inv.items) ? inv.items : [], written: written.has(inv.id), writtenAt: written.has(inv.id) ? new Date() : null,
          createdById: req.buxUser!.id,
        },
      })
      invoiceIdMap.set(inv.id, created.id); stats.invoices++
    }

    // Reyslar jurnali (hisobot uchun)
    for (const t of profile.ttnLog || []) {
      if (!t || !DAY_RE.test(String(t.date || ''))) continue
      await (prisma as any).buxTrip.create({
        data: {
          orgId, date: t.date, invoiceId: invoiceIdMap.get(t.invoiceId) || String(t.invoiceId || ''), invoiceNumber: String(t.invoiceNumber || ''),
          ttnNumber: String(t.ttnNumber || t.invoiceNumber || ''), buyerTin: digitsOnly(t.buyerTin), buyerName: String(t.buyerName || ''),
          packaging: t.packaging || 'any', vehicleId: vehicleIdMap.get(t.vehicleId) || null, plateNumber: String(t.plateNumber || ''),
          quantity: num(t.quantity), createdByName: t.createdBy || `Import (${actorName})`,
        },
      })
      stats.trips++
    }

    res.json({ success: true, data: { profile: profile.name || null, ...stats }, message: 'Import yakunlandi' })
  } catch (err) { next(err) }
}
