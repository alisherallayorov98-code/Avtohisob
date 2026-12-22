// EkoHisob AI bot (Telegram) — inspektor o'zbekcha yozadi, agent mijoz/to'lovni TASDIQQA tayyorlaydi.
//
// ALOHIDA bot (EKO_AI_BOT_TOKEN), standart O'CHIQ (EKO_AI_ENABLED=false). Mantiq: modules/ekohisob/ai/*.
// Kim yozishi: faqat asosiy EkoHisob botiga (/start TOKEN) ulangan faol xodim. Telegram shaxsiy chat id'si
// bir foydalanuvchi uchun hamma botda bir xil, shuning uchun mavjud `ekohisob_bot_links` ishlatiladi.

import TelegramBot from 'node-telegram-bot-api'
import { prisma } from '../lib/prisma'
import { AiBotCore, BotReply, HELP_TEXT, Resolved } from '../modules/ekohisob/ai/botCore'
import { PrismaAiLogRepo } from '../modules/ekohisob/ai/aiLog'
import { HttpEkoApi, mintUserApiToken } from '../modules/ekohisob/ai/ekoApi'
import { EkoAiConfig, isAiEnabled, loadAiConfig } from '../modules/ekohisob/ai/config'
import { createModelClient } from '../modules/ekohisob/ai/model'
import { isAiRole } from '../modules/ekohisob/ai/policy'
import { synthesizeSpeech } from '../modules/ekohisob/ai/tts'
import { pollWhileLeader } from '../modules/ekohisob/services/leaderLease'
import { isEkoStaging } from '../modules/ekohisob/lib/stagingGuard'

const db = prisma as any
let bot: TelegramBot | null = null

function makeResolver(cfg: EkoAiConfig) {
  return async (chatId: string): Promise<Resolved> => {
    const link = await db.ekoHisobBotLink.findUnique({
      where: { chatId },
      include: { user: { include: { districts: { include: { district: { select: { id: true, name: true } } } } } } },
    })
    const u = link?.user
    if (!u) return { ok: false, reason: 'unlinked' }
    if (!u.isActive || u.isMirror) return { ok: false, reason: 'inactive' }
    if (!isAiRole(u.role)) return { ok: false, reason: 'role' }
    const districts = (u.districts ?? []).map((d: any) => ({ id: d.district.id, name: d.district.name }))
    const token = mintUserApiToken(u, districts.map((d: { id: string }) => d.id))
    return {
      ok: true,
      user: { id: u.id, fullName: u.fullName, role: u.role, orgId: u.orgId, districts },
      api: new HttpEkoApi(cfg.apiBaseUrl, token),
    }
  }
}

const keyboard = (id: string) => ({
  inline_keyboard: [[
    { text: '✅ Tasdiqlash', callback_data: `ai:ok:${id}` },
    { text: '❌ Bekor', callback_data: `ai:no:${id}` },
  ]],
})

export async function initEkoAiBot(): Promise<void> {
  if (isEkoStaging()) return // staging: AI-bot ham, tashqi model chaqiruvlari ham yo'q
  if (!isAiEnabled()) return // standart: o'chiq, hech narsa yozilmaydi
  const loaded = loadAiConfig()
  if (!loaded.ok) {
    console.warn(`[EkoAI] yoqilgan, lekin ishga tushmadi: ${loaded.error}`)
    return
  }
  const cfg = loaded.config

  try {
    // `polling: false` — polling FAQAT yetakchi jarayonda (pollWhileLeader, pastda): cluster'da bir nechta polling = 409.
    const b = new TelegramBot(cfg.botToken, { polling: false })
    const me = await b.getMe()
    bot = b
    console.log(`[EkoAI] bot ishga tushdi: @${me.username} (model: ${cfg.model}${cfg.ttsEnabled ? ', TTS yoqilgan' : ''})`)

    const core = new AiBotCore({
      repo: new PrismaAiLogRepo(),
      model: createModelClient(cfg),
      resolve: makeResolver(cfg),
    })

    let lastErr = 0
    b.on('polling_error', (e: any) => {
      if (Date.now() - lastErr > 60_000) { lastErr = Date.now(); console.error('[EkoAI] polling_error:', e?.code ?? '', e?.message ?? e) }
    })
    b.setMyCommands([
      { command: 'yordam', description: 'Yordam' },
      { command: 'yangi', description: 'Suhbatni boshidan boshlash' },
    ]).catch(() => {})

    const sendReply = async (chatId: string, r: BotReply) => {
      await b.sendMessage(chatId, r.html, { parse_mode: 'HTML', ...(r.proposalId ? { reply_markup: keyboard(r.proposalId) } : {}) } as any)
      if (cfg.ttsEnabled && r.speak) {
        try {
          const wav = await synthesizeSpeech(process.env.GEMINI_API_KEY || '', cfg.ttsModel, r.speak)
          if (wav) await b.sendDocument(chatId, wav, {}, { filename: 'javob.wav', contentType: 'audio/wav' })
        } catch (e: any) { console.warn('[EkoAI] TTS xatosi:', e?.message ?? e) }
      }
    }

    b.on('message', async (msg) => {
      try {
        if (msg.chat.type !== 'private') return // guruhlarda ishlamaydi
        const chatId = String(msg.chat.id)
        const text = msg.text?.trim()
        if (!text) {
          await b.sendMessage(chatId, 'Hozircha faqat matn qabul qilaman. Yozib yuboring.')
          return
        }
        if (text === '/start' || text === '/yordam' || text === '/help') {
          await b.sendMessage(chatId, HELP_TEXT, { parse_mode: 'HTML' })
          return
        }
        if (text === '/yangi') {
          core.resetHistory(chatId)
          await b.sendMessage(chatId, 'Suhbat boshidan boshlandi.')
          return
        }
        if (text.startsWith('/')) return
        b.sendChatAction(chatId, 'typing').catch(() => {})
        for (const r of await core.handleText(chatId, text)) await sendReply(chatId, r)
      } catch (e: any) {
        console.error('[EkoAI] xabar xatosi:', e?.message ?? e)
      }
    })

    b.on('callback_query', async (q) => {
      try {
        const chatId = q.message ? String(q.message.chat.id) : null
        if (!chatId || q.message?.chat.type !== 'private' || !q.data?.startsWith('ai:')) {
          await b.answerCallbackQuery(q.id).catch(() => {})
          return
        }
        await b.answerCallbackQuery(q.id).catch(() => {})
        const r = await core.handleCallback(chatId, q.data)
        // Tugmalarni olib tashlaymiz (qayta bosilmasin) va natijani ko'rsatamiz
        await b.editMessageReplyMarkup({ inline_keyboard: [] }, { chat_id: chatId, message_id: q.message!.message_id }).catch(() => {})
        await b.sendMessage(chatId, r.html, { parse_mode: 'HTML' })
      } catch (e: any) {
        console.error('[EkoAI] tugma xatosi:', e?.message ?? e)
      }
    })

    // Barcha handler'lar ulangach polling yetakchilikka bog'lanadi.
    pollWhileLeader(b, 'EkoAI')
  } catch (e: any) {
    console.error('[EkoAI] bot ishga tushmadi:', e?.message ?? e)
    bot = null
  }
}

export function getEkoAiBot(): TelegramBot | null { return bot }
