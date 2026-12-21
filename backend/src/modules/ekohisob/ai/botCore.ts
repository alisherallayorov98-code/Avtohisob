// EkoHisob AI bot — Telegram'dan MUSTAQIL yadro (testlanadi): xabar → agent → taklif kartochkasi;
// tugma → tasdiq/bekor → bajarish. Telegram ulanishi: services/ekoAiBot.ts.

import { MemCounter } from '../lib/memLimiter'
import { proposalCardHtml, runAgent } from './agent'
import { AiLogRepo } from './aiLog'
import type { EkoApi } from './ekoApi'
import { canPropose, isAiRole } from './policy'
import { executeProposal, explainApiError } from './proposals'
import type { AgentUser, ModelClient, Turn } from './types'
import { escHtml } from './text'

export type Resolved =
  | { ok: true; user: AgentUser; api: EkoApi }
  | { ok: false; reason: 'unlinked' | 'inactive' | 'role' }

export interface BotReply {
  html: string
  /** bor bo'lsa — [Tasdiqlash][Bekor] tugmalari shu id bilan */
  proposalId?: string
  /** ovozli javob uchun oddiy matn (ixtiyoriy) */
  speak?: string
}

export interface BotCoreDeps {
  repo: AiLogRepo
  model: ModelClient
  resolve(chatId: string): Promise<Resolved>
  now?: () => Date
}

export const MAX_TEXT_LEN = 1000
const HISTORY_MAX_TURNS = 12
const HISTORY_TTL_MS = 30 * 60 * 1000

export const MSG = {
  unlinked: "Siz ro'yxatda yo'qsiz. Avval asosiy EkoHisob botida /start TOKEN bilan hisobingizni ulang (token saytda: Foydalanuvchilar → Telegram).",
  inactive: 'Hisobingiz faol emas. Administrator bilan bog\'laning.',
  role: 'Sizning rolingiz bu botdan foydalana olmaydi.',
  tooLong: `Xabar juda uzun (${MAX_TEXT_LEN} belgigacha yozing).`,
  rate: "Juda ko'p xabar. Biroz kuting va qayta yozing.",
  aiDown: "Yordamchi hozir ishlamayapti. Birozdan so'ng urinib ko'ring yoki saytdan kiriting.",
  expired: "Bu taklif eskirgan yoki allaqachon bajarilgan. Iltimos, qaytadan yozing.",
  readOnly: "Boshliq (nazoratchi) faqat ko'radi — yozuv kirita olmaydi.",
}

export const HELP_TEXT = [
  '<b>EkoHisob yordamchisi</b>',
  "Oddiy o'zbekcha yozing, masalan:",
  "• <i>Baraka do'koni, oyiga 200 ming, noyabrni to'ladi</i>",
  "• <i>Yangi mijoz: Bahor MChJ, STIR 123456789, oyiga 150 ming</i>",
  "• <i>Eng katta qarzdorlar kimlar?</i>",
  "• <i>Baraka qancha qarz?</i>",
  '',
  "Yozuvni men o'zim kiritmayman: avval sizga ko'rsataman, <b>Tasdiqlash</b> tugmasini bossangiz kiritiladi.",
  "O'chirish, bekor qilish va tarif o'zgartirish — faqat saytda (admin).",
  '/yangi — suhbatni boshidan boshlash',
].join('\n')

export class AiBotCore {
  private histories = new Map<string, { turns: Turn[]; at: number }>()
  private chains = new Map<string, Promise<unknown>>()
  // Bir foydalanuvchi: soatiga 40 xabar (model xarajati va suiiste'molni cheklaydi)
  private limiter = new MemCounter({ windowMs: 60 * 60 * 1000, max: 40 })

  constructor(private deps: BotCoreDeps) {}

  private now(): Date { return this.deps.now ? this.deps.now() : new Date() }

  /** Bir chat uchun xabarlar KETMA-KET ishlanadi (tarix poygasiz). */
  serial<T>(chatId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(chatId) ?? Promise.resolve()
    const next = prev.catch(() => {}).then(fn)
    this.chains.set(chatId, next)
    next.finally(() => { if (this.chains.get(chatId) === next) this.chains.delete(chatId) }).catch(() => {})
    return next
  }

  resetHistory(chatId: string): void { this.histories.delete(chatId) }

  private history(chatId: string): Turn[] {
    const h = this.histories.get(chatId)
    if (!h || this.now().getTime() - h.at > HISTORY_TTL_MS) return []
    return h.turns
  }

  private pushHistory(chatId: string, turns: Turn[]): void {
    const merged = [...this.history(chatId), ...turns].slice(-HISTORY_MAX_TURNS)
    // tarix har doim "user" bilan boshlansin
    while (merged.length && merged[0].kind !== 'user') merged.shift()
    this.histories.set(chatId, { turns: merged, at: this.now().getTime() })
    if (this.histories.size > 2000) this.histories.delete(this.histories.keys().next().value as string)
  }

  async handleText(chatId: string, rawText: string): Promise<BotReply[]> {
    return this.serial(chatId, () => this.handleTextInner(chatId, rawText))
  }

  private async handleTextInner(chatId: string, rawText: string): Promise<BotReply[]> {
    const text = rawText.replace(/\s+/g, ' ').trim()
    if (!text) return []
    const who = await this.deps.resolve(chatId)
    if (!who.ok) return [{ html: escHtml(MSG[who.reason]) }]
    if (!isAiRole(who.user.role)) return [{ html: escHtml(MSG.role) }]
    if (text.length > MAX_TEXT_LEN) return [{ html: escHtml(MSG.tooLong) }]
    if (!this.limiter.hit(who.user.id)) return [{ html: escHtml(MSG.rate) }]

    let run
    try {
      run = await runAgent({
        model: this.deps.model, user: who.user, api: who.api, text,
        history: this.history(chatId), now: this.now(),
      })
    } catch (e: any) {
      console.error('[EkoAI] agent xatosi:', e?.message ?? e)
      await this.deps.repo.logMessage({
        orgId: who.user.orgId, userId: who.user.id, userName: who.user.fullName, chatId,
        text, reply: `[XATO] ${String(e?.message ?? e).slice(0, 300)}`, model: this.deps.model.name, trace: [],
      })
      return [{ html: escHtml(MSG.aiDown) }]
    }

    const out: BotReply[] = []
    const actor = { orgId: who.user.orgId, userId: who.user.id, userName: who.user.fullName, chatId }

    if (run.reply) out.push({ html: escHtml(run.reply), speak: run.reply })
    for (const draft of run.proposals) {
      try {
        const { id } = await this.deps.repo.createProposal({ ...actor, originalText: text, draft, model: this.deps.model.name })
        out.push({ html: proposalCardHtml(draft), proposalId: id })
      } catch (e: any) {
        console.error('[EkoAI] taklif saqlanmadi:', e?.message ?? e)
        out.push({ html: escHtml(MSG.aiDown) })
      }
    }

    await this.deps.repo.logMessage({
      ...actor, text, model: this.deps.model.name, usage: run.usage,
      reply: run.reply || (run.newTurns[1] as { text: string }).text,
      trace: run.trace,
    })
    this.pushHistory(chatId, run.newTurns)
    return out
  }

  /** Tugma: `ai:ok:<id>` yoki `ai:no:<id>`. */
  async handleCallback(chatId: string, data: string): Promise<BotReply> {
    return this.serial(chatId, () => this.handleCallbackInner(chatId, data))
  }

  private async handleCallbackInner(chatId: string, data: string): Promise<BotReply> {
    const m = /^ai:(ok|no):([0-9a-f-]{8,40})$/i.exec(data)
    if (!m) return { html: escHtml(MSG.expired) }
    const [, kind, id] = m

    const who = await this.deps.resolve(chatId)
    if (!who.ok) return { html: escHtml(MSG[who.reason]) }

    if (kind === 'no') {
      const done = await this.deps.repo.cancel(id, who.user.id)
      return { html: done ? '❌ Bekor qilindi. Hech narsa kiritilmadi.' : escHtml(MSG.expired) }
    }

    // Rol har safar qayta tekshiriladi (taklif yaratilgandan keyin o'zgargan bo'lishi mumkin)
    if (!canPropose(who.user.role)) return { html: escHtml(MSG.readOnly) }

    // Atomik: faqat shu foydalanuvchining, kutilayotgan, muddati o'tmagan taklifi — bir marta
    const row = await this.deps.repo.claim(id, who.user.id, this.now())
    if (!row) return { html: escHtml(MSG.expired) }

    try {
      const out = await executeProposal(who.api, row.id, row.draft)
      await this.deps.repo.finish(row.id, 'executed', out.result, out.resultId)
      this.pushHistory(chatId, [{ kind: 'assistant', text: `Tasdiqlandi va kiritildi. ${out.lines.join(' ')}`, toolCalls: [] }])
      return { html: '✅ <b>Kiritildi</b>\n' + out.lines.map(escHtml).join('\n') }
    } catch (e: any) {
      const reason = explainApiError(e)
      await this.deps.repo.finish(row.id, 'failed', { error: reason, status: e?.status ?? null, code: e?.code ?? null })
      return { html: `⚠️ <b>Kiritilmadi</b>\n${escHtml(reason)}` }
    }
  }
}
