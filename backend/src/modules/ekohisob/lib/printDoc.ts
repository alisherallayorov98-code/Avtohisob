// Chop etiladigan hujjatlar uchun umumiy qismlar. Qoida: FAQAT qora va oq —
// oddiy (rangsiz) printerda ham aniq chiqsin.

/** HTML ga qo'yiladigan matnni xavfsizlantiradi */
export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export const PRINT_BASE_CSS = `
  * { box-sizing: border-box; }
  body { font-family: "Times New Roman", "Liberation Serif", serif; color: #000; background: #e5e5e5;
         margin: 0; padding: 10mm; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .sheet { margin: 0 auto; background: #fff; border: 1px solid #000; }
  .btn { display: block; width: 100%; margin: 0 auto 5mm; padding: 3mm; font-size: 12pt; font-weight: 700;
         color: #fff; background: #000; border: 0; cursor: pointer; }
  @media print {
    body { background: #fff; padding: 0; }
    .sheet { border: 0; padding: 0 !important; max-width: none !important; }
    .btn, .noprint { display: none !important; }
  }
`
