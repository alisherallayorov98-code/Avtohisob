// Gemini mijozi (rasmiy @google/genai).

import type { GoogleGenAI } from '@google/genai'
import type { ModelClient, ModelRequest, ModelResponse, ToolCall, Turn } from '../types'

/** Neytral suhbat → Gemini contents. Sof funksiya (testlanadi). */
export function toGeminiContents(turns: Turn[]): any[] {
  const out: any[] = []
  for (const t of turns) {
    if (t.kind === 'user') {
      out.push({ role: 'user', parts: [{ text: t.text }] })
    } else if (t.kind === 'assistant') {
      if (t.raw) { out.push(t.raw); continue }
      const parts: any[] = []
      if (t.text) parts.push({ text: t.text })
      for (const c of t.toolCalls) parts.push({ functionCall: { id: c.id, name: c.name, args: c.args } })
      if (parts.length) out.push({ role: 'model', parts })
    } else {
      out.push({
        role: 'user',
        parts: t.results.map(r => ({
          functionResponse: {
            id: r.id, name: r.name,
            response: r.isError ? { error: r.content } : { output: r.content },
          },
        })),
      })
    }
  }
  return out
}

export class GeminiModel implements ModelClient {
  readonly name: string
  private ai: GoogleGenAI | null

  constructor(private apiKey: string, model: string, ai?: GoogleGenAI) {
    this.name = model
    this.ai = ai ?? null
  }

  /** SDK faqat birinchi so'rovda yuklanadi (@google/genai Node >=22 talab qiladi; bot o'chiq bo'lsa umuman yuklanmaydi). */
  private async client(): Promise<GoogleGenAI> {
    if (!this.ai) {
      const { GoogleGenAI: Ctor } = await import('@google/genai')
      this.ai = new Ctor({ apiKey: this.apiKey })
    }
    return this.ai
  }

  async chat(req: ModelRequest): Promise<ModelResponse> {
    const res: any = await (await this.client()).models.generateContent({
      model: this.name,
      contents: toGeminiContents(req.turns),
      config: {
        systemInstruction: req.system,
        maxOutputTokens: 4096,
        tools: [{
          functionDeclarations: req.tools.map(t => ({
            name: t.name, description: t.description, parametersJsonSchema: t.inputSchema,
          })),
        }],
      },
    })

    const cand = res.candidates?.[0]
    const parts: any[] = cand?.content?.parts ?? []
    const text = parts.filter(p => typeof p.text === 'string' && !p.thought).map(p => p.text).join('').trim()
    let n = 0
    const toolCalls: ToolCall[] = parts
      .filter(p => p.functionCall)
      .map(p => ({
        id: p.functionCall.id || `call_${++n}`,
        name: p.functionCall.name,
        args: (p.functionCall.args && typeof p.functionCall.args === 'object' ? p.functionCall.args : {}) as Record<string, unknown>,
      }))

    const fr = String(cand?.finishReason ?? '')
    const blocked = !cand && !!res.promptFeedback?.blockReason
    return {
      text, toolCalls,
      raw: cand?.content,
      usage: { inputTokens: res.usageMetadata?.promptTokenCount ?? 0, outputTokens: res.usageMetadata?.candidatesTokenCount ?? 0 },
      stopReason: blocked || fr === 'SAFETY' || fr === 'PROHIBITED_CONTENT' ? 'refused'
        : fr === 'MAX_TOKENS' ? 'max_tokens'
        : toolCalls.length ? 'tool_use' : fr === 'STOP' ? 'end' : 'other',
    }
  }
}
