// Buxgalteriya — PDF'dan matn (hisob-faktura o'qish uchun umumiy).
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { PDFParse } = require('pdf-parse')

export async function pdfText(buf: Buffer): Promise<string> {
  const p = new PDFParse({ data: buf })
  try { return (await p.getText()).text || '' } finally { await p.destroy().catch(() => {}) }
}
