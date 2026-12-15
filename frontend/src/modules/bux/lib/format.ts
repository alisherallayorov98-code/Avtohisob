import soatoData from './soato.json'

export interface SoatoRegion { name: string; code: string; districts: { name: string; code: string }[] }
export const SOATO = soatoData as SoatoRegion[]

export const regionName = (code?: string | null) => SOATO.find(r => r.code === String(code))?.name ?? ''
export const districtName = (oblast?: string | null, rayon?: string | null) =>
  SOATO.find(r => r.code === String(oblast))?.districts.find(d => d.code === String(rayon))?.name ?? ''

/** 2026-12-14 → 14.12.2026 */
export const fmtDay = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? d.slice(0, 10).split('-').reverse().join('.') : '—')

export const fmtDateTime = (d?: string | null) => {
  if (!d) return '—'
  const t = new Date(new Date(d).getTime() + 5 * 3600_000).toISOString()
  return `${fmtDay(t.slice(0, 10))} ${t.slice(11, 16)}`
}

export const tons = (n?: number | null, digits = 3) =>
  (Number(n) || 0).toLocaleString('ru-RU', { maximumFractionDigits: digits }).replace(/,/g, '.')

export const money = (n?: number | null) => Math.round(Number(n) || 0).toLocaleString('ru-RU').replace(/,/g, ' ')

export const uzToday = () => new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)

export const PACKAGING: Record<string, { label: string; short: string; cls: string }> = {
  bag: { label: 'Qopli', short: 'Qop', cls: 'bg-amber-50 text-amber-700 ring-amber-200' },
  bulk: { label: 'Sochma (sementovoz)', short: 'Sochma', cls: 'bg-sky-50 text-sky-700 ring-sky-200' },
  any: { label: 'Turi belgilanmagan', short: 'Aniqlanmagan', cls: 'bg-slate-100 text-slate-600 ring-slate-200' },
}

export const CARGO_TYPE: Record<string, string> = { any: 'Har qanday yuk', bag: 'Faqat qopli', bulk: 'Sementovoz (sochma)' }

export const ROLE_LABEL: Record<string, string> = { admin: 'Administrator', accountant: 'Hisobchi', viewer: "Ko'ruvchi" }

