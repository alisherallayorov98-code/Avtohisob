import { Fragment } from 'react'
import { Badge } from '../../ui'
import type { BadgeTone } from '../../ui'
import type { StatusLevel } from './systemTypes'

const LEVEL: Record<StatusLevel, { tone: BadgeTone; label: string }> = {
  ok: { tone: 'success', label: 'Yaxshi' },
  warn: { tone: 'warn', label: 'Diqqat' },
  bad: { tone: 'danger', label: 'Muammo' },
  idle: { tone: 'neutral', label: 'Kutilmoqda' },
}

/** Daraja belgisi: rang + SO'Z (faqat rangga tayanmaydi). `idle` yorlig'ini kontekst belgilaydi. */
export function LevelBadge({ level, idleLabel }: { level: StatusLevel; idleLabel?: string }) {
  const cfg = LEVEL[level]
  return <Badge tone={cfg.tone}>{level === 'idle' && idleLabel ? idleLabel : cfg.label}</Badge>
}

/**
 * "Nima qilish kerak" matni. Backtick ichidagi qismlar (`.env`, o'zgaruvchi nomi) kod ko'rinishida chiqadi.
 * Matn serverdan keladi va oddiy matn sifatida chiziladi (HTML sifatida emas).
 */
export function TodoText({ text }: { text: string }) {
  const parts = text.split('`')
  return (
    <p className="eko-text-sm text-eko-text-2 mt-1 leading-relaxed">
      <span className="font-medium text-eko-text">Nima qilish kerak: </span>
      {parts.map((p, i) => (
        <Fragment key={i}>
          {i % 2 === 1
            ? <code className="px-1 py-0.5 rounded-[var(--eko-radius-sm)] bg-eko-surface-2 eko-text-xs break-all">{p}</code>
            : p}
        </Fragment>
      ))}
    </p>
  )
}

/** Qiymat + (bo'lsa) "nima qilish kerak" — jadval katagi. */
export function ValueCell({ value, todo }: { value: string; todo: string | null }) {
  return (
    <div className="min-w-0">
      <p className="eko-text-base text-eko-text break-words">{value}</p>
      {todo && <TodoText text={todo} />}
    </div>
  )
}
