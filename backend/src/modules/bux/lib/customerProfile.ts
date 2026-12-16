// Buxgalteriya / Mijozlar — manzil holati (aniq / tekshirish kerak) va faktura rekvizitlari (pure).
//
// Manzil "aniq" — viloyat+tuman kodi SOATO jadvalida haqiqatan bor VA manba ishonchli:
// Soliq bazasi (tuman topilgan), ELEX fakturasi (rasmiy kod), foydalanuvchi o'zi tasdiqlagan (qo'lda / ETTN'da).
// Faktura matnidan taxmin qilingan manzil — "tekshirish kerak", toki Soliq yoki foydalanuvchi tasdiqlamaguncha.

import soato from './soato.json'
import { resolveStreetHouse } from './streetHouse'

type Soato = { code: string; districts?: { code: string }[] }[]
const SOATO = soato as Soato

export type AddressSource = 'soliq' | 'elex' | 'manual' | 'ettn' | 'invoice' | 'import'

export interface CustomerAddress {
  addressText: string
  oblastCode: string
  rayonCode: string
  /** Elektron TTY majburiy maydonlari (yo'q bo'lsa addressText'dan ajratiladi) */
  street?: string
  house?: string
  /** false — taxmin (tekshirish kerak); true yoki yo'q (eski yozuv) — tasdiqlangan */
  verified?: boolean
  src?: AddressSource
}

export interface CustomerDetails {
  /** Fakturadagi yuridik manzil (matn) */
  legalAddress?: string
  director?: string
  accountant?: string
  phone?: string
  account?: string
  mfo?: string
  vatCode?: string
}

export type AddressIssue = 'none' | 'bad-code' | 'no-district' | 'no-street' | 'no-house' | 'guess'
export interface AddressStatus { ok: boolean; issue: AddressIssue | null }

export const ISSUE_LABEL: Record<AddressIssue, string> = {
  none: "Manzil yo'q",
  'bad-code': "Viloyat/tuman kodi noto'g'ri",
  'no-district': 'Tuman aniqlanmagan',
  'no-street': "Ko'cha yo'q",
  'no-house': "Uy raqami yo'q",
  guess: 'Faktura matnidan taxmin',
}

export function isValidSoato(oblastCode: unknown, rayonCode: unknown): boolean {
  const r = SOATO.find(x => x.code === String(oblastCode || ''))
  return Boolean(r && (r.districts || []).some(d => d.code === String(rayonCode || '')))
}

/** Asosiy (birinchi) manzil bo'yicha holat */
export function addressStatus(addresses: unknown): AddressStatus {
  const a = Array.isArray(addresses) ? (addresses[0] as CustomerAddress | undefined) : undefined
  if (!a || !(String(a.addressText || '').trim() || String(a.street || '').trim())) return { ok: false, issue: 'none' }
  if (!String(a.rayonCode || '').trim()) return { ok: false, issue: 'no-district' }
  if (!isValidSoato(a.oblastCode, a.rayonCode)) return { ok: false, issue: 'bad-code' }
  const sh = resolveStreetHouse(a)
  if (!sh.street) return { ok: false, issue: 'no-street' }
  if (!sh.house) return { ok: false, issue: 'no-house' }
  if (a.verified === false) return { ok: false, issue: 'guess' }
  return { ok: true, issue: null }
}

// Tashkiliy-huquqiy shakl: MCHJ, YaTT, XK, AJ, QK, OK, DUK... (lotin va kirill) — nom to'liqligi belgisi
const LEGAL_FORM = /(^|[\s"'«»“”(),.])(m\.?ch\.?j|мчж|mas['‘’`ʼ]?uliyati cheklangan|масъулияти чекланган|ya\.?t\.?t|ятт|yakka tartibdagi|якка тартибдаги|x\.?k|хк|xususiy korxona|хусусий корхона|aj|аж|aksiyadorlik|акциядорлик|qk|қк|ok|ок|oilaviy korxona|оилавий корхона|duk|дук|uk|ук|f\.?x|фх|fermer|фермер|dxsh|дхш|xt|хт|ooo|ооо|ип|чп|оао|зао|ао|llc|ltd|jsc)($|[\s"'«»“”(),.])/i

/** Nomda tashkiliy-huquqiy shakl bormi (yo'q bo'lsa — Soliq'dagi rasmiy nom bilan almashtiriladi) */
export function hasLegalForm(name: unknown): boolean {
  return LEGAL_FORM.test(String(name || ''))
}

/** Rasmiy (Soliq) nom joriy nomdan yaxshiroqmi: joriy bo'sh / STIR / huquqiy shaklsiz, rasmiysida esa bor */
export function shouldUseOfficialName(current: unknown, official: unknown, tin?: string): boolean {
  const cur = String(current || '').trim(), off = String(official || '').trim()
  if (!off) return false
  if (!cur || cur === tin) return true
  return !hasLegalForm(cur) && hasLegalForm(off)
}

const clip = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n)

/** Yangi kelgan bo'sh bo'lmagan qiymatlar eskisini yangilaydi; bo'sh qiymat eskisini o'chirmaydi */
export function mergeDetails(old: unknown, incoming: unknown): CustomerDetails {
  const base: Record<string, string> = old && typeof old === 'object' ? { ...(old as any) } : {}
  const inc = incoming && typeof incoming === 'object' ? (incoming as Record<string, unknown>) : {}
  const LIMIT: Record<keyof CustomerDetails, number> = { legalAddress: 300, director: 120, accountant: 120, phone: 40, account: 30, mfo: 10, vatCode: 20 }
  for (const k of Object.keys(LIMIT) as (keyof CustomerDetails)[]) {
    const v = clip(inc[k], LIMIT[k])
    if (v) base[k] = v
  }
  for (const k of Object.keys(base)) if (!(k in LIMIT) || !base[k]) delete base[k]
  return base as CustomerDetails
}

/**
 * Avtomatik topilgan manzilni ro'yxatga qo'shish qoidasi (foydalanuvchi tasdiqlaganini hech qachon bosmaydi):
 * - asosiy manzil aniq bo'lsa — o'zgarmaydi;
 * - yangi manzil aniq bo'lsa — boshiga qo'yiladi (taxminiy eski asosiy manzil o'chiriladi);
 * - ikkalasi ham taxmin — faqat ro'yxat bo'sh bo'lsa qo'shiladi.
 */
export function applySuggestedAddress(list: CustomerAddress[], incoming: CustomerAddress): CustomerAddress[] | null {
  if (!incoming.addressText.trim() && !String(incoming.street || '').trim()) return null
  if (addressStatus(list).ok) return null
  const incomingOk = addressStatus([incoming]).ok
  if (incomingOk) {
    const rest = list.filter((a, i) => !(i === 0 && a.verified === false) && a.addressText !== incoming.addressText)
    return [incoming, ...rest]
  }
  return list.length ? null : [incoming]
}
