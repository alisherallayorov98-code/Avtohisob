// Dastur va saytlarni toifalash: ish / chalg'ituvchi / neytral.
// Maqsad — rahbarga tez tushunarli rasm berish, xodimni "aybdor" qilish emas: noma'lum narsa — neytral.

export type Category = 'work' | 'distraction' | 'neutral'

/** Jarayon nomi (kichik harf, .exe siz) → odamga tushunarli nom */
const APP_NAMES: Record<string, string> = {
  chrome: 'Google Chrome', msedge: 'Microsoft Edge', firefox: 'Firefox', opera: 'Opera', browser: 'Yandex Browser',
  winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', outlook: 'Outlook', onenote: 'OneNote',
  '1cv8': '1C', '1cv8c': '1C', '1cv8s': '1C', acrord32: 'Adobe Reader', acrobat: 'Adobe Acrobat',
  telegram: 'Telegram', whatsapp: 'WhatsApp', viber: 'Viber', zoom: 'Zoom', teams: 'Microsoft Teams', 'ms-teams': 'Microsoft Teams',
  explorer: 'Fayllar (Explorer)', notepad: 'Bloknot', calc: 'Kalkulyator', calculatorapp: 'Kalkulyator',
  anydesk: 'AnyDesk', teamviewer: 'TeamViewer', code: 'VS Code', photoshop: 'Photoshop',
  lockapp: 'Ekran qulflangan', logonui: 'Ekran qulflangan', vlc: 'VLC', steam: 'Steam', spotify: 'Spotify',
  avtohisob: 'AvtoHisob', ekohisob: 'EkoHisob',
}

const WORK_APPS = new Set([
  'winword', 'excel', 'powerpnt', 'outlook', 'onenote', '1cv8', '1cv8c', '1cv8s', 'acrord32', 'acrobat',
  'calc', 'calculatorapp', 'notepad', 'explorer', 'code', 'photoshop', 'avtohisob', 'ekohisob', 'zoom', 'teams', 'ms-teams',
])
const DISTRACTION_APPS = new Set(['steam', 'spotify', 'vlc', 'epicgameslauncher', 'solitaire', 'minecraft'])

/** Domen oxiri bo'yicha (sub-domenlar ham mos keladi: m.youtube.com → youtube.com) */
const WORK_DOMAINS = [
  'avtohisob.uz', 'ekohisob.uz', 'soliq.uz', 'my.soliq.uz', 'didox.uz', 'faktura.uz', 'my.gov.uz', 'gov.uz',
  'lex.uz', 'mail.google.com', 'docs.google.com', 'drive.google.com', 'sheets.google.com', 'outlook.live.com',
  'outlook.office.com', 'office.com', 'mail.ru', 'mail.yandex.ru', 'disk.yandex.ru', 'wialon.com', 'smartgps.uz',
  'hududgaz.uz', 'cbu.uz', 'stat.uz', 'e-auksion.uz', 'xarid.uzex.uz', 'birja.uz', 'bank.uz', 'translate.google.com',
]
const DISTRACTION_DOMAINS = [
  'youtube.com', 'youtu.be', 'instagram.com', 'tiktok.com', 'facebook.com', 'vk.com', 'ok.ru', 'twitter.com',
  'x.com', 'netflix.com', 'kinopoisk.ru', 'ivi.ru', 'twitch.tv', 'kun.uz', 'daryo.uz', 'gazeta.uz', 'sports.uz',
  'championat.com', 'sportbox.ru', 'olx.uz', 'uzum.uz', 'wildberries.ru', 'aliexpress.com', 'ozon.ru',
  'tv.mover.uz', 'mover.uz', 'asilmedia.org', 'tas-ix.media', 'reddit.com', 'pinterest.com',
]

export function normalizeApp(app: string | null | undefined): string {
  return String(app ?? '').trim().toLowerCase().replace(/\.exe$/, '').slice(0, 60) || 'unknown'
}

export function appLabel(app: string): string {
  const k = normalizeApp(app)
  return APP_NAMES[k] ?? (k === 'unknown' ? "Noma'lum" : k)
}

/** Domen normalizatsiyasi: kichik harf, www. siz, port/yo'lsiz. Noto'g'ri bo'lsa null. */
export function normalizeDomain(d: string | null | undefined): string | null {
  if (!d) return null
  let s = String(d).trim().toLowerCase()
  s = s.replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].split(':')[0].replace(/^www\./, '')
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(s) || s.length > 100) return null
  return s
}

const matches = (domain: string, list: string[]) => list.some(x => domain === x || domain.endsWith(`.${x}`))

export function categorize(app: string, domain?: string | null): Category {
  const d = normalizeDomain(domain)
  if (d) {
    if (matches(d, WORK_DOMAINS)) return 'work'
    if (matches(d, DISTRACTION_DOMAINS)) return 'distraction'
    return 'neutral'
  }
  const a = normalizeApp(app)
  if (WORK_APPS.has(a)) return 'work'
  if (DISTRACTION_APPS.has(a)) return 'distraction'
  return 'neutral'
}
