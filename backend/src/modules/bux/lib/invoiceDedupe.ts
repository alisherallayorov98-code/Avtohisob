// Buxgalteriya / ETTN — yangi yuklangan fakturalarni mavjudlari bilan solishtirish.
// Asosiy kalit — Roaming ID; bo'lmasa xaridor STIR + faktura raqami + sana.
// new — yangi, pending — bor (TTN yozilmagan), written — bor (TTN yozilgan), batch — shu yuklashda takror.

export interface DedupeInvoice { id?: string; roamingId?: string | null; buyerTin?: string | null; invoiceNumber?: string | null; invoiceDate?: string | null; written?: boolean }
export type DedupeStatus = 'new' | 'pending' | 'written' | 'batch'

export function fallbackKey(inv: DedupeInvoice): string {
  if (!inv.invoiceNumber) return ''
  return `n:${inv.buyerTin || ''}|${inv.invoiceNumber}|${inv.invoiceDate || ''}`
}

export function classifyInvoices(parsed: DedupeInvoice[], existing: DedupeInvoice[]): { status: DedupeStatus; existingId?: string }[] {
  const byRoaming = new Map<string, DedupeInvoice>()
  const byFallback = new Map<string, DedupeInvoice>()
  for (const e of existing) {
    if (e.roamingId) byRoaming.set(String(e.roamingId).toLowerCase(), e)
    const fk = fallbackKey(e)
    if (fk) byFallback.set(fk, e)
  }
  const seen = new Set<string>()
  return parsed.map(p => {
    const rid = p.roamingId ? String(p.roamingId).toLowerCase() : ''
    const fk = fallbackKey(p)
    const key = rid ? 'r:' + rid : fk
    if (key && seen.has(key)) return { status: 'batch' as const }
    if (key) seen.add(key)
    const ex = (rid && byRoaming.get(rid)) || (fk && byFallback.get(fk)) || null
    if (!ex) return { status: 'new' as const }
    return { status: ex.written ? 'written' as const : 'pending' as const, existingId: ex.id }
  })
}
