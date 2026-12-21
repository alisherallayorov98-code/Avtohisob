// EkoHisob AI agent — "taklif" (tasdiq kutayotgan yozuv): qurish, ko'rsatish, bajarish.
//
// MUHIM: yozuvni AI emas, kod bajaradi — inspektor "Tasdiqlash" tugmasini bosgandan keyin
// `executeProposal` chaqiriladi. Tasdiq matni modelning gapidan EMAS, tekshirilgan argumentlardan
// kod orqali yasaladi, shuning uchun model inspektorga boshqa narsa ko'rsatib, boshqasini yoza olmaydi.

import type { CreateEntityInput, EkoApi } from './ekoApi'
import { EkoApiError } from './ekoApi'
import { fmtMonth, fmtSom } from './text'

export interface CreateEntityDraft {
  action: 'create_entity'
  args: CreateEntityInput
  display: { districtName: string }
}

export interface RecordPaymentDraft {
  action: 'record_payment'
  args: { entityId: string; month: string; amount: number; method: string }
  display: { entityName: string; stir: string | null; monthlyFee: number; debtAmount: number; warnings: string[] }
}

export type ProposalDraft = CreateEntityDraft | RecordPaymentDraft

const METHOD_LABEL: Record<string, string> = {
  cash: 'Naqd', card: 'Karta', transfer: "O'tkazma", online: 'Onlayn',
}

/** Tasdiq kartochkasi: [sarlavha, qatorlar]. Matn tekis (HTML emas) — bot o'zi escape qiladi. */
export function describeProposal(d: ProposalDraft): { title: string; lines: [string, string][]; warnings: string[] } {
  if (d.action === 'create_entity') {
    const a = d.args
    const lines: [string, string][] = [
      ['Nomi', a.name],
      ['STIR', a.stir],
      ['Tuman', d.display.districtName],
    ]
    if (a.address) lines.push(['Manzil', a.address])
    if (a.phone) lines.push(['Telefon', a.phone])
    lines.push(['Oylik tarif', a.monthlyFee ? fmtSom(a.monthlyFee) : 'kiritilmagan'])
    return { title: 'Yangi mijoz qo\'shish', lines, warnings: [] }
  }
  const a = d.args
  const lines: [string, string][] = [
    ['Mijoz', d.display.entityName],
  ]
  if (d.display.stir) lines.push(['STIR', d.display.stir])
  lines.push(['Oy', fmtMonth(a.month)])
  lines.push(['Summa', fmtSom(a.amount)])
  lines.push(["To'lov usuli", METHOD_LABEL[a.method] ?? a.method])
  lines.push(['Hozirgi qarz', fmtSom(d.display.debtAmount)])
  return { title: "To'lovni qayd etish", lines, warnings: d.display.warnings }
}

/** API xatosini inspektorga tushunarli matnga aylantiradi. */
export function explainApiError(e: unknown): string {
  if (e instanceof EkoApiError) {
    switch (e.code) {
      case 'DUPLICATE_STIR': return 'Bu STIR bilan mijoz allaqachon kiritilgan — takror ochilmadi.'
      case 'DUPLICATE_PAYMENT': return "Xuddi shu to'lov yaqinda (3 daqiqa ichida) kiritilgan — takror bo'lmasin deb to'xtatildi. Haqiqatan ikkinchi to'lov bo'lsa, saytdan kiriting."
      case 'FUTURE_MONTH': return "Kelajakdagi oyga to'lov qayd etib bo'lmaydi."
      case 'ENTITY_INACTIVE': return "Mijoz faol emas — to'lov qabul qilinmadi."
      case 'FORBIDDEN': return "Bu mijoz sizning hududingizda emas."
      case 'NETWORK': return "Server bilan aloqa yo'q. Birozdan so'ng qayta urinib ko'ring."
    }
    if (e.status === 403) return "Sizda bu amal uchun ruxsat yo'q."
    if (e.status === 404) return 'Topilmadi (mijoz o\'chirilgan yoki sizning hududingizda emas).'
    if (e.status >= 500) return "Serverda xato. Birozdan so'ng qayta urinib ko'ring."
    return e.message
  }
  return "Kutilmagan xato. Birozdan so'ng qayta urinib ko'ring."
}

export interface ExecutionOutcome {
  resultId: string
  lines: string[]
  result: Record<string, unknown>
}

/**
 * Tasdiqlangan taklifni mavjud EkoHisob API orqali bajaradi.
 * `proposalId` — to'lov uchun idempotentlik kaliti (qayta bosish ikki marta yozmaydi).
 */
export async function executeProposal(api: EkoApi, proposalId: string, d: ProposalDraft): Promise<ExecutionOutcome> {
  if (d.action === 'create_entity') {
    const created = await api.createEntity(d.args)
    return {
      resultId: created.id,
      lines: [`Mijoz qo'shildi: ${created.name}`],
      result: { entityId: created.id, name: created.name },
    }
  }
  const out = await api.recordPayment({
    entityId: d.args.entityId, month: d.args.month, amount: d.args.amount,
    method: d.args.method, idempotencyKey: `ai-${proposalId}`,
  })
  const lines = [`To'lov qayd etildi: ${fmtSom(d.args.amount)} — ${d.display.entityName}`]
  if (out.receiptNumber) lines.push(`Kvitansiya: ${out.receiptNumber}`)
  lines.push(`Qolgan qarz: ${fmtSom(out.remaining)}`)
  if (out.advance > 0) lines.push(`Avans: ${fmtSom(out.advance)}`)
  return {
    resultId: out.receiptNumber ?? d.args.entityId,
    lines,
    result: { receiptNumber: out.receiptNumber, remaining: out.remaining, advance: out.advance, allocations: out.allocations },
  }
}
