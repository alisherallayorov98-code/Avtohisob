import JSZip from 'jszip'
jest.mock('../../../lib/prisma', () => ({ prisma: {}, default: {} }))
const text = { v: '' }
jest.mock('./pdfRead', () => ({ pdfText: async () => text.v }))
jest.mock('../lib/invoiceText', () => ({ ...jest.requireActual('../lib/invoiceText'), parseInvoiceText: (t: string) => ({ invoiceNumber: t, invoiceDate: '2026-12-21', buyerTin: t ? '301234567' : '', sellerTin: '300000001', items: [], quantity: 0, totalSum: 0 }) }))
import { collectDocs } from './invoiceTty'

const factura = (no: string, o: any = {}) => JSON.stringify({ facturaid: `id${no}`, facturadoc: { facturano: no, facturadate: '2026-12-21' }, sellertin: '300000001', buyertin: '301234567', productlist: { products: [{ name: 'Sement', count: 1, summa: 1, packagename: 'тонна' }] }, ...o })
const zip = async (files: Record<string, string | Buffer>) => { const z = new JSZip(); for (const [k, v] of Object.entries(files)) z.file(k, v); return z.generateAsync({ type: 'nodebuffer' }) }
const read = async (buf: Buffer) => { const out: any = { facturas: [], waybills: [], sheets: [], rejected: [] }; await collectDocs('a.zip', buf, out); return out }

describe('Didox arxivini o\'qish — hech narsa jimgina tushib qolmaydi', () => {
  it('JSON bor — PDF o\'qilmaydi; JSON buzuq yoki yo\'q — PDF; olinmagan har hujjat sababi bilan', async () => {
    text.v = 'PDF-7'
    const r = await read(await zip({
      '1.zip': await zip({ 'd.json': factura('1'), 'd.pdf': 'x' }),
      '2.zip': await zip({ 'd.json': '{buzuq', 'd.pdf': 'x' }),
      '3.zip': await zip({ 'd.pdf': 'x' }),
      '4.zip': await zip({ 'd.json': '{buzuq' }),
      '5.zip': await zip({ 'd.json': '{"act":1}' }),
      '6.zip': await zip({ 'd.json': factura('6', { buyertin: '' }) }),
      '7.zip': Buffer.from('PK buzuq arxiv'),
    }))
    expect(r.facturas.map((f: any) => [f.invoiceNumber, !!f.fromPdf])).toEqual([['1', false], ['PDF-7', true], ['PDF-7', true]])
    expect(r.rejected).toHaveLength(4)
    expect(r.rejected.every((x: any) => x.reason)).toBe(true)
    expect(r.facturas.length + r.rejected.length).toBe(7)
  })
  it('PDF ham o\'qilmasa — rad etilgan deb ko\'rsatiladi', async () => {
    text.v = ''
    const r = await read(await zip({ '1.zip': await zip({ 'd.pdf': 'x' }) }))
    expect(r.facturas).toHaveLength(0)
    expect(r.rejected[0].reason).toContain('emas')
  })
})
