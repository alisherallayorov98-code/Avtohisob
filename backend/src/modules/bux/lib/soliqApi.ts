// Buxgalteriya — Soliq API: STIR/JShShIR bo'yicha kompaniya nomi va manzili.
// Manba: tashkilot sozlamasi (bux_settings: URL + kalit), u bo'sh bo'lsa — server .env'dagi umumiy kalit
// (SOLIQ_API_URL, SOLIQ_API_KEY, ixtiyoriy SOLIQ_API_KEY_HEADER — kalit yuboriladigan sarlavha nomi).
// Javob formatlari turlicha — keng tanlov bilan o'qiladi.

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

type SoliqCfg = { soliqApiUrl?: string | null; soliqApiKey?: string | null }
interface Resolved { url: string; key: string; header: string | null; source: 'org' | 'env' | 'none' }

/** Qaysi URL/kalit ishlatiladi: tashkilotniki (ikkalasi ham bo'lsa) yoki server .env'dagi umumiy */
export function resolveSoliq(s: SoliqCfg | null): Resolved {
  if (s?.soliqApiUrl && s?.soliqApiKey && !isPlaceholderUrl(String(s.soliqApiUrl)) && !String(s.soliqApiKey).startsWith('demo-')) return { url: String(s.soliqApiUrl).trim(), key: String(s.soliqApiKey).trim(), header: null, source: 'org' }
  const envUrl = (process.env.SOLIQ_API_URL || '').trim()
  if (envUrl) return { url: envUrl, key: (process.env.SOLIQ_API_KEY || '').trim(), header: (process.env.SOLIQ_API_KEY_HEADER || '').trim() || null, source: 'env' }
  return { url: String(s?.soliqApiUrl || '').trim(), key: String(s?.soliqApiKey || '').trim(), header: null, source: 'none' }
}

function headers(r: Resolved): Record<string, string> {
  const h: Record<string, string> = { Accept: 'application/json' }
  if (!r.key) return h // kalitsiz ochiq API
  if (r.header) { h[r.header] = r.header.toLowerCase() === 'authorization' && !/\s/.test(r.key) ? `Bearer ${r.key}` : r.key; return h }
  h.Authorization = `Bearer ${r.key}`
  if (r.key.length <= 20) h['X-Api-Key'] = r.key
  return h
}

/** Namuna/ichki manzillar (desktop'dagi my-api.soliq.local, example.com) — haqiqiy API emas */
export function isPlaceholderUrl(url: string): boolean {
  try {
    const host = new URL(url.replace(/\{(tin|inn)\}|%25s|%s/g, '1')).hostname.toLowerCase()
    return host.endsWith('.local') || host === 'localhost' || host.endsWith('example.com') || host.endsWith('.test')
  } catch { return true }
}

export function soliqConfigured(s: SoliqCfg | null): boolean {
  const r = resolveSoliq(s)
  if (r.source === 'none' || !r.url || isPlaceholderUrl(r.url)) return false
  if (r.source === 'org') return !r.key.startsWith('demo-')
  return true // .env: kalitsiz ochiq API ham bo'lishi mumkin
}

export async function searchCompanyByTin(tinRaw: string, s: SoliqCfg | null): Promise<CompanyInfo | null> {
  const tin = String(tinRaw || '').replace(/\D/g, '')
  if (!/^\d{9}$|^\d{14}$/.test(tin)) throw new Error("STIR 9 ta yoki JShShIR 14 ta raqam bo'lishi kerak")
  if (!soliqConfigured(s)) return null
  try {
    const cfg = resolveSoliq(s)
    const r = await fetch(buildUrl(cfg.url, tin), { headers: headers(cfg), signal: AbortSignal.timeout(10000) })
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
export async function testSoliq(tinRaw: string, s: SoliqCfg) {
  const tin = String(tinRaw || '').replace(/\D/g, '') || '123456789'
  const cfg = resolveSoliq(s)
  const source = cfg.source === 'env' ? 'server (.env)' : 'sozlama'
  if (!cfg.url) return { ok: false, source, error: "API manzili yo'q — server .env'da SOLIQ_API_URL yoki sozlamada kiriting" }
  if (isPlaceholderUrl(cfg.url)) return { ok: false, source, error: "Bu namuna manzil (haqiqiy server emas) — haqiqiy API manzilini kiriting" }
  try {
    const r = await fetch(buildUrl(cfg.url, tin), { headers: headers(cfg), signal: AbortSignal.timeout(8000) })
    const text = await r.text()
    let company: CompanyInfo | null = null
    if (r.ok) company = await searchCompanyByTin(tin, s).catch(() => null)
    const hint = r.status === 401 || r.status === 403 ? "Kalit noto'g'ri yoki ruxsat yo'q (kalit sarlavhasi boshqacha bo'lishi mumkin — SOLIQ_API_KEY_HEADER)"
      : r.status === 404 ? "Manzil yoki STIR topilmadi — URL'da {tin} joyini tekshiring"
      : r.ok && !company ? "Javob keldi, lekin nom/manzil o'qilmadi — javob formatini moslash kerak" : null
    return { ok: r.ok && Boolean(company), status: r.status, source, company, hint, preview: text.slice(0, 600) }
  } catch (e: any) {
    return { ok: false, source, error: e?.name === 'TimeoutError' ? 'Server 8 soniyada javob bermadi' : (e?.message || 'Ulanib bo\'lmadi') }
  }
}
