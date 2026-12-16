// Hisob-faktura chop etish (A4 HTML) — EkoHisob receiptPrint.ts pattern bilan bir xil
// sabab: pdfkit o'zbekcha belgilarni (ʻ) to'g'ri chizmaydi, shuning uchun chop etishga
// tayyor HTML qaytariladi, brauzer Ctrl+P → "PDF saqlash" bilan yakunlaydi.
// "Topshirdi / Qabul qildi" imzo bloklari bilan — yo'lda hamrohlik qiluvchi hujjat
// sifatida ham ishlatilishi mumkin.

import { Request, Response, NextFunction } from 'express'
import { formatUzDate } from '../../../lib/dateFormat'
import QRCode from 'qrcode'
import { prisma } from '../../../lib/prisma'
import { SavdoRequest } from '../middleware/savdoAuth'
import { orgPublicKey } from '../lib/publicKey'

export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export function amountInWords(n: number): string {
  const ones = ['', 'bir', 'ikki', 'uch', 'to\'rt', 'besh', 'olti', 'yetti', 'sakkiz', 'to\'qqiz']
  const tens = ['', 'o\'n', 'yigirma', 'o\'ttiz', 'qirq', 'ellik', 'oltmish', 'yetmish', 'sakson', 'to\'qson']
  function under1000(x: number): string {
    const parts: string[] = []
    const h = Math.floor(x / 100)
    if (h > 0) parts.push(`${ones[h]} yuz`)
    const t = Math.floor((x % 100) / 10)
    if (t > 0) parts.push(tens[t])
    const o = x % 10
    if (o > 0) parts.push(ones[o])
    return parts.join(' ')
  }
  let v = Math.round(n)
  if (v === 0) return 'nol'
  const groups: [number, string][] = [[1_000_000_000, 'milliard'], [1_000_000, 'million'], [1000, 'ming']]
  const out: string[] = []
  for (const [base, label] of groups) {
    const q = Math.floor(v / base)
    if (q > 0) { out.push(`${under1000(q)} ${label}`); v %= base }
  }
  if (v > 0) out.push(under1000(v))
  return out.join(' ').replace(/\s+/g, ' ').trim()
}

export function fmt(n: number | string): string {
  return Math.round(Number(n)).toLocaleString('ru-RU')
}

/**
 * Ochiq tekshiruv sahifasida xaridor nomini maskalaydi:
 * `Alisher Allayorov` → `Ali••• All•••`. Har so'zning taxminan uchdan biri
 * qoladi, qolgani `•••` — hujjat haqiqiyligini tasdiqlash uchun yetarli,
 * ammo havolani kim ochsa ham to'liq shaxsiy ma'lumot ko'rinmaydi.
 */
export function maskName(name: string): string {
  return String(name ?? '').split(/\s+/).map(w => {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, '')
    if (letters.length <= 3) return w
    const keep = Math.max(1, Math.ceil(letters.length / 3))
    return w.slice(0, keep + (w.length - letters.length > 0 ? 1 : 0)) + '•'.repeat(3)
  }).join(' ')
}

/** QR koddagi havola uchun ochiq (tashqi) manzil */
function publicBaseUrl(): string {
  return (process.env.APP_PUBLIC_URL || process.env.FRONTEND_URL || 'https://avtohisob.uz')
    .replace(/\/$/, '')
}

export async function printSaleInvoice(req: SavdoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const { orgId } = req.savdoUser!
    const { id } = req.params

    const sale = await (prisma as any).savdoSale.findUnique({
      where: { id },
      include: {
        customer: { select: { name: true, phone: true, address: true } },
        warehouse: { select: { name: true } },
        lines: { include: { product: { select: { name: true, sku: true, unit: true } } } },
      },
    })
    if (!sale || sale.orgId !== orgId) {
      res.status(404).send('Sotuv topilmadi')
      return
    }

    const settings = await (prisma as any).savdoOrgSettings.findUnique({ where: { orgId } })

    // QR kod ochiq tekshiruv sahifasiga olib boradi — chop etilgan qog'ozdagi
    // hujjat haqiqiyligini kirishsiz tekshirish uchun.
    const verifyUrl = `${publicBaseUrl()}/savdo/hisob-faktura/${encodeURIComponent(sale.documentNumber)}?o=${orgPublicKey(orgId)}`
    const qr = await QRCode.toDataURL(verifyUrl, { margin: 0, width: 200 })

    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(renderInvoiceHtml(sale, settings, qr, verifyUrl))
  } catch (err) { next(err) }
}

function renderInvoiceHtml(sale: any, settings: any, qr: string, verifyUrl: string): string {
  const total = Number(sale.totalAmount)
  const rows = sale.lines.map((l: any, i: number) => `
    <tr>
      <td class="c">${i + 1}</td>
      <td>${esc(l.product.name)} <span class="muted">(${esc(l.product.sku)})</span></td>
      <td class="c">${Number(l.quantity)} ${esc(l.product.unit)}</td>
      <td class="r">${fmt(l.unitPrice)}</td>
      <td class="r">${fmt(l.lineTotal)}</td>
    </tr>`).join('')

  const seller = settings?.companyName ? `
    <tr><td class="k">Sotuvchi</td><td class="v">${esc(settings.companyName)}</td></tr>
    ${settings.stir ? `<tr><td class="k">STIR</td><td class="v">${esc(settings.stir)}</td></tr>` : ''}
    ${settings.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(settings.address)}</td></tr>` : ''}
    ${settings.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(settings.phone)}</td></tr>` : ''}
    ${settings.bankAccount ? `<tr><td class="k">H/r</td><td class="v">${esc(settings.bankAccount)} ${esc(settings.bankName || '')}</td></tr>` : ''}
  ` : ''

  return `<!doctype html>
<html lang="uz">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(sale.documentNumber)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: Arial, "Helvetica Neue", Helvetica, sans-serif;
    margin: 0; padding: 12mm; color: #111827; background: #e5e7eb;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .sheet { max-width: 190mm; margin: 0 auto; background: #fff; padding: 14mm; border: 1px solid #d1d5db; }
  h1 { font-size: 15pt; margin: 0 0 1mm; text-align: center; color: #0f172a; letter-spacing: 1.2px; }
  .sub { text-align: center; color: #4b5563; font-size: 9pt; margin-bottom: 3mm; }
  .num { text-align: center; font-size: 11pt; font-weight: 700; color: #0f172a;
    border-top: 2px solid #1e293b; border-bottom: 1px solid #9ca3af; padding: 2mm; margin-bottom: 6mm; }
  .parties { display: flex; gap: 0; margin-bottom: 6mm; border: 1px solid #9ca3af; }
  .party { flex: 1; padding: 3mm 3.5mm; }
  .party + .party { border-left: 1px solid #9ca3af; }
  .party h3 { font-size: 8pt; color: #1e293b; text-transform: uppercase; letter-spacing: .8px; margin: 0 0 2mm; padding-bottom: 1mm; border-bottom: 1px solid #d1d5db; }
  table.info { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  table.info td { padding: 1mm 0; vertical-align: top; }
  table.info td.k { color: #4b5563; width: 30%; }
  table.info td.v { font-weight: 600; }
  table.items { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-top: 3mm; }
  table.items th { background: #1e293b; color: #fff; padding: 1.8mm 2mm; text-align: center; border: 1px solid #1e293b; font-size: 8pt; text-transform: uppercase; letter-spacing: .3px; }
  table.items td { padding: 1.6mm 2mm; border: 1px solid #9ca3af; font-variant-numeric: tabular-nums; }
  table.items td.c { text-align: center; }
  table.items td.r { text-align: right; }
  .muted { color: #6b7280; font-size: 8pt; }
  .amount { margin: 5mm 0; padding: 3mm; border: 1px solid #1e293b; border-left: 4px solid #1e293b; text-align: right; }
  .amount .big { font-size: 13pt; font-weight: 700; color: #0f172a; }
  .amount .words { font-size: 8.5pt; color: #374151; margin-top: 1mm; font-style: italic; }
  .verify { display: flex; gap: 4mm; align-items: center; margin-top: 6mm;
    border-top: 1px solid #d1d5db; padding-top: 4mm; }
  .verify img { width: 22mm; height: 22mm; }
  .verify .txt { font-size: 7.5pt; color: #4b5563; line-height: 1.45; }
  .verify .txt b { color: #0f172a; font-size: 8.5pt; }
  .verify .url { word-break: break-all; }
  .sign { margin-top: 10mm; display: flex; justify-content: space-between; font-size: 9pt; }
  .sign div { width: 45%; }
  .line { border-bottom: 1px solid #374151; height: 8mm; }
  .cap { font-size: 8pt; color: #6b7280; text-align: center; margin-top: 1mm; }
  .btn { display: block; width: 100%; margin: 0 auto 5mm; max-width: 190mm;
    padding: 3mm; font-size: 11pt; font-weight: 600; color: #fff; background: #1e293b;
    border: 0; cursor: pointer; }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; }
    .btn { display: none; }
  }
</style>
</head>
<body>
<button class="btn" onclick="window.print()">Chop etish / PDF saqlash</button>
<div class="sheet">
  <h1>HISOB-FAKTURA</h1>
  <div class="sub">Savdo va ombor hisobi</div>
  <div class="num">${esc(sale.documentNumber)} — ${formatUzDate(new Date(sale.createdAt))}</div>

  <div class="parties">
    <div class="party">
      <table class="info">${seller || '<tr><td class="k">Sotuvchi</td><td class="v">—</td></tr>'}</table>
    </div>
    <div class="party">
      <table class="info">
        <tr><td class="k">Xaridor</td><td class="v">${esc(sale.customer?.name || 'Ko\'chadan mijoz')}</td></tr>
        ${sale.customer?.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(sale.customer.phone)}</td></tr>` : ''}
        ${sale.customer?.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(sale.customer.address)}</td></tr>` : ''}
        <tr><td class="k">Ombor</td><td class="v">${esc(sale.warehouse.name)}</td></tr>
      </table>
    </div>
  </div>

  <table class="items">
    <thead>
      <tr><th style="width:6%">№</th><th>Mahsulot</th><th style="width:14%">Miqdor</th><th style="width:16%">Narx</th><th style="width:16%">Summa</th></tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>

  ${Number(sale.vatAmount) > 0 ? `<div style="text-align:right;font-size:9.5pt;margin-top:2mm">
    Jami (QQSsiz): <b>${fmt(total - Number(sale.vatAmount))}</b> · QQS ${Number(sale.vatRate)}%: <b>${fmt(sale.vatAmount)}</b></div>` : ''}
  <div class="amount">
    <div class="big">${fmt(total)} so'm</div>
    <div class="words">${esc(amountInWords(total))} so'm</div>
  </div>

  <div class="verify">
    <img src="${qr}" alt="QR">
    <div class="txt">
      <b>Hujjat haqiqiyligini tekshirish</b><br>
      QR kodni telefon kamerasi bilan skanerlang yoki manzilga kiring:<br>
      <span class="url">${esc(verifyUrl)}</span>
    </div>
  </div>

  <div class="sign">
    <div><div class="line"></div><div class="cap">Topshirdi (imzo)</div></div>
    <div><div class="line"></div><div class="cap">Qabul qildi (imzo)</div></div>
  </div>
</div>
</body>
</html>`
}

/**
 * GET /sales/verify/:number — OCHIQ endpoint (autentifikatsiyasiz).
 *
 * Fakturadagi QR kod shu yerga olib keladi. Faqat hujjat haqiqiyligini
 * tasdiqlaydi: raqam, summa, sana, qatorlar soni va bekor qilinganligi.
 * Xaridor nomi MASKALANADI; telefon/manzil/mahsulot nomlari/tannarx va
 * tashkilot identifikatori umuman berilmaydi — havolani kim ochsa ham
 * shaxsiy yoki tijorat ma'lumoti chiqmaydi.
 */
export async function verifySaleInvoice(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const number = String(req.params.number ?? '').trim().toUpperCase()
    // Format `S-YYYY-NNNNN` — docSeq.nextSaleDocNum bilan bir xil
    if (!/^S-\d{4}-\d{1,8}$/.test(number)) {
      res.status(400).json({ success: false, error: 'Hujjat raqami formati noto\'g\'ri' })
      return
    }

    // Raqam faqat tashkilot ichida noyob: `?o=` kaliti bilan aniqlanadi (eski QR kodlarda kalit yo'q —
    // ular uchun raqam yagona bo'lgan, shuning uchun bitta mos topiladi)
    const orgKey = String(req.query.o ?? '')
    const candidates = await (prisma as any).savdoSale.findMany({
      where: { documentNumber: number },
      select: {
        orgId: true, documentNumber: true, totalAmount: true, createdAt: true, status: true,
        customer: { select: { name: true } },
        lines: { select: { quantity: true } },
      },
    })
    const sale = orgKey
      ? candidates.find((c: any) => orgPublicKey(c.orgId) === orgKey)
      : candidates.length === 1 ? candidates[0] : undefined

    if (!sale) {
      res.json({ success: true, data: { valid: false } })
      return
    }

    res.json({
      success: true,
      data: {
        valid: true,
        documentNumber: sale.documentNumber,
        totalAmount: Number(sale.totalAmount),
        itemCount: sale.lines.length,
        issuedAt: sale.createdAt,
        cancelled: sale.status === 'cancelled',
        customerMasked: maskName(sale.customer?.name ?? 'Ko\'chadan mijoz'),
      },
    })
  } catch (err) { next(err) }
}
