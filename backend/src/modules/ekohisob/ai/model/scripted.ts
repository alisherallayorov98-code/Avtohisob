// Soxta model — testlar va smoke uchun. Pulli API chaqirilmaydi.

import type { ModelClient, ModelRequest, ModelResponse } from '../types'

/** `script` — har chaqiruvda navbatdagi javob (yoki so'rovga qarab hisoblovchi funksiya). */
export class ScriptedModel implements ModelClient {
  readonly name = 'scripted'
  calls: ModelRequest[] = []
  private i = 0

  constructor(private script: (ModelResponse | ((req: ModelRequest, call: number) => ModelResponse))[]) {}

  async chat(req: ModelRequest): Promise<ModelResponse> {
    this.calls.push(req)
    const item = this.script[Math.min(this.i, this.script.length - 1)]
    this.i++
    return typeof item === 'function' ? item(req, this.i) : item
  }
}

export const say = (text: string): ModelResponse => ({ text, toolCalls: [], stopReason: 'end' })
export const callTool = (name: string, args: Record<string, unknown>, id = `t_${name}`): ModelResponse => ({
  text: '', toolCalls: [{ id, name, args }], stopReason: 'tool_use',
})
