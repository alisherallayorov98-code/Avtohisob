// Savdo — A4 chop etish sahifalarining umumiy qobig'i (kirim, spetsifikatsiya,
// inventarizatsiya). receiptPrint.ts bilan bir xil sabab: pdfkit o'zbekcha
// belgilarni chizmaydi, shuning uchun brauzerda Ctrl+P -> PDF.

// Rasmiy biznes hujjat uslubi (barcha savdo hujjatlari): faqat to'q ko'k-kulrang, qora matn, ingichka
// chiziqlar — sariq/jigarrang, yumaloq burchak va emoji yo'q. Asosiy uslub ustidan yoziladi.
const FORMAL_CSS = `
  body { font-family: Arial, "Helvetica Neue", Helvetica, sans-serif; color: #111827; background: #e5e7eb; font-size: 9.5pt; }
  .sheet { border: 1px solid #d1d5db; border-radius: 0; padding: 14mm 14mm 10mm; }
  .btn { background: #1e293b; border-radius: 0; font-weight: 600; letter-spacing: .3px; }
  .f-top { display: flex; justify-content: space-between; align-items: flex-end; gap: 8mm; padding-bottom: 2.5mm; border-bottom: 2px solid #1e293b; }
  .f-top .org { font-size: 12pt; font-weight: 700; text-transform: uppercase; letter-spacing: .4px; color: #0f172a; }
  .f-top .req { font-size: 8pt; color: #4b5563; margin-top: .8mm; }
  .f-top .docno { text-align: right; font-size: 8.5pt; color: #4b5563; white-space: nowrap; }
  .f-top .docno b { display: block; font-size: 11pt; color: #0f172a; }
  .f-title { text-align: center; margin: 6mm 0 5mm; }
  .f-title h1 { font-size: 14pt; margin: 0; letter-spacing: 1.2px; color: #0f172a; text-transform: uppercase; }
  .f-title div { font-size: 9pt; color: #374151; margin-top: 1.2mm; }
  .f-parties { display: grid; grid-template-columns: 1fr 1fr; gap: 0; border: 1px solid #9ca3af; margin-bottom: 5mm; }
  .f-parties > div { padding: 3mm 3.5mm; }
  .f-parties > div + div { border-left: 1px solid #9ca3af; }
  .f-parties h4 { margin: 0 0 1.5mm; font-size: 8pt; letter-spacing: .8px; text-transform: uppercase; color: #1e293b; border-bottom: 1px solid #d1d5db; padding-bottom: 1mm; }
  table.info { font-size: 8.8pt; }
  table.info td { padding: .7mm 0; }
  table.info td.k { color: #4b5563; width: 30%; }
  table.info td.v { font-weight: 600; color: #111827; }
  h3.sec { font-size: 9pt; color: #0f172a; letter-spacing: .8px; margin: 5mm 0 0; }
  table.items { font-size: 8.8pt; margin-top: 1.5mm; }
  table.items th { background: #1e293b; color: #fff; border: 1px solid #1e293b; font-weight: 600; font-size: 8pt;
    text-transform: uppercase; letter-spacing: .3px; padding: 1.8mm 2mm; text-align: center; }
  table.items td { border: 1px solid #9ca3af; padding: 1.6mm 2mm; color: #111827; }
  table.items td.r, table.items td.c { font-variant-numeric: tabular-nums; }
  table.items tfoot td { background: #f3f4f6; border-top: 2px solid #1e293b; color: #0f172a; }
  table.calc { width: 62%; margin: 4mm 0 0 auto; border-collapse: collapse; font-size: 9pt; }
  table.calc td { padding: 1.4mm 2.5mm; border: 1px solid #9ca3af; }
  table.calc td.r { text-align: right; font-weight: 600; font-variant-numeric: tabular-nums; white-space: nowrap; }
  table.calc tr.total td { background: #1e293b; color: #fff; border-color: #1e293b; font-weight: 700; font-size: 10pt; }
  .words { text-align: right; font-size: 8.5pt; color: #374151; font-style: italic; margin-top: 1.2mm; }
  .st-overdue { color: #991b1b; font-weight: 700; }
  .st-paid { color: #111827; font-weight: 600; }
  .f-terms { margin: 5mm 0 0; padding-left: 5mm; font-size: 8.6pt; line-height: 1.55; color: #1f2937; }
  .f-terms li { margin-bottom: .8mm; }
  .f-sign { display: grid; grid-template-columns: 1fr 1fr; gap: 12mm; margin-top: 9mm; font-size: 8.8pt; }
  .f-sign h4 { margin: 0 0 1mm; font-size: 8pt; letter-spacing: .8px; text-transform: uppercase; color: #1e293b; }
  .f-sign .nm { font-weight: 600; min-height: 4.5mm; }
  .f-sign .ln { display: flex; align-items: flex-end; gap: 3mm; margin-top: 7mm; }
  .f-sign .ln span { flex: 1; border-bottom: 1px solid #374151; }
  .f-sign .ln em { font-style: normal; font-size: 8pt; color: #4b5563; }
  .f-sign .cap { text-align: left; color: #6b7280; font-size: 7.5pt; margin-top: .8mm; }
  .foot { border-top: 1px solid #d1d5db; padding-top: 1.5mm; color: #6b7280; }
  h1 { font-size: 14pt; color: #0f172a; text-transform: uppercase; letter-spacing: 1px; }
  .sub { color: #374151; }
  .muted { color: #6b7280; }
  .head { border-bottom: 2px solid #1e293b; }
  .head h1 { font-size: 14pt; color: #0f172a; letter-spacing: 1px; text-transform: uppercase; }
  .head .no { color: #4b5563; }
  .head .no b { color: #0f172a; }
  .meta { border: 1px solid #9ca3af; padding: 2.5mm 3.5mm; }
  .meta div span { color: #4b5563; }
  .parties { gap: 0; border: 1px solid #9ca3af; }
  .party { padding: 3mm 3.5mm; }
  .party + .party { border-left: 1px solid #9ca3af; }
  .chip { border: 1px solid #9ca3af; background: #fff; border-radius: 0; }
  .chip span { color: #4b5563; }
  .chip b { color: #0f172a; }
  .chip.main { background: #1e293b; border-color: #1e293b; }
  .chip.main small { color: #cbd5e1; }
  .chip small { color: #6b7280; }
  .box { background: #f3f4f6; border: 1px solid #9ca3af; border-radius: 0; }
  .box .big { color: #0f172a; }
  .terms { color: #1f2937; }
  .terms b { color: #0f172a; }
  .line { border-bottom-color: #374151; }
  .cap { color: #6b7280; }
`

export function printPage(title: string, body: string, opts: { landscape?: boolean } = {}): string {
  const size = opts.landscape ? 'A4 landscape' : 'A4'
  const maxW = opts.landscape ? '277mm' : '190mm'
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return `<!doctype html>
<html lang="uz"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
  @page { size: ${size}; margin: 10mm; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system,"Segoe UI",Roboto,Arial,sans-serif; margin: 0; padding: 12mm; color: #1c1917; background: #f5f5f4;
    -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { max-width: ${maxW}; margin: 0 auto; background: #fff; padding: 12mm; border: 1px solid #e7e5e4; border-radius: 6px; }
  h1 { font-size: 15pt; margin: 0 0 1mm; text-align: center; }
  .sub { text-align: center; color: #78716c; font-size: 9pt; margin-bottom: 5mm; }
  .parties { display: flex; gap: 8mm; margin-bottom: 5mm; }
  .party { flex: 1; }
  table.info { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  table.info td { padding: 1mm 0; vertical-align: top; }
  table.info td.k { color: #78716c; width: 32%; }
  table.info td.v { font-weight: 600; }
  table.items { width: 100%; border-collapse: collapse; font-size: 9.5pt; margin-top: 3mm; }
  table.items th { background: #fef3c7; color: #92400e; padding: 2mm; text-align: left; border: 1px solid #fde68a; }
  table.items td { padding: 2mm; border: 1px solid #e7e5e4; }
  table.items td.c { text-align: center; } table.items td.r { text-align: right; }
  table.items tfoot td { font-weight: 700; background: #fafaf9; }
  .muted { color: #a8a29e; font-size: 8pt; }
  .box { margin: 4mm 0; padding: 3mm; background: #fffbeb; border-radius: 6px; font-size: 9.5pt; }
  .box .big { font-size: 13pt; font-weight: 800; color: #92400e; }
  .words { font-size: 8.5pt; color: #57534e; font-style: italic; margin-top: 1mm; }
  .terms { font-size: 9pt; margin-top: 4mm; line-height: 1.5; }
  .terms b { color: #92400e; }
  .sign { margin-top: 10mm; display: flex; justify-content: space-between; font-size: 9pt; gap: 10mm; }
  .sign div { flex: 1; }
  .line { border-bottom: 1px solid #a8a29e; height: 8mm; }
  .cap { font-size: 8pt; color: #78716c; text-align: center; margin-top: 1mm; }
  .blank { height: 6mm; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #b45309; padding-bottom: 3mm; margin-bottom: 4mm; }
  .head h1 { text-align: left; font-size: 17pt; margin: 0; color: #78350f; letter-spacing: .3px; }
  .head .no { text-align: right; font-size: 10pt; color: #57534e; }
  .head .no b { display: block; font-size: 13pt; color: #92400e; }
  .meta { display: grid; grid-template-columns: repeat(4, 1fr); gap: 2mm 6mm; margin-bottom: 4mm; font-size: 9pt; }
  .meta div span { display: block; color: #78716c; font-size: 7.5pt; text-transform: uppercase; letter-spacing: .4px; }
  .meta div b { font-size: 10pt; }
  .two { display: flex; gap: 6mm; margin-top: 5mm; align-items: flex-start; }
  .two > div { flex: 1; }
  h3.sec { font-size: 9.5pt; margin: 0 0 1.5mm; color: #92400e; text-transform: uppercase; letter-spacing: .4px; }
  .sumgrid { display: grid; grid-template-columns: repeat(6, 1fr); gap: 3mm; margin-top: 5mm; }
  .chip { border: 1px solid #fde68a; background: #fffbeb; border-radius: 5px; padding: 2.5mm 3mm; }
  .chip span { display: block; font-size: 7.5pt; color: #78716c; text-transform: uppercase; letter-spacing: .3px; }
  .chip b { font-size: 11.5pt; color: #1c1917; }
  .chip.main { background: #92400e; border-color: #92400e; }
  .chip.main span, .chip.main b { color: #fff; }
  .chip small { display: block; font-size: 7.5pt; color: #a8a29e; }
  .chip.main small { color: #fde68a; }
  .foot { margin-top: 6mm; font-size: 7.5pt; color: #a8a29e; display: flex; justify-content: space-between; }
  table.items tr { page-break-inside: avoid; }
  .btn { display: block; width: 100%; margin: 0 auto 5mm; max-width: 190mm; padding: 3mm; font-size: 11pt; font-weight: 600;
    color: #fff; background: #b45309; border: 0; border-radius: 6px; cursor: pointer; }
  ${FORMAL_CSS}
  @media print { body { background: #fff; padding: 0; } .sheet { border: 0; border-radius: 0; padding: 0; max-width: none; } .btn { display: none; } }
</style></head><body>
<button class="btn" onclick="window.print()">Chop etish / PDF saqlash</button>
<div class="sheet">${body}</div>
</body></html>`
}

/** Sotuvchi (korxona) rekvizitlari jadvali — bo'sh maydonlar chiqarilmaydi. */
export function sellerRows(settings: any, esc: (s: unknown) => string, label = 'Sotuvchi'): string {
  if (!settings?.companyName) return `<tr><td class="k">${label}</td><td class="v">—</td></tr>`
  return `
    <tr><td class="k">${label}</td><td class="v">${esc(settings.companyName)}</td></tr>
    ${settings.stir ? `<tr><td class="k">STIR</td><td class="v">${esc(settings.stir)}</td></tr>` : ''}
    ${settings.address ? `<tr><td class="k">Manzil</td><td class="v">${esc(settings.address)}</td></tr>` : ''}
    ${settings.phone ? `<tr><td class="k">Telefon</td><td class="v">${esc(settings.phone)}</td></tr>` : ''}
    ${settings.bankAccount ? `<tr><td class="k">H/r</td><td class="v">${esc(settings.bankAccount)} ${esc(settings.bankName || '')}</td></tr>` : ''}
    ${settings.director ? `<tr><td class="k">Direktor</td><td class="v">${esc(settings.director)}</td></tr>` : ''}`
}
