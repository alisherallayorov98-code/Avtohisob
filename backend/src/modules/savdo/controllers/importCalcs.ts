// Savdo — import BOJXONA kalkulyatori: jonli hisob (preview), saqlash, ro'yxat, chop etish, Excel
// va import kirim qoralamasiga o'tkazish. Hisob YAGONA joyda: lib/customsCalc.ts (frontend ham
// /preview orqali shu funksiyani chaqiradi — nusxa formula yo'q).

import { Response, NextFunction } from 'express'
import { formatUzDate } from '../../../lib/dateFormat'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { ensureSavdoActor } from '../lib/savdoActor'
import { SavdoError } from '../lib/savdoError'
import { newWorkbook, styleWorksheet, sendWorkbook } from '../lib/xlsx'
import { printPage } from '../lib/printLayout'
import { esc, fmt, amountInWords } from './receiptPrint'
import { computeCustoms, toPurchaseDraft, CustomsCalcIn, CustomsCalcOut } from '../lib/customsCalc'
import { isLevyBasis } from '../lib/levyCalc'
import { saveDocDraft } from '../services/purchaseService'

const MAX_LINES = 300

function fail(res: Response, next: NextFunction, err: unknown): void {
  if (err instanceof SavdoError) { res.status(err.statusCode).json({ success: false, error: err.message }); return }
  next(err)
}

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
const optNum = (v: unknown): number | null => (v === null || v === undefined || v === '' ? null : num(v))

interface CalcMeta { title: string; warehouseId: string; supplierId: string | null; invoiceNumber: string; notes: string }

/** Tana -> kalkulyator kiritmasi. Yig'im turi va mahsulot nomi SERVERDAN olinadi (mijozga ishonilmaydi). */
async function readInput(orgId: string, b: any): Promise<{ input: CustomsCalcIn; meta: CalcMeta }> {
  const rawLines: any[] = Array.isArray(b?.lines) ? b.lines.slice(0, MAX_LINES) : []
  const productIds = [...new Set(rawLines.map(l => l.productId).filter(Boolean))] as string[]
  const levyIds = [...new Set(rawLines.map(l => l.levyRateId).filter(Boolean))] as string[]
  const [products, levies] = await Promise.all([
    productIds.length ? (prisma as any).savdoProduct.findMany({ where: { orgId, id: { in: productIds } }, select: { id: true, name: true, sku: true } }) : [],
    levyIds.length ? (prisma as any).savdoLevyRate.findMany({ where: { orgId, id: { in: levyIds } } }) : [],
  ])
  const pMap = new Map<string, any>(products.map((p: any) => [p.id, p]))
  const lMap = new Map<string, any>(levies.map((l: any) => [l.id, l]))

  const lines = rawLines.map(l => {
    const p = l.productId ? pMap.get(l.productId) : null
    const lv = l.levyRateId ? lMap.get(l.levyRateId) : null
    return {
      productId: p ? p.id : null,
      name: p ? p.name : String(l.name || '').trim().slice(0, 160) || 'Nomsiz tovar',
      quantity: num(l.quantity), price: num(l.price),
      unitWeightKg: optNum(l.unitWeightKg),
      dutyPct: optNum(l.dutyPct), excisePct: optNum(l.excisePct),
      levyRateId: lv ? lv.id : null, levyName: lv ? lv.name : null,
      levyBasis: lv && isLevyBasis(lv.basis) ? lv.basis : null,
      levyPercent: lv ? (optNum(l.levyPercent) ?? Number(lv.percent)) : null,
    }
  })
  const input: CustomsCalcIn = {
    currency: String(b?.currency || 'USD').trim().toUpperCase().slice(0, 8) || 'USD',
    rate: num(b?.rate), freight: num(b?.freight),
    dutyPct: num(b?.dutyPct), excisePct: num(b?.excisePct), customsFeePct: num(b?.customsFeePct),
    vatPct: b?.vatPct === undefined || b?.vatPct === '' ? 12 : num(b?.vatPct), vatInCost: Boolean(b?.vatInCost),
    minWage: num(b?.minWage),
    otherCosts: (Array.isArray(b?.otherCosts) ? b.otherCosts : []).slice(0, 30)
      .map((c: any) => ({ label: String(c.label || '').trim().slice(0, 80), amount: num(c.amount) }))
      .filter((c: any) => c.label || c.amount > 0),
    lines,
  }
  const meta: CalcMeta = {
    title: String(b?.title || '').trim().slice(0, 160),
    warehouseId: String(b?.warehouseId || ''), supplierId: b?.supplierId || null,
    invoiceNumber: String(b?.invoiceNumber || '').trim().slice(0, 80), notes: String(b?.notes || '').trim().slice(0, 500),
  }
  return { input, meta }
}

function compute(input: CustomsCalcIn): CustomsCalcOut {
  try { return computeCustoms(input) } catch (e: any) { throw new SavdoError(e.message) }
}

async function loadOwn(orgId: string, id: string) {
  const c = await (prisma as any).savdoImportCalc.findUnique({ where: { id } })
  if (!c || c.orgId !== orgId) throw new SavdoError('Hisob topilmadi', 404)
  return c
}

/** Saqlangan hisobni qayta hisoblaydi (eski kiritmalar bilan — natija o'zgarmaydi). */
function recompute(calc: any) {
  const p = calc.payload || {}
  const input: CustomsCalcIn = p.input
  return { input, meta: p.meta as CalcMeta, result: compute(input) }
}

// ── Jonli hisob ───────────────────────────────────────────────────────────────
export async function previewImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { input } = await readInput(req.savdoUser!.orgId, req.body)
    const r = compute(input)
    const used = input.lines.filter(x => x.quantity > 0)
    res.json({ success: true, data: { totals: r.totals, lines: r.lines.map((l, i) => ({ ...l, name: used[i]?.name, levyName: used[i]?.levyName })) } })
  } catch (err) { fail(res, next, err) }
}

export async function listImportCalcs(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const rows = await (prisma as any).savdoImportCalc.findMany({
      where: { orgId: req.savdoUser!.orgId }, orderBy: { createdAt: 'desc' }, take: 200,
      select: { id: true, title: true, currency: true, totals: true, purchaseDocId: true, createdAt: true, updatedAt: true },
    })
    res.json({ success: true, data: rows })
  } catch (err) { next(err) }
}

export async function getImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const calc = await loadOwn(req.savdoUser!.orgId, req.params.id)
    res.json({ success: true, data: { id: calc.id, title: calc.title, purchaseDocId: calc.purchaseDocId, createdAt: calc.createdAt, payload: calc.payload } })
  } catch (err) { fail(res, next, err) }
}

async function persist(req: SavdoRequest, id: string | null) {
  const actor = req.savdoUser!
  const { input, meta } = await readInput(actor.orgId, req.body)
  const result = compute(input)
  const title = meta.title || `${input.lines.filter(l => l.quantity > 0)[0]?.name || 'Import'} — ${formatUzDate(new Date())}`
  const data = {
    title, currency: input.currency,
    payload: { input, meta: { ...meta, title }, form: req.body?.form ?? null },
    totals: result.totals,
  }
  if (id) {
    await loadOwn(actor.orgId, id)
    return (prisma as any).savdoImportCalc.update({ where: { id }, data })
  }
  const createdById = await ensureSavdoActor(actor)
  return (prisma as any).savdoImportCalc.create({ data: { ...data, orgId: actor.orgId, createdById } })
}

export async function createImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const c = await persist(req, null)
    res.status(201).json({ success: true, data: { id: c.id, title: c.title }, message: 'Hisob saqlandi' })
  } catch (err) { fail(res, next, err) }
}

export async function updateImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const c = await persist(req, req.params.id)
    res.json({ success: true, data: { id: c.id, title: c.title }, message: 'Hisob yangilandi' })
  } catch (err) { fail(res, next, err) }
}

/** Faqat shu hisob yozuvi o'chadi (kalkulyator — moliyaviy hujjat emas; yaratilgan kirim qoralamasiga tegmaydi). */
export async function deleteImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    await loadOwn(orgId, req.params.id)
    await (prisma as any).savdoImportCalc.deleteMany({ where: { id: req.params.id, orgId } })
    res.json({ success: true, data: null, message: "Hisob o'chirildi" })
  } catch (err) { fail(res, next, err) }
}

/** Saqlangan hisobdan import kirim QORALAMASI yaratadi (ombor o'zgarmaydi — kirim qilish Import kirimda). */
export async function importCalcToDraft(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const actor = req.savdoUser!
    const calc = await loadOwn(actor.orgId, req.params.id)
    const { input, meta, result } = recompute(calc)
    const warehouseId = String(req.body?.warehouseId || meta.warehouseId || '')
    if (!warehouseId) throw new SavdoError('Omborni tanlang')
    const wh = await (prisma as any).savdoWarehouse.findUnique({ where: { id: warehouseId }, select: { orgId: true } })
    if (!wh || wh.orgId !== actor.orgId) throw new SavdoError('Ombor topilmadi', 404)
    if (!input.lines.some(l => l.productId && l.quantity > 0)) {
      throw new SavdoError("Kirimga o'tkazish uchun qatorlarda katalogdagi mahsulot tanlangan bo'lishi kerak")
    }
    const draft = toPurchaseDraft(input, result, {
      warehouseId, supplierId: meta.supplierId, invoiceNumber: meta.invoiceNumber,
      notes: [meta.notes, `Bojxona kalkulyatori: ${calc.title}`].filter(Boolean).join(' · '),
    })
    const actorId = await ensureSavdoActor(actor)
    const doc = await saveDocDraft(actor.orgId, actorId, null, draft)
    await (prisma as any).savdoImportCalc.update({ where: { id: calc.id }, data: { purchaseDocId: doc.id } })
    res.json({
      success: true, data: { docId: doc.id, skipped: input.lines.filter(l => !l.productId && l.quantity > 0).length, mixedRates: result.totals.mixedRates },
      message: "Import kirim qoralamasi yaratildi",
    })
  } catch (err) { fail(res, next, err) }
}

// ── Excel ────────────────────────────────────────────────────────────────────
export async function exportImportCalcXlsx(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const calc = await loadOwn(req.savdoUser!.orgId, req.params.id)
    const { input, result } = recompute(calc)
    const t = result.totals
    const lines = input.lines.filter(l => l.quantity > 0)
    const { wb, ws } = newWorkbook('Bojxona hisobi')
    ws.columns = [
      { header: '№', key: 'n', width: 5 },
      { header: 'Tovar', key: 'name', width: 32 },
      { header: 'Miqdor', key: 'qty', width: 10 },
      { header: `Narx (${input.currency})`, key: 'price', width: 12 },
      { header: "Og'irlik, kg", key: 'kg', width: 11 },
      { header: "Tovar (so'm)", key: 'goods', width: 15 },
      { header: 'Transport', key: 'freight', width: 13 },
      { header: 'Bojxona qiymati', key: 'cv', width: 16 },
      { header: 'Boj %', key: 'dp', width: 7 },
      { header: 'Boj', key: 'duty', width: 14 },
      { header: 'Aksiz', key: 'excise', width: 12 },
      { header: 'QQS', key: 'vat', width: 14 },
      { header: "Rasmiylashtirish yig'imi", key: 'fee', width: 14 },
      { header: 'Utilizatsiya', key: 'levy', width: 14 },
      { header: 'Boshqa', key: 'other', width: 12 },
      { header: 'Jami tannarx', key: 'total', width: 16 },
      { header: 'Birlik tannarxi', key: 'unit', width: 15 },
    ]
    result.lines.forEach((r, i) => ws.addRow({
      n: i + 1, name: lines[i]?.name, qty: lines[i]?.quantity, price: lines[i]?.price, kg: r.weightKg || '',
      goods: r.goods, freight: r.freight, cv: r.customsValue, dp: r.dutyPct, duty: r.duty, excise: r.excise,
      vat: r.vat, fee: r.customsFee, levy: r.levy, other: r.other, total: r.total, unit: r.unitCost,
    }))
    const tr = ws.addRow({
      name: 'JAMI', qty: t.quantity, kg: t.weightKg, goods: t.goods, freight: t.freight, cv: t.customsValue,
      duty: t.duty, excise: t.excise, vat: t.vat, fee: t.customsFee, levy: t.levy, other: t.other, total: t.landed,
    })
    tr.font = { bold: true }
    ws.addRow({})
    const info: [string, string | number][] = [
      ['Valyuta / kurs', input.currency === 'UZS' ? "so'm" : `${input.currency} · 1 = ${input.rate} so'm`],
      ['Eng kam oylik ish haqi', input.minWage],
      ['QQS tannarxga', input.vatInCost ? "qo'shilgan" : "qo'shilmagan (qaytariladi)"],
      ["Bojxonaga to'lanadi (boj+aksiz+QQS+yig'im+utilizatsiya)", t.customsPayable],
      ["To'liq tannarx", t.landed],
      ['Qo\'shimcha xarajat, tovar qiymatidan %', t.extraPct],
    ]
    for (const [k, v] of info) ws.addRow({ name: k, total: v }).font = { bold: true }
    styleWorksheet(ws)
    await sendWorkbook(wb, `bojxona-hisobi-${calc.createdAt.toISOString().slice(0, 10)}.xlsx`, res)
  } catch (err) { fail(res, next, err) }
}

// ── Chop etish (A4 landscape) ────────────────────────────────────────────────
export async function printImportCalc(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const calc = await loadOwn(orgId, req.params.id)
    const settings = await (prisma as any).savdoOrgSettings.findUnique({ where: { orgId } })
    const { input, meta, result } = recompute(calc)
    const t = result.totals
    const lines = input.lines.filter(l => l.quantity > 0)
    const foreign = input.currency !== 'UZS'
    const n3 = (n: number) => n.toLocaleString('ru-RU', { maximumFractionDigits: 3 })
    const dash = (n: number) => (n ? fmt(n) : '—')

    const rows = result.lines.map((r, i) => {
      const l = lines[i]
      return `<tr><td class="c">${i + 1}</td>
        <td>${esc(l.name)}${l.levyName ? `<div class="muted">${esc(l.levyName)}: ${l.levyPercent}% · ${n3(r.levyBasisQty)} ${l.levyBasis === 'per_kg' ? 'kg' : 'dona'}</div>` : ''}</td>
        <td class="r">${n3(l.quantity)}</td><td class="r">${l.price.toLocaleString('ru-RU')}</td><td class="r">${r.weightKg ? n3(r.weightKg) : '—'}</td>
        <td class="r">${fmt(r.customsValue)}</td><td class="r">${r.dutyPct}% · ${dash(r.duty)}</td><td class="r">${dash(r.excise)}</td>
        <td class="r">${dash(r.vat)}</td><td class="r">${dash(r.customsFee)}</td><td class="r">${dash(r.levy)}</td>
        <td class="r">${dash(r.other + r.freight)}</td><td class="r">${fmt(r.unitCost)}</td><td class="r"><b>${fmt(r.total)}</b></td></tr>`
    }).join('')

    const chip = (label: string, value: string, extra = '', main = false) =>
      `<div class="chip${main ? ' main' : ''}"><span>${label}</span><b>${value}</b>${extra ? `<small>${extra}</small>` : ''}</div>`

    const body = `
      <div class="head"><h1>IMPORT BOJXONA HISOBI</h1>
        <div class="no"><b>${esc(calc.title)}</b>${formatUzDate(new Date(calc.createdAt))}</div></div>
      <div class="meta">
        <div><span>Korxona</span><b>${esc(settings?.companyName || '—')}</b></div>
        <div><span>Valyuta / kurs</span><b>${foreign ? `${esc(input.currency)} · 1 = ${input.rate.toLocaleString('ru-RU')} so'm` : "so'm"}</b></div>
        <div><span>Invoys №</span><b>${esc(meta?.invoiceNumber || '—')}</b></div>
        <div><span>Jami miqdor / og'irlik</span><b>${n3(t.quantity)}${t.weightKg ? ` · ${n3(t.weightKg)} kg` : ''}</b></div>
        <div><span>Boj (umumiy)</span><b>${input.dutyPct}%</b></div>
        <div><span>Rasmiylashtirish yig'imi</span><b>${input.customsFeePct}%</b></div>
        <div><span>QQS</span><b>${input.vatPct}% · ${input.vatInCost ? 'tannarxga kiradi' : 'tannarxga kirmaydi'}</b></div>
        <div><span>Eng kam oylik</span><b>${input.minWage ? fmt(input.minWage) + " so'm" : '—'}</b></div>
      </div>
      <table class="items"><thead><tr>
        <th style="width:3%">№</th><th>Tovar</th><th style="width:6%">Miqdor</th><th style="width:6%">Narx${foreign ? `, ${esc(input.currency)}` : ''}</th>
        <th style="width:6%">Og'irlik, kg</th><th style="width:9%">Bojxona qiymati</th><th style="width:9%">Boj</th><th style="width:6%">Aksiz</th>
        <th style="width:8%">QQS</th><th style="width:6%">Yig'im</th><th style="width:8%">Utilizatsiya</th><th style="width:7%">Transport, boshqa</th>
        <th style="width:8%">Tannarx / birlik</th><th style="width:9%">Jami</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot><tr><td colspan="5">JAMI</td><td class="r">${fmt(t.customsValue)}</td><td class="r">${fmt(t.duty)}</td><td class="r">${dash(t.excise)}</td>
          <td class="r">${fmt(t.vat)}</td><td class="r">${dash(t.customsFee)}</td><td class="r">${dash(t.levy)}</td><td class="r">${dash(t.other + t.freight)}</td>
          <td></td><td class="r">${fmt(t.landed)}</td></tr></tfoot></table>
      ${input.otherCosts.length ? `<div class="terms"><b>Boshqa xarajatlar:</b> ${input.otherCosts.map(c => `${esc(c.label)} — ${fmt(c.amount)} so'm`).join('; ')}</div>` : ''}
      <div class="sumgrid">
        ${chip('Tovar qiymati', fmt(t.goods) + " so'm", foreign ? `${t.goodsForeign.toLocaleString('ru-RU')} ${esc(input.currency)}` : '')}
        ${chip('Boj + aksiz', fmt(t.duty + t.excise) + " so'm")}
        ${chip('Import QQS', fmt(t.vat) + " so'm", input.vatInCost ? 'tannarxda' : 'qaytariladi')}
        ${chip("Utilizatsiya + yig'im", fmt(t.levy + t.customsFee) + " so'm")}
        ${chip("Bojxonaga to'lanadi", fmt(t.customsPayable) + " so'm", 'boj+aksiz+QQS+yig\'im+utilizatsiya')}
        ${chip("TO'LIQ TANNARX", fmt(t.landed) + " so'm", `tovar qiymatining +${t.extraPct}%`, true)}
      </div>
      <div class="words" style="margin-top:2mm">${esc(amountInWords(t.landed))} so'm</div>
      ${t.mixedRates ? '<div class="terms muted">Qatorlarda boj/aksiz foizi har xil.</div>' : ''}
      ${meta?.notes ? `<div class="terms"><b>Izoh:</b> ${esc(meta.notes)}</div>` : ''}
      <div class="sign"><div><div class="line"></div><div class="cap">Hisobladi</div></div>
        <div><div class="line"></div><div class="cap">Bosh hisobchi</div></div>
        <div><div class="line"></div><div class="cap">Direktor${settings?.director ? ` — ${esc(settings.director)}` : ''}</div></div></div>
      <div class="foot"><span>${esc(settings?.companyName || '')}</span><span>Chop etildi: ${formatUzDate(new Date())}</span></div>`
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(printPage(`Bojxona hisobi — ${calc.title}`, body, { landscape: true }))
  } catch (err) { fail(res, next, err) }
}
