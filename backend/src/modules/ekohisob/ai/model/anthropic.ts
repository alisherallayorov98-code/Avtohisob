// Claude mijozi (rasmiy @anthropic-ai/sdk). Faqat tool-use: forced tool_choice ishlatilmaydi.

import type Anthropic from '@anthropic-ai/sdk'
import type { ModelClient, ModelRequest, ModelResponse, ToolCall, Turn } from '../types'

/** Neytral suhbat → Claude xabarlari. Sof funksiya (testlanadi). */
export function toAnthropicMessages(turns: Turn[]): any[] {
  const out: any[] = []
  for (const t of turns) {
    if (t.kind === 'user') {
      out.push({ role: 'user', content: t.text })
    } else if (t.kind === 'assistant') {
      if (t.raw) { out.push({ role: 'assistant', content: t.raw }); continue }
      const blocks: any[] = []
      if (t.text) blocks.push({ type: 'text', text: t.text })
      for (const c of t.toolCalls) blocks.push({ type: 'tool_use', id: c.id, name: c.name, input: c.args })
      if (blocks.length) out.push({ role: 'assistant', content: blocks })
    } else {
      out.push({
        role: 'user',
        content: t.results.map(r => ({
          type: 'tool_result', tool_use_id: r.id, content: r.content, ...(r.isError ? { is_error: true } : {}),
        })),
      })
    }
  }
  return out
}

export class AnthropicModel implements ModelClient {
  readonly name: string
  private sdk: Anthropic | null

  constructor(private apiKey: string, model: string, private effort = '', client?: Anthropic) {
    this.name = model
    this.sdk = client ?? null
  }

  /** SDK faqat birinchi so'rovda yuklanadi (bot o'chiq bo'lsa server ishga tushishiga ta'sir qilmaydi). */
  private async client(): Promise<Anthropic> {
    if (!this.sdk) {
      const { default: Ctor } = await import('@anthropic-ai/sdk')
      this.sdk = new Ctor({ apiKey: this.apiKey, timeout: 60_000, maxRetries: 2 })
    }
    return this.sdk
  }

  async chat(req: ModelRequest): Promise<ModelResponse> {
    const params: any = {
      model: this.name,
      max_tokens: 4096,
      system: req.system,
      messages: toAnthropicMessages(req.turns),
      tools: req.tools.map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema })),
    }
    if (this.effort) params.output_config = { effort: this.effort }
    const res: any = await (await this.client()).messages.create(params)

    const content: any[] = res.content ?? []
    const text = content.filter(b => b.type === 'text').map(b => b.text).join('\n').trim()
    const toolCalls: ToolCall[] = content
      .filter(b => b.type === 'tool_use')
      .map(b => ({ id: b.id, name: b.name, args: (b.input && typeof b.input === 'object' ? b.input : {}) as Record<string, unknown> }))

    const stop = String(res.stop_reason ?? '')
    return {
      text, toolCalls, raw: content,
      usage: { inputTokens: res.usage?.input_tokens ?? 0, outputTokens: res.usage?.output_tokens ?? 0 },
      stopReason: stop === 'refusal' ? 'refused' : stop === 'max_tokens' ? 'max_tokens'
        : stop === 'tool_use' ? 'tool_use' : stop === 'end_turn' ? 'end' : 'other',
    }
  }
}
