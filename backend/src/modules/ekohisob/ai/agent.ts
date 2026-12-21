// EkoHisob AI agent — asosiy sikl: foydalanuvchi matni → model → vositalar → javob yoki taklif.
//
// Sikl hech qachon yozmaydi: propose_* faqat taklif qaytaradi. Taklif chiqqan zahoti sikl tugaydi
// (tasdiqlash — inspektorning tugmasi, ya'ni bu faylning tashqarisida).

import { describeProposal, ProposalDraft } from './proposals'
import { buildSystemPrompt } from './prompt'
import { runTool, toolsForRole } from './tools'
import type { AgentUser, ModelClient, ToolCall, ToolResult, Turn } from './types'
import { escHtml } from './text'

export const MAX_STEPS = 6
export const MAX_TOOL_CALLS_PER_STEP = 4
export const MAX_PROPOSALS_PER_TURN = 3
const MAX_TOOL_RESULT_CHARS = 8000

export interface AgentRunInput {
  model: ModelClient
  user: AgentUser
  api: import('./ekoApi').EkoApi
  text: string
  /** oldingi suhbat (faqat matnli user/assistant qadamlari) */
  history?: Turn[]
  now?: Date
}

export interface TraceItem { tool: string; args: Record<string, unknown>; isError: boolean }

export interface AgentRunResult {
  /** foydalanuvchiga matn (taklif bo'lsa — bo'sh bo'lishi mumkin) */
  reply: string
  proposals: ProposalDraft[]
  trace: TraceItem[]
  /** suhbat tarixiga qo'shiladigan qadamlar (faqat matn) */
  newTurns: Turn[]
  usage: { inputTokens: number; outputTokens: number }
  steps: number
}

export async function runAgent(input: AgentRunInput): Promise<AgentRunResult> {
  const now = input.now ?? new Date()
  const system = buildSystemPrompt(input.user, now)
  const tools = toolsForRole(input.user.role)
  const turns: Turn[] = [...(input.history ?? []), { kind: 'user', text: input.text }]
  const trace: TraceItem[] = []
  const proposals: ProposalDraft[] = []
  const usage = { inputTokens: 0, outputTokens: 0 }
  let reply = ''
  let steps = 0

  for (; steps < MAX_STEPS; ) {
    steps++
    const res = await input.model.chat({ system, turns, tools })
    usage.inputTokens += res.usage?.inputTokens ?? 0
    usage.outputTokens += res.usage?.outputTokens ?? 0

    if (res.stopReason === 'refused') {
      reply = "Bu so'rovga javob bera olmayman."
      break
    }
    if (res.toolCalls.length === 0) {
      reply = res.text.trim()
      if (!reply) reply = res.stopReason === 'max_tokens' ? "Javob uzun bo'lib ketdi, qisqaroq so'rang." : "Tushunmadim, qaytadan yozing."
      break
    }

    turns.push({ kind: 'assistant', text: res.text, toolCalls: res.toolCalls, raw: res.raw })
    const results: ToolResult[] = []
    const calls: ToolCall[] = res.toolCalls
    for (let i = 0; i < calls.length; i++) {
      const call = calls[i]
      if (i >= MAX_TOOL_CALLS_PER_STEP) {
        results.push({ id: call.id, name: call.name, content: JSON.stringify({ error: "Bir vaqtda juda ko'p so'rov." }), isError: true })
        continue
      }
      if (call.name.startsWith('propose_') && proposals.length >= MAX_PROPOSALS_PER_TURN) {
        results.push({ id: call.id, name: call.name, content: JSON.stringify({ error: "Bir xabarda 3 tadan ko'p yozuv taklif qilib bo'lmaydi." }), isError: true })
        continue
      }
      const out = await runTool({ user: input.user, api: input.api, now }, call)
      trace.push({ tool: call.name, args: call.args, isError: out.isError })
      if (out.proposal) proposals.push(out.proposal)
      results.push({
        id: call.id, name: call.name, isError: out.isError,
        content: out.content.length > MAX_TOOL_RESULT_CHARS ? out.content.slice(0, MAX_TOOL_RESULT_CHARS) : out.content,
      })
    }
    turns.push({ kind: 'toolResults', results })

    if (proposals.length > 0) break // taklif tayyor — tasdiqni foydalanuvchi beradi
  }

  if (!reply && proposals.length === 0) reply = "Tushunolmadim. Iltimos, qisqaroq va aniqroq yozing."

  const historyText = proposals.length > 0
    ? 'Tasdiqlash uchun tayyorladim: ' + proposals.map(p => describeProposal(p).title).join('; ')
    : reply
  return {
    reply,
    proposals,
    trace,
    newTurns: [{ kind: 'user', text: input.text }, { kind: 'assistant', text: historyText, toolCalls: [] }],
    usage,
    steps,
  }
}

/** Telegram (HTML) uchun tasdiq kartochkasi. */
export function proposalCardHtml(d: ProposalDraft): string {
  const c = describeProposal(d)
  const rows = c.lines.map(([k, v]) => `${escHtml(k)}: <b>${escHtml(v)}</b>`).join('\n')
  const warn = c.warnings.length ? '\n\n' + c.warnings.map(w => `⚠️ ${escHtml(w)}`).join('\n') : ''
  return `📝 <b>${escHtml(c.title)}</b>\n\n${rows}${warn}\n\nTo'g'rimi? Tasdiqlasangiz yozuv kiritiladi.`
}
