import {
  isEkoStaging, isLoopbackHost, parseDatabaseUrl, checkStagingDb, sensitiveEnvKeys, scrubSensitiveEnv, lockEnv,
} from './stagingGuard'

const OK_ENV = {
  EKO_STAGING: '1',
  DATABASE_URL: 'postgresql://postgres:parol@localhost:5432/avtohisob_staging?schema=public',
}

describe('isEkoStaging', () => {
  it('faqat aynan "1" yoqadi', () => {
    expect(isEkoStaging({ EKO_STAGING: '1' })).toBe(true)
    for (const v of ['true', 'yes', '0', '', ' 1', '1 ', undefined]) {
      expect(isEkoStaging({ EKO_STAGING: v })).toBe(false)
    }
    expect(isEkoStaging({})).toBe(false)
  })
})

describe('isLoopbackHost', () => {
  it('kompyuterning o\'zi — loopback', () => {
    for (const h of ['localhost', 'LOCALHOST', ' localhost ', '127.0.0.1', '127.1.2.3', '::1', '[::1]',
      '::ffff:127.0.0.1', '0.0.0.0', '::', '::1%lo']) {
      expect(isLoopbackHost(h)).toBe(true)
    }
  })

  it('domen, tarmoq IP si va aldamchi nomlar — tashqi', () => {
    for (const h of ['example.com', 'api.telegram.org', '10.0.0.5', '192.168.1.2', '8.8.8.8', '189.74.98.195',
      'localhost.evil.com', '127.0.0.1.evil.com', '127.0.0.256', '127.0.0', 'sub.localhost', '::ffff:10.0.0.1', '']) {
      expect(isLoopbackHost(h)).toBe(false)
    }
    expect(isLoopbackHost(null)).toBe(false)
    expect(isLoopbackHost(undefined)).toBe(false)
  })
})

describe('parseDatabaseUrl', () => {
  it('host va baza nomini ajratadi', () => {
    expect(parseDatabaseUrl(OK_ENV.DATABASE_URL)).toEqual({ host: 'localhost', db: 'avtohisob_staging', hasHostParam: false })
    expect(parseDatabaseUrl('postgres://u:p@127.0.0.1/db_staging')).toEqual({ host: '127.0.0.1', db: 'db_staging', hasHostParam: false })
  })

  it('parolda "@" va maxsus belgilar bo\'lsa ham host to\'g\'ri olinadi', () => {
    expect(parseDatabaseUrl('postgresql://u:p%40ss%3A@localhost:5432/x_staging')?.host).toBe('localhost')
    // kodlanmagan "@" — oxirgi "@" dan keyingisi host
    expect(parseDatabaseUrl('postgresql://u:p@ss@localhost:5432/x_staging')?.host).toBe('localhost')
    expect(parseDatabaseUrl('postgresql://u:p@ss@prod.example.com/x_staging')?.host).toBe('prod.example.com')
  })

  it('?host= parametrini belgilaydi', () => {
    expect(parseDatabaseUrl('postgresql://u:p@localhost/x_staging?host=prod.example.com')?.hasHostParam).toBe(true)
    expect(parseDatabaseUrl('postgresql://u:p@localhost/x_staging?hostaddr=1.2.3.4')?.hasHostParam).toBe(true)
  })

  it('postgres emas yoki buzuq bo\'lsa — null', () => {
    expect(parseDatabaseUrl('mysql://u:p@localhost/x_staging')).toBeNull()
    expect(parseDatabaseUrl('not a url')).toBeNull()
    expect(parseDatabaseUrl('')).toBeNull()
  })
})

describe('checkStagingDb', () => {
  it('uch shart bajarilsa — ok', () => {
    expect(checkStagingDb(OK_ENV)).toEqual({ ok: true, host: 'localhost', db: 'avtohisob_staging' })
    expect(checkStagingDb({ ...OK_ENV, DATABASE_URL: 'postgresql://u:p@127.0.0.1:5433/EKO_STAGING_2' }).ok).toBe(true)
  })

  it('EKO_STAGING yo\'q — rad', () => {
    const r = checkStagingDb({ DATABASE_URL: OK_ENV.DATABASE_URL })
    expect(r).toEqual({ ok: false, reason: "EKO_STAGING=1 o'rnatilmagan" })
  })

  it('DATABASE_URL yo\'q yoki o\'qilmaydi — rad', () => {
    expect(checkStagingDb({ EKO_STAGING: '1' }).ok).toBe(false)
    expect(checkStagingDb({ EKO_STAGING: '1', DATABASE_URL: 'abra kadabra' }).ok).toBe(false)
  })

  it('host mahalliy emas — rad (production URL)', () => {
    const r = checkStagingDb({ EKO_STAGING: '1', DATABASE_URL: 'postgresql://u:p@db.example.com:5432/avtohisob_staging' })
    expect(r.ok).toBe(false)
    expect(r.ok === false && r.reason).toContain('db.example.com')
  })

  it('baza nomida staging yo\'q — rad (mahalliy dev bazasiga tegib ketmasin)', () => {
    const r = checkStagingDb({ EKO_STAGING: '1', DATABASE_URL: 'postgresql://u:p@localhost:5432/avtohisob' })
    expect(r.ok).toBe(false)
  })

  it('?host= bilan boshqa serverga burib yuborish — rad', () => {
    const r = checkStagingDb({ EKO_STAGING: '1', DATABASE_URL: 'postgresql://u:p@localhost/x_staging?host=prod.example.com' })
    expect(r.ok).toBe(false)
  })

  it('xato matnida parol va ulanish satri YO\'Q', () => {
    const urls = [
      'postgresql://admin:SIRPAROL123@prod.example.com:5432/avtohisob',
      'postgresql://admin:SIRPAROL123@localhost:5432/avtohisob',
      'postgresql://admin:SIRPAROL123@localhost/x_staging?host=prod.example.com',
      'SIRPAROL123 buzuq',
    ]
    for (const DATABASE_URL of urls) {
      for (const env of [{ EKO_STAGING: '1', DATABASE_URL }, { DATABASE_URL }]) {
        const r = checkStagingDb(env)
        expect(r.ok).toBe(false)
        const text = r.ok === false ? r.reason : ''
        expect(text).not.toContain('SIRPAROL123')
        expect(text).not.toContain('postgresql://')
      }
    }
  })
})

describe('sensitiveEnvKeys / scrubSensitiveEnv', () => {
  const dirty = (): Record<string, string | undefined> => ({
    EKO_FIELD_BOT_TOKEN: 'a', EKO_AI_BOT_TOKEN: 'b', TELEGRAM_BOT_TOKEN: 'c', DRIVER_BOT_TOKEN: 'd',
    ESKIZ_EMAIL: 'e', ESKIZ_PASSWORD: 'f', OPS_ALERT_BOT_TOKEN: 'g', OPS_ALERT_CHAT_ID: 'h',
    SOLIQ_API_URL: 'i', SOLIQ_API_KEY: 'j', GEMINI_API_KEY: 'k', ANTHROPIC_API_KEY: 'l', EKO_AI_MODEL: 'm',
    JWT_SECRET: 'n', EKO_JWT_SECRET: 'o', WIALON_TOKEN: 'p',
    // qolishi kerak
    DATABASE_URL: 'postgresql://u:p@localhost/x_staging', EKO_STAGING: '1', PORT: '3101', NODE_ENV: 'development',
    CORS_ORIGIN: 'http://localhost:3000', PATH: 'C:\\Windows', USERPROFILE: 'C:\\Users\\x', TEMP: 'C:\\Temp',
    ProgramFiles: 'C:\\Program Files', COMPUTERNAME: 'PC',
  })

  it('integratsiya kalitlarini topadi, oddiy o\'zgaruvchilarni emas', () => {
    const keys = sensitiveEnvKeys(dirty())
    for (const k of ['EKO_FIELD_BOT_TOKEN', 'EKO_AI_BOT_TOKEN', 'TELEGRAM_BOT_TOKEN', 'DRIVER_BOT_TOKEN', 'ESKIZ_EMAIL',
      'ESKIZ_PASSWORD', 'OPS_ALERT_BOT_TOKEN', 'OPS_ALERT_CHAT_ID', 'SOLIQ_API_URL', 'SOLIQ_API_KEY', 'GEMINI_API_KEY',
      'ANTHROPIC_API_KEY', 'JWT_SECRET', 'EKO_JWT_SECRET', 'WIALON_TOKEN']) {
      expect(keys).toContain(k)
    }
    for (const k of ['DATABASE_URL', 'EKO_STAGING', 'PORT', 'NODE_ENV', 'CORS_ORIGIN', 'PATH', 'USERPROFILE', 'TEMP',
      'ProgramFiles', 'COMPUTERNAME']) {
      expect(keys).not.toContain(k)
    }
  })

  it('scrub: o\'chiradi va faqat SONINI qaytaradi', () => {
    const env = dirty()
    const before = sensitiveEnvKeys(env).length
    expect(scrubSensitiveEnv(env)).toBe(before)
    expect(sensitiveEnvKeys(env)).toEqual([])
    expect(env.DATABASE_URL).toBeDefined()
    expect(env.EKO_STAGING).toBe('1')
    expect(env.EKO_FIELD_BOT_TOKEN).toBeUndefined()
    expect(scrubSensitiveEnv(env)).toBe(0)
  })
})

describe('lockEnv', () => {
  it('begona kalit yozilmaydi, .env.staging kalitlari qayta yozilmaydi, oddiy kalitlar yoziladi', () => {
    const raw: Record<string, string | undefined> = { DATABASE_URL: 'staging-url', PORT: '3101' }
    const env = lockEnv(raw, ['DATABASE_URL'])
    env.TELEGRAM_BOT_TOKEN = 'haqiqiy-token'       // Prisma .env'dan qaytarib kiritmoqchi
    env.ESKIZ_PASSWORD = 'x'
    env.DATABASE_URL = 'boshqa-baza'               // override qilmoqchi
    env.SOMETHING_NEW = 'ok'
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined()
    expect(env.ESKIZ_PASSWORD).toBeUndefined()
    expect(env.DATABASE_URL).toBe('staging-url')
    expect(env.SOMETHING_NEW).toBe('ok')
    expect(raw.TELEGRAM_BOT_TOKEN).toBeUndefined()
  })
})
