// Buxgalteriya / Didox TTN — IKPU bo'yicha o'lchov birligi kodi (Soliq tasnifi, tasnif.soliq.uz ochiq API).
// Didox "Ед. изм" ustuni tasnifdagi ASOSIY birlik kodini kutadi (qadoq emas): masalan sement "тонна" = 1629438.
// So'rovga faqat IKPU kodi ketadi — mijoz/foydalanuvchi ma'lumoti chiqmaydi.

export interface TasnifPackage { code: number | string; parentCode?: number | string | null; name?: string | null; isUnitPackage?: string | number | null }

const UNIT_ALIASES: Record<string, string> = {
  'тонна': 'тонна', 'tonna': 'тонна', 'т': 'тонна', 't': 'тонна', 'тн': 'тонна', 'tn': 'тонна', 'тонн': 'тонна',
  'килограмм': 'килограмм', 'kilogramm': 'килограмм', 'кг': 'килограмм', 'kg': 'килограмм',
  'дона': 'дона', 'dona': 'дона', 'шт': 'дона', 'штук': 'дона', 'сони': 'дона',
  'литр': 'литр', 'litr': 'литр', 'л': 'литр', 'метр': 'метр', 'metr': 'метр', 'м': 'метр',
}

export function canonicalUnit(unitName?: string | null): string {
  const u = String(unitName || '').trim().toLowerCase().replace(/\.$/, '')
  return UNIT_ALIASES[u] || u || 'тонна'
}

/** Asosiy birliklar (qadoq emas) ichidan faktura birligiga mosini; topilmasa — null */
export function pickUnitCode(packages: unknown, unitName?: string | null): string | null {
  if (!Array.isArray(packages)) return null
  const want = canonicalUnit(unitName)
  const base = (packages as TasnifPackage[]).filter(p => p && (p.parentCode === null || p.parentCode === undefined || String(p.isUnitPackage) === '1'))
  const hit = base.find(p => String(p.name || '').trim().toLowerCase() === want)
  return hit ? String(hit.code).replace(/\D/g, '') || null : null
}

const TASNIF_URL = 'https://tasnif.soliq.uz/api/cls-api/mxik/get/by-mxik'

/** Tasnifdan bitta IKPU kodi; tarmoq xatosi yoki topilmasa — null (TTN yaratishni to'xtatmaydi, tekshiruv aytadi) */
export async function fetchTasnifUnitCode(ikpu: string, unitName?: string | null): Promise<string | null> {
  if (!/^\d{17}$/.test(ikpu)) return null
  try {
    const r = await fetch(`${TASNIF_URL}?mxikCode=${ikpu}&lang=uz`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(10000), redirect: 'error' })
    if (!r.ok) return null
    const d: any = await r.json().catch(() => null)
    return pickUnitCode(d?.packages, unitName)
  } catch {
    return null
  }
}
