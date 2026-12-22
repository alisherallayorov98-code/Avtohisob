// EkoHisob staging qorovuli — SOF mantiq (DB va tarmoqsiz, testlanadi).
//
// Staging = production dump'ining anonimlashtirilgan nusxasi, FAQAT egasining kompyuterida.
// Bu yerda uch narsa hal qilinadi:
//  1. Muhit staging ekanini aniqlash (`EKO_STAGING=1`): SMS va Telegram jo'natmalari o'chadi.
//  2. Skriptlar noto'g'ri bazaga tegmasligi: `DATABASE_URL` mahalliy va bazaning nomida "staging" bo'lishi SHART.
//  3. Staging jarayoniga begona muhit o'zgaruvchilari (bot tokenlari, SMS/AI kalitlari) kirib qolmasligi.
//
// QOIDA: xato matnlarida parol, token yoki ulanish satrining o'zi YO'Q — faqat nima noto'g'riligi.

/** Staging rejimi yoqilganmi. Faqat aynan "1" — "true"/"yes" yetarli emas (tasodifan yoqilmasin). */
export function isEkoStaging(env: Record<string, string | undefined> = process.env): boolean {
  return env.EKO_STAGING === '1'
}

/**
 * Manzil kompyuterning o'zini bildiradimi: `localhost`, 127.x.x.x, `::1`, `::ffff:127.x.x.x`, `0.0.0.0`.
 * Boshqa hamma narsa (domen, IP) — tashqi. `*.localhost` ham tashqi hisoblanadi: uni OS DNS orqali hal qiladi.
 */
export function isLoopbackHost(host: string | null | undefined): boolean {
  if (typeof host !== 'string') return false
  let h = host.trim().toLowerCase()
  if (h.startsWith('[') && h.endsWith(']')) h = h.slice(1, -1)
  const zone = h.indexOf('%')
  if (zone >= 0) h = h.slice(0, zone)
  if (h === 'localhost' || h === '::1' || h === '0.0.0.0' || h === '::') return true
  if (h.startsWith('::ffff:')) h = h.slice('::ffff:'.length)
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  return [m[1], m[2], m[3]].every(p => Number(p) <= 255)
}

export type StagingDbCheck =
  | { ok: true; host: string; db: string }
  | { ok: false; reason: string }

/** DATABASE_URL'ni (parolsiz) host/baza nomiga ajratadi. O'qib bo'lmasa null. */
export function parseDatabaseUrl(raw: string): { host: string; db: string; hasHostParam: boolean } | null {
  let u: URL
  try { u = new URL(raw) } catch { return null }
  if (!/^postgres(ql)?:$/.test(u.protocol)) return null
  let db = ''
  try { db = decodeURIComponent(u.pathname.replace(/^\//, '')) } catch { return null }
  // libpq/Prisma: `?host=...` URL'dagi hostni bosib ketishi mumkin — shuning uchun alohida belgilanadi.
  const hasHostParam = ['host', 'hostaddr'].some(k => u.searchParams.has(k))
  return { host: u.hostname, db, hasHostParam }
}

/**
 * Skript/ishga tushirgich uchun: bu muhit haqiqatan staging'mi?
 * Uch shart (hammasi): EKO_STAGING=1 · baza mahalliy host'da · baza nomida "staging".
 */
export function checkStagingDb(env: Record<string, string | undefined> = process.env): StagingDbCheck {
  if (!isEkoStaging(env)) return { ok: false, reason: "EKO_STAGING=1 o'rnatilmagan" }
  const raw = env.DATABASE_URL
  if (!raw) return { ok: false, reason: "DATABASE_URL yo'q" }
  const p = parseDatabaseUrl(raw)
  if (!p) return { ok: false, reason: "DATABASE_URL o'qilmadi (postgresql manzili bo'lishi kerak)" }
  if (p.hasHostParam) return { ok: false, reason: "DATABASE_URL'da host/hostaddr parametri bor — taqiqlangan" }
  if (!isLoopbackHost(p.host)) return { ok: false, reason: `Baza hosti mahalliy emas (${p.host || "bo'sh"})` }
  if (!/staging/i.test(p.db)) return { ok: false, reason: 'Baza nomida "staging" so\'zi yo\'q' }
  return { ok: true, host: p.host, db: p.db }
}

/**
 * Integratsiya kalitlariga o'xshash muhit o'zgaruvchilari. Staging jarayoniga ular KIRMASLIGI kerak:
 * PowerShell profilida yoki oldingi sessiyada qolib ketgan bot tokeni staging'da haqiqiy botni ishga tushirmasin.
 * Staging uchun kerakli qiymatlar (JWT sirlari va h.k.) `.env.staging`dan, tozalashdan KEYIN yuklanadi.
 */
const SENSITIVE_KEY =
  /(TOKEN|SECRET|PASSWORD|PASSWD|API_?KEY|ESKIZ|SOLIQ|DIDOX|WIALON|TELEGRAM|ANTHROPIC|GEMINI|OPENAI|SMTP|OPS_ALERT|BOT_|CHAT_ID|AWS_|SENTRY)/i

/** O'chirilishi kerak bo'lgan kalitlar ro'yxati (qiymatlarga qaramaydi, ularni qaytarmaydi). */
export function sensitiveEnvKeys(env: Record<string, string | undefined>): string[] {
  return Object.keys(env).filter(k => SENSITIVE_KEY.test(k)).sort()
}

/** `sensitiveEnvKeys` bo'yicha o'chiradi; o'chirilgan kalitlar SONINI qaytaradi (nomlarni emas). */
export function scrubSensitiveEnv(env: Record<string, string | undefined>): number {
  const keys = sensitiveEnvKeys(env)
  for (const k of keys) delete env[k]
  return keys.length
}

/**
 * `env`ni o'rab oladi: (1) integratsiya kalitlariga o'xshash YANGI kalitlar yozilmaydi, (2) `protectedKeys`
 * (`.env.staging`dan kelganlar) qayta yozilmaydi. Nega: Prisma klienti ishga tushganda `backend/.env`ni o'qib,
 * yetishmayotgan o'zgaruvchilarni (bot tokenlari...) `process.env`ga qaytarib kiritadi — tozalash yetarli emas.
 * Xato tashlamaydi: taqiqlangan yozuv jimgina e'tiborsiz qoladi (kutubxona yiqilmasin).
 */
export function lockEnv<T extends Record<string, string | undefined>>(env: T, protectedKeys: string[]): T {
  const locked = new Set(protectedKeys)
  return new Proxy(env, {
    set(target, key, value) {
      if (typeof key === 'string' && (locked.has(key) || SENSITIVE_KEY.test(key))) return true
      return Reflect.set(target, key, value)
    },
  })
}
