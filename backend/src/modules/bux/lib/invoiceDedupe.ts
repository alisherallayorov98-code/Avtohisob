// Buxgalteriya / ETTN — yangi yuklangan fakturalarni mavjudlari bilan solishtirish.
// Asosiy kalit — Roaming ID; bo'lmasa xaridor STIR + faktura raqami + sana.
// new — yangi, pending — bor (TTN yozilmagan), written — bor (TTN yozilgan), batch — shu yuklashda takror.

import { ttyNoKey } from './invoiceTtyMatch'

export interface DedupeInvoice { id?: string; roamingId?: string | null; buyerTin?: string | null; invoiceNumber?: string | null; invoiceDate?: string | null; written?: boolean }
export type DedupeStatus = 'new' | 'pending' | 'written' | 'batch'

export function fallbackKey(inv: DedupeInvoice): string {
  if (!inv.invoiceNumber) return ''
  return `n:${inv.buyerTin || ''}|${ttyNoKey(String(inv.invoiceNumber))}|${inv.invoiceDate || ''}`
}

export function classifyInvoices(parsed: DedupeInvoice[], existing: DedupeInvoice[]): { status: DedupeStatus; existingId?: string }[] {
  const byRoaming = new Map<string, DedupeInvoice>()
  const byFallback = new Map<string, DedupeInvoice>()
  for (const e of existing) {
    if (e.roamingId) byRoaming.set(String(e.roamingId).toLowerCase(), e)
    const fk = fallbackKey(e)
    if (fk) byFallback.set(fk, e)
  }
  const seen = new Map<string, string>() // kalit → Roaming ID ('' — ID'siz)
  return parsed.map(p => {
    const rid = p.roamingId ? String(p.roamingId).toLowerCase() : ''
    const fk = fallbackKey(p)
    // Bir nusxada Roaming ID bor, ikkinchisida yo'q bo'lsa ham — bitta faktura (ID'lari har xil bo'lsa — boshqa hujjat)
    const twin = fk ? seen.get(fk) : undefined
    if ((rid && seen.has('r:' + rid)) || (twin !== undefined && (!rid || !twin))) return { status: 'batch' as const }
    if (rid) seen.set('r:' + rid, rid)
    if (fk) seen.set(fk, rid)
    const ex = (rid && byRoaming.get(rid)) || (fk && byFallback.get(fk)) || null
    if (!ex) return { status: 'new' as const }
    return { status: ex.written ? 'written' as const : 'pending' as const, existingId: ex.id }
  })
}
