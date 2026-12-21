import type { EkoAiConfig } from '../config'
import type { ModelClient } from '../types'
import { AnthropicModel } from './anthropic'
import { GeminiModel } from './gemini'

/** Sozlamadagi BITTA model nomiga qarab mos mijozni yaratadi. */
export function createModelClient(cfg: Pick<EkoAiConfig, 'provider' | 'model' | 'apiKey' | 'effort'>): ModelClient {
  return cfg.provider === 'anthropic'
    ? new AnthropicModel(cfg.apiKey, cfg.model, cfg.effort)
    : new GeminiModel(cfg.apiKey, cfg.model)
}
