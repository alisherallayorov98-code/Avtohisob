// Buxgalteriya — Soliq API: STIR/JShShIR bo'yicha kompaniya nomi va manzili.
// AvtoETTN soliq-api.js porti. URL va kalit tashkilot sozlamasida (bux_settings) —
// kalit bo'lmasa so'rov yuborilmaydi. Javob formatlari turlicha — keng tanlov bilan o'qiladi.

export interface CompanyInfo { tin: string; name: string; address: string | null; oblastCode: string; rayonCode: string }

function unwrap(raw: any): any {
  if (!raw || typeof raw !== 'object') return raw
  if (Array.isArray(raw)) return raw[0] || null
  for (const k of ['data', 'result', 'body', 'response', 'payload', 'object', 'company', 'firm']) {
    if (raw[k] && typeof raw[k] === 'object') {
      const inner = Array.isArray(raw[k]) ? raw[k][0] : raw[k]
      if (inner && typeof inner === 'object') return inner
    }
  }
  return raw
}

function pick(o: any, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = o?.[k]
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim()
  }
  return null
}

function buildUrl(template: string, tin: string): string {
  let url = template.trim()
  for (const ph of ['{tin}', '{inn}', '%s', '%25s']) {
    if (url.includes(ph)) return url.replace(ph, tin)
  }
  const u = new URL(url)
  if (!u.searchParams.has('tin') && !u.searchParams.has('inn')) u.searchParams.set('tin', tin)
  url = u.toString()
  return url
}

function headers(key: string): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json', Authorization: `Bearer ${key}` }
  if (key.length <= 20) h['X-Api-Key'] = key
  return h
}

/** Namuna/ichki manzillar (desktop'dagi my-api.soliq.local, example.com) — haqiqiy API emas */
export function isPlaceholderUrl(url: string): boolean {
  try {
    const host = new URL(url.replace(/\{(tin|inn)\}|%25s|%s/g, '1')).hostname.toLowerCase()
    return host.endsWith('.local') || host === 'localhost' || host.endsWith('example.com') || host.endsWith('.test')
  } catch { return true }
}

export function soliqConfigured(s: { soliqApiUrl?: string | null; soliqApiKey?: string | null } | null): boolean {
  return Boolean(s?.soliqApiUrl && s?.soliqApiKey && !String(s.soliqApiKey).startsWith('demo-') && !isPlaceholderUrl(String(s.soliqApiUrl)))
}

export async function searchCompanyByTin(tinRaw: string, s: { soliqApiUrl?: string | null; soliqApiKey?: string | null } | null): Promise<CompanyInfo | null> {
  const tin = String(tinRaw || '').replace(/\D/g, '')
  if (!/^\d{9}$|^\d{14}$/.test(tin)) throw new Error("STIR 9 ta yoki JShShIR 14 ta raqam bo'lishi kerak")
  if (!soliqConfigured(s)) return null
  try {
    const r = await fetch(buildUrl(s!.soliqApiUrl!, tin), { headers: headers(String(s!.soliqApiKey).trim()), signal: AbortSignal.timeout(10000) })
    if (!r.ok) return null
    const data = unwrap(await r.json().catch(() => null))
    if (!data || typeof data !== 'object') return null
    const name = pick(data, 'name', 'shortName', 'companyName', 'orgName', 'name_uz', 'name_ru', 'nameUz', 'nameRu', 'full_name', 'fullName', 'title', 'label')
    if (!name) return null
    return {
      tin,
      name,
      address: pick(data, 'address', 'legalAddress', 'legal_address', 'regAddress', 'address_uz', 'address_ru', 'addressUz', 'addressRu', 'location', 'fullAddress', 'full_address', 'streetAddress', 'manzil'),
      oblastCode: pick(data, 'oblastCode', 'regionCode', 'region_code', 'oblast_code', 'soato', 'soato_code') || '1726',
      rayonCode: pick(data, 'rayonCode', 'districtCode', 'district_code', 'rayon_code') || '1',
    }
  } catch {
    return null
  }
}

/** Sozlamani sinash — holat kodi va javobning boshini qaytaradi (kalit ko'rsatilmaydi) */
export async function testSoliq(tinRaw: string, s: { soliqApiUrl?: string | null; soliqApiKey?: string | null }) {
  const tin = String(tinRaw || '').replace(/\D/g, '') || '123456789'
  if (!s.soliqApiUrl) return { ok: false, error: 'API manzili kiritilmagan' }
  if (isPlaceholderUrl(s.soliqApiUrl)) return { ok: false, error: "Bu namuna manzil (haqiqiy server emas) — Soliq/Didox'dan olingan haqiqiy API manzilini kiriting" }
  try {
    const r = await fetch(buildUrl(s.soliqApiUrl, tin), { headers: headers(String(s.soliqApiKey || '').trim()), signal: AbortSignal.timeout(8000) })
    const text = await r.text()
    return { ok: r.ok, status: r.status, preview: text.slice(0, 600) }
  } catch (e: any) {
    return { ok: false, error: e?.message || 'Ulanib bo\'lmadi' }
  }
}
