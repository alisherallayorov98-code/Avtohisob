// EKO_STAGING=1: SMS ham, Telegram ham tashqariga CHIQMASLIGI kafolati (kod darajasida).

jest.mock('node-telegram-bot-api', () => {
  const ctor = jest.fn()
  return { __esModule: true, default: ctor }
})

import TelegramBot from 'node-telegram-bot-api'
import { sendSms, isSmsConfigured } from './sms'
import { initEkoFieldBot, sendEkoMessage } from '../../../services/ekoFieldBot'
import { initEkoAiBot } from '../../../services/ekoAiBot'

const SAVED = { ...process.env }

function staging(on: boolean) {
  if (on) process.env.EKO_STAGING = '1'
  else delete process.env.EKO_STAGING
}

afterEach(() => {
  process.env = { ...SAVED }
  jest.restoreAllMocks()
})

describe('staging: SMS', () => {
  it('tashqariga so\'rov yubormaydi, muvaffaqiyatni simulyatsiya qiladi (providerMsgId = staging)', async () => {
    staging(true)
    delete process.env.ESKIZ_EMAIL // kalit yo'q bo'lsa ham gateway oqimi yursin
    const fetchSpy = jest.spyOn(globalThis, 'fetch')
    expect(isSmsConfigured()).toBe(true)
    const r = await sendSms('+998 90 123 45 67', 'salom')
    expect(r).toEqual({ ok: true, msgId: 'staging' })
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('noto\'g\'ri telefon staging\'da ham xato (production bilan bir xil)', async () => {
    staging(true)
    const r = await sendSms('123', 'salom')
    expect(r.ok).toBe(false)
    expect(r.errorType).toBe('permanent')
  })

  it('staging yo\'q — kalit bo\'lmasa sozlanmagan, simulyatsiya YO\'Q', async () => {
    staging(false)
    delete process.env.ESKIZ_EMAIL
    delete process.env.ESKIZ_PASSWORD
    expect(isSmsConfigured()).toBe(false)
    const fetchSpy = jest.spyOn(globalThis, 'fetch')
    const r = await sendSms('+998901234567', 'salom')
    expect(r.ok).toBe(false)
    expect(r.errorType).toBe('config')
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe('staging: Telegram', () => {
  it('dala-bot token bo\'lsa ham ishga tushmaydi', async () => {
    staging(true)
    process.env.EKO_FIELD_BOT_TOKEN = '123:ABC'
    jest.spyOn(console, 'warn').mockImplementation(() => {})
    await initEkoFieldBot()
    expect(TelegramBot).not.toHaveBeenCalled()
  })

  it('AI-bot yoqilgan bo\'lsa ham ishga tushmaydi', async () => {
    staging(true)
    process.env.EKO_AI_ENABLED = 'true'
    process.env.EKO_AI_BOT_TOKEN = '123:ABC'
    await initEkoAiBot()
    expect(TelegramBot).not.toHaveBeenCalled()
  })

  it('sendEkoMessage staging\'da false qaytaradi (jim)', async () => {
    staging(true)
    expect(await sendEkoMessage('123456', 'xabar')).toBe(false)
  })
})
