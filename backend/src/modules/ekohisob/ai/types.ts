// EkoHisob AI agent — umumiy turlar. Model-mustaqil: Claude va Gemini bir xil shaklga keltiriladi.

export interface ToolDef {
  name: string
  description: string
  /** JSON Schema (object) */
  inputSchema: Record<string, unknown>
}

export interface ToolCall {
  id: string
  name: string
  args: Record<string, unknown>
}

export interface ToolResult {
  id: string
  name: string
  content: string
  isError?: boolean
}

/** Suhbat qadamlari (provayderdan mustaqil). */
export type Turn =
  | { kind: 'user'; text: string }
  /** `raw` — shu provayderning o'z javob bloklari; tool-sikl ichida AYNAN qaytariladi (fikrlash imzolari uchun) */
  | { kind: 'assistant'; text: string; toolCalls: ToolCall[]; raw?: unknown }
  | { kind: 'toolResults'; results: ToolResult[] }

export interface ModelRequest {
  system: string
  turns: Turn[]
  tools: ToolDef[]
}

export interface ModelUsage {
  inputTokens: number
  outputTokens: number
}

export interface ModelResponse {
  text: string
  toolCalls: ToolCall[]
  raw?: unknown
  usage?: ModelUsage
  /** model xavfsizlik sababli rad etdi yoki javob kesildi */
  stopReason?: 'end' | 'tool_use' | 'max_tokens' | 'refused' | 'other'
}

export interface ModelClient {
  /** jurnal uchun: "claude-sonnet-5-5" */
  readonly name: string
  chat(req: ModelRequest): Promise<ModelResponse>
}

/** Agent ko'ra oladigan foydalanuvchi (rol va tumanlar — bazadan, tokendan emas). */
export interface AgentUser {
  id: string
  fullName: string
  role: string // admin | inspector | supervisor
  orgId: string
  districts: { id: string; name: string }[]
}
