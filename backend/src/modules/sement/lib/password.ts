// Xodim paroli qoidasi (sof). Frontendda aynan shu qoida: modules/sement/lib/password.js
export const MIN_PASSWORD = 6

const COMMON = new Set(['123456', '1234567', '12345678', '123456789', '1234567890', '654321', '123123', '112233', 'qwerty', 'qwerty123', 'password', 'parol123'])

export function isWeakPassword(password: any, name = ''): boolean {
  const p = String(password ?? '').trim().toLowerCase()
  if (p.length < MIN_PASSWORD) return true
  if (/^(.)\1+$/.test(p) || COMMON.has(p)) return true
  return !!name && p === String(name).trim().toLowerCase()
}
