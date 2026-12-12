import { isWorkTime, validateSchedule, DEFAULT_SCHEDULE, parseHHMM } from './schedule'
import { categorize, normalizeDomain, appLabel, normalizeApp } from './classify'
import { summarizeDay, liveStatus, lateMinutes } from './day'
import { cleanBatch, generateCode } from './ingest'

const S = DEFAULT_SCHEDULE // Du–Sha 08:00–18:00, tushlik 13–14
// UZT = UTC+5. 2026-12-14 — dushanba.
const uz = (hhmm: string, date = '2026-12-14') => new Date(`${date}T${hhmm}:00+05:00`)

describe('workmon/schedule', () => {
  test('ish vaqti, tushlik, dam olish kuni', () => {
    expect(isWorkTime(uz('09:00'), S)).toBe(true)
    expect(isWorkTime(uz('07:59'), S)).toBe(false)
    expect(isWorkTime(uz('18:00'), S)).toBe(false)
    expect(isWorkTime(uz('13:30'), S)).toBe(false)
    expect(isWorkTime(uz('10:00', '2026-12-13'), S)).toBe(false) // yakshanba
  })

  test('sozlama tekshiruvi', () => {
    expect(validateSchedule(S)).toBeNull()
    expect(validateSchedule({ ...S, workStart: '18:00', workEnd: '08:00' })).not.toBeNull()
    expect(validateSchedule({ ...S, lunchStart: '07:00', lunchEnd: '08:30' })).not.toBeNull()
    expect(validateSchedule({ ...S, workDays: [] })).not.toBeNull()
    expect(validateSchedule({ ...S, idleSec: 10 })).not.toBeNull()
    expect(validateSchedule({ ...S, lunchStart: null, lunchEnd: null })).toBeNull()
    expect(parseHHMM('25:00')).toBeNull()
  })
})

describe('workmon/classify', () => {
  test('domen normalizatsiyasi', () => {
    expect(normalizeDomain('https://www.YouTube.com/watch?v=1')).toBe('youtube.com')
    expect(normalizeDomain('m.youtube.com')).toBe('m.youtube.com')
    expect(normalizeDomain('localhost:3000')).toBeNull()
    expect(normalizeDomain('')).toBeNull()
  })

  test('toifa: sub-domen ham mos, noma\'lum — neytral', () => {
    expect(categorize('chrome', 'm.youtube.com')).toBe('distraction')
    expect(categorize('chrome', 'my.soliq.uz')).toBe('work')
    expect(categorize('chrome', 'example.org')).toBe('neutral')
    expect(categorize('EXCEL.EXE')).toBe('work')
    expect(categorize('telegram')).toBe('neutral')
    expect(categorize('steam')).toBe('distraction')
    // "notyoutube.com" youtube.com emas
    expect(categorize('chrome', 'notyoutube.com')).toBe('neutral')
  })

  test('dastur nomi', () => {
    expect(appLabel('WINWORD.EXE')).toBe('Word')
    expect(normalizeApp('')).toBe('unknown')
  })
})

describe('workmon/day', () => {
  const row = (hhmm: string, a: number, app = 'excel', domain: string | null = null) =>
    ({ minute: uz(hhmm), activeSec: a, app, domain })

  test('kunlik xulosa: faol/bo\'sh, toifalar, dasturlar', () => {
    const rows = [
      row('09:00', 60), row('09:01', 60), row('09:02', 0),
      row('09:03', 60, 'chrome', 'youtube.com'), row('09:04', 30, 'chrome', 'my.soliq.uz'),
    ]
    const d = summarizeDay(rows, S)
    expect(d.presentMin).toBe(5)
    expect(d.activeMin).toBe(4) // 210 soniya = 3.5 → 4 (yaxlitlash)
    expect(d.idleMin).toBe(1)
    expect(d.workMin).toBe(3) // excel 120s + soliq 30s = 150s → 3
    expect(d.distractionMin).toBe(1)
    expect(d.apps[0].label).toBe('Excel')
    expect(d.sites.map(s => s.key)).toEqual(['youtube.com', 'my.soliq.uz'])
    expect(d.firstSeen).toBe(uz('09:00').toISOString())
  })

  test("vaqt chizig'i: 30 daqiqalik bo'laklar", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`10:${String(i).padStart(2, '0')}`, i < 20 ? 60 : 0))
    const d = summarizeDay(rows, S)
    expect(d.timeline).toHaveLength(20) // 08:00–18:00
    const slot = d.timeline.find(x => x.start === '10:00')!
    expect(slot.state).toBe('active')
    expect(slot.presentMin).toBe(30)
    expect(d.timeline.find(x => x.start === '08:00')!.state).toBe('off')
  })

  test("bo'sh turgan kompyuter — idle", () => {
    const rows = Array.from({ length: 30 }, (_, i) => row(`11:${String(i).padStart(2, '0')}`, 0))
    expect(summarizeDay(rows, S).timeline.find(x => x.start === '11:00')!.state).toBe('idle')
  })

  test('jonli holat (agent yuborishi 1–3 daqiqa kechikadi)', () => {
    const now = uz('09:10')
    expect(liveStatus([], now)).toBe('offline')
    expect(liveStatus([row('09:05', 60)], now)).toBe('offline')
    // Oxirgi yozuv 3 daqiqa oldin, lekin agent 30 soniya oldin aloqada — ishlayapti
    expect(liveStatus([row('09:07', 40)], now, new Date(now.getTime() - 30000))).toBe('active')
    // Agent aloqada, faollik yo'q — bo'sh
    expect(liveStatus([row('09:07', 0), row('09:08', 0)], now, now)).toBe('idle')
    // Yozuv yo'q (masalan bo'sh turibdi), agent aloqada — bo'sh
    expect(liveStatus([], now, now)).toBe('idle')
    // Agent 10 daqiqadan beri jim — o'chiq
    expect(liveStatus([row('09:00', 60)], now, uz('09:00'))).toBe('offline')
  })

  test('kech kelish (10 daqiqa muhlat)', () => {
    expect(lateMinutes(uz('08:05').toISOString(), S)).toBe(0)
    expect(lateMinutes(uz('08:40').toISOString(), S)).toBe(40)
    expect(lateMinutes(null, S)).toBeNull()
  })
})

describe('workmon/ingest', () => {
  const now = uz('12:00')

  test('ish vaqtidan tashqari va noto\'g\'ri yozuvlar tashlanadi', () => {
    const out = cleanBatch([
      { t: uz('09:00:30'.slice(0, 5)).toISOString(), a: 75, app: 'EXCEL.EXE' },
      { t: uz('13:30').toISOString(), a: 60, app: 'chrome' },          // tushlik
      { t: uz('07:00').toISOString(), a: 60, app: 'chrome' },          // ishdan oldin
      { t: uz('12:30').toISOString(), a: 60, app: 'chrome' },          // kelajak
      { t: 'xato', a: 60 },
      null,
    ], S, now)
    expect(out).toHaveLength(1)
    expect(out[0].activeSec).toBe(60)
    expect(out[0].app).toBe('excel')
  })

  test('sarlavha faqat trackTitles yoqilganda; takror daqiqa — oxirgisi', () => {
    const batch = [
      { t: uz('10:00').toISOString(), a: 10, app: 'chrome', domain: 'https://youtube.com/x', title: 'Video' },
      { t: new Date(uz('10:00').getTime() + 30000).toISOString(), a: 50, app: 'chrome', domain: 'youtube.com', title: 'Video 2' },
    ]
    const off = cleanBatch(batch, S, now)
    expect(off).toHaveLength(1)
    expect(off[0].activeSec).toBe(50)
    expect(off[0].title).toBeNull()
    expect(off[0].domain).toBe('youtube.com')
    expect(cleanBatch(batch, { ...S, trackTitles: true }, now)[0].title).toBe('Video 2')
  })

  test('ulanish kodi', () => {
    const c = generateCode()
    expect(c).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
  })
})
