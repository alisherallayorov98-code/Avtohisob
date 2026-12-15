// Buxgalteriya — umumiy yordamchilar (xato, sana, son).

import { Response } from 'express'

export class BuxError extends Error {
  statusCode: number
  constructor(message: string, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

/** BuxError → JSON javob; boshqa xato → next() ga */
export function handleBuxError(err: unknown, res: Response): boolean {
  if (err instanceof BuxError) {
    res.status(err.statusCode).json({ success: false, error: err.message })
    return true
  }
  return false
}

/** Bugungi O'zbekiston kuni 'YYYY-MM-DD' (UTC+5) */
export function uzToday(d: Date = new Date()): string {
  return new Date(d.getTime() + 5 * 3600_000).toISOString().slice(0, 10)
}

export const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

export const digitsOnly = (v: unknown): string => String(v ?? '').replace(/\D/g, '')

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
