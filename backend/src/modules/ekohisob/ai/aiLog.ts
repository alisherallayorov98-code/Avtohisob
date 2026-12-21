// EkoHisob AI agent — jurnal: kim, qachon, nima yozdi (ASL MATN bilan) va taklif holati.
//
// Jadval: ekohisob_ai_logs. Ikki xil qator:
//   kind='message'  — inspektorning har bir xabari + agent javobi + ishlatilgan vositalar izi
//   kind='proposal' — tasdiqqa chiqqan yozuv; holati: pending → confirmed → executed | failed, yoki cancelled | expired
//
// Tasdiqlash ATOMIK: `claim` faqat 'pending' holatdagi, shu foydalanuvchiga tegishli, muddati o'tmagan
// taklifni 'confirmed' ga o'tkazadi (updateMany). Tugmani ikki marta bossa ham yozuv bir marta bajariladi.

import { randomUUID } from 'crypto'
import { prisma } from '../../../lib/prisma'
import type { ProposalDraft } from './proposals'

/** Taklif shu vaqtdan keyin eskiradi. */
export const PROPOSAL_TTL_MS = 15 * 60 * 1000

export type ProposalStatus = 'pending' | 'confirmed' | 'executed' | 'failed' | 'cancelled' | 'expired'

export interface Actor {
  orgId: string
  userId: string
  userName: string
  chatId: string
}

export interface MessageLogInput extends Actor {
  text: string
  reply: string
  model: string
  trace: unknown
  usage?: { inputTokens: number; outputTokens: number }
}

export interface ProposalRow {
  id: string
  orgId: string
  userId: string
  userName: string
  chatId: string | null
  originalText: string
  action: ProposalDraft['action']
  draft: ProposalDraft
  status: ProposalStatus
  createdAt: Date
}

export interface AiLogRepo {
  logMessage(e: MessageLogInput): Promise<void>
  createProposal(e: Actor & { originalText: string; draft: ProposalDraft; model: string }): Promise<{ id: string }>
  /** pending → confirmed (atomik). Yaroqsiz/eskirgan/begona bo'lsa null. */
  claim(id: string, userId: string, now?: Date): Promise<ProposalRow | null>
  /** pending → cancelled. */
  cancel(id: string, userId: string): Promise<boolean>
  finish(id: string, status: 'executed' | 'failed', result: Record<string, unknown>, resultId?: string): Promise<void>
}

// ── Prisma ──────────────────────────────────────────────────────────────────

function toRow(r: any): ProposalRow {
  return {
    id: r.id, orgId: r.orgId, userId: r.userId, userName: r.userName ?? '—', chatId: r.chatId ?? null,
    originalText: r.originalText, action: r.action, draft: r.payload as ProposalDraft,
    status: r.status, createdAt: r.createdAt,
  }
}

export class PrismaAiLogRepo implements AiLogRepo {
  private get db() { return (prisma as any).ekoHisobAiLog }

  /** Jurnal best-effort: xabar jurnali xatosi javobni buzmaydi. */
  async logMessage(e: MessageLogInput): Promise<void> {
    try {
      await this.db.create({
        data: {
          orgId: e.orgId, userId: e.userId, userName: e.userName, chatId: e.chatId,
          kind: 'message', originalText: e.text, reply: e.reply, model: e.model,
          payload: { trace: e.trace, usage: e.usage ?? null },
        },
      })
    } catch (err: any) {
      console.warn('[EkoAI] xabar jurnali yozilmadi:', err?.message ?? err)
    }
  }

  async createProposal(e: Actor & { originalText: string; draft: ProposalDraft; model: string }): Promise<{ id: string }> {
    const row = await this.db.create({
      data: {
        orgId: e.orgId, userId: e.userId, userName: e.userName, chatId: e.chatId,
        kind: 'proposal', originalText: e.originalText, action: e.draft.action,
        payload: e.draft as any, status: 'pending', model: e.model,
      },
      select: { id: true },
    })
    return { id: row.id }
  }

  async claim(id: string, userId: string, now: Date = new Date()): Promise<ProposalRow | null> {
    const since = new Date(now.getTime() - PROPOSAL_TTL_MS)
    const upd = await this.db.updateMany({
      where: { id, userId, kind: 'proposal', status: 'pending', createdAt: { gt: since } },
      data: { status: 'confirmed', decidedAt: now },
    })
    if (upd.count !== 1) {
      // Eskirgan bo'lsa belgilab qo'yamiz (jurnalda aniq ko'rinsin)
      await this.db.updateMany({
        where: { id, userId, kind: 'proposal', status: 'pending', createdAt: { lte: since } },
        data: { status: 'expired', decidedAt: now },
      }).catch(() => {})
      return null
    }
    const row = await this.db.findUnique({ where: { id } })
    return row ? toRow(row) : null
  }

  async cancel(id: string, userId: string): Promise<boolean> {
    const upd = await this.db.updateMany({
      where: { id, userId, kind: 'proposal', status: 'pending' },
      data: { status: 'cancelled', decidedAt: new Date() },
    })
    return upd.count === 1
  }

  async finish(id: string, status: 'executed' | 'failed', result: Record<string, unknown>, resultId?: string): Promise<void> {
    await this.db.update({ where: { id }, data: { status, result: result as any, resultId: resultId ?? null } })
  }
}

// ── Xotira (testlar va smoke uchun) ─────────────────────────────────────────

export class MemoryAiLogRepo implements AiLogRepo {
  messages: MessageLogInput[] = []
  proposals = new Map<string, ProposalRow & { result?: Record<string, unknown>; resultId?: string }>()

  constructor(private clock: () => Date = () => new Date()) {}

  async logMessage(e: MessageLogInput): Promise<void> { this.messages.push(e) }

  async createProposal(e: Actor & { originalText: string; draft: ProposalDraft; model: string }): Promise<{ id: string }> {
    const id = randomUUID()
    this.proposals.set(id, {
      id, orgId: e.orgId, userId: e.userId, userName: e.userName, chatId: e.chatId,
      originalText: e.originalText, action: e.draft.action, draft: e.draft, status: 'pending', createdAt: this.clock(),
    })
    return { id }
  }

  async claim(id: string, userId: string, now: Date = new Date()): Promise<ProposalRow | null> {
    const p = this.proposals.get(id)
    if (!p || p.userId !== userId || p.status !== 'pending') return null
    if (now.getTime() - p.createdAt.getTime() >= PROPOSAL_TTL_MS) { p.status = 'expired'; return null }
    p.status = 'confirmed'
    return { ...p }
  }

  async cancel(id: string, userId: string): Promise<boolean> {
    const p = this.proposals.get(id)
    if (!p || p.userId !== userId || p.status !== 'pending') return false
    p.status = 'cancelled'
    return true
  }

  async finish(id: string, status: 'executed' | 'failed', result: Record<string, unknown>, resultId?: string): Promise<void> {
    const p = this.proposals.get(id)
    if (p) { p.status = status; p.result = result; p.resultId = resultId }
  }
}
