import { test, expect, request } from '@playwright/test'
import ExcelJS from 'exceljs'
import { newEko, API, uniq, type Eko } from './helpers'

let eko: Eko
test.beforeAll(async () => { eko = await newEko('admin') })

async function sampleXlsx(names: string[], district: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Tashkilotlar')
  ws.addRow(['Nomi', 'Manzil', 'Tuman', 'Oylik'])
  for (const n of names) ws.addRow([n, 'E2E manzil', district, 80000])
  return Buffer.from(await wb.xlsx.writeBuffer())
}

test('import: ko\'rik → tasdiq → bekor qilish (IMPORTNI BEKOR QILISH)', async () => {
  const d = await eko.get('districts')
  const district = d.body.data[0].name as string
  const names = [uniq('imp1'), uniq('imp2')]
  const buf = await sampleXlsx(names, district)
  const ctx = await request.newContext()
  const headers = { Authorization: `Bearer ${eko.token}` }
  const multipart = { file: { name: 'e2e.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: buf } }

  const pre = await ctx.post(`${API}/entities/import/preview`, { headers, multipart })
  const preBody = await pre.json()
  expect(pre.status(), JSON.stringify(preBody)).toBe(200)
  expect(preBody.data.createCount).toBe(2)
  expect(preBody.data.errorCount).toBe(0)

  const conf = await ctx.post(`${API}/entities/import/confirm`, { headers, multipart: { ...multipart, onDuplicate: 'skip' } })
  const confBody = await conf.json()
  expect(conf.status(), JSON.stringify(confBody)).toBe(200)
  expect(confBody.data.created).toBe(2)

  const batchId = confBody.data.batch.id as string
  const noPhrase = await eko.post(`entities/import/batches/${batchId}/undo`, {})
  expect(noPhrase.status).toBe(400)
  const undo = await eko.post(`entities/import/batches/${batchId}/undo`, { confirmPhrase: 'IMPORTNI BEKOR QILISH' })
  expect(undo.status, JSON.stringify(undo.body)).toBeLessThan(300)

  const after = await eko.get(`entities?search=${encodeURIComponent(names[0])}`)
  const items = (after.body.data?.items ?? after.body.data ?? []) as unknown[]
  expect(items.length).toBe(0)
})
