// Buxgalteriya — rol → imkoniyat matritsasi (YAGONA manba; frontend ro'yxatni serverdan oladi).
// admin — hammasi; accountant (hisobchi) — ETTN bilan to'liq ishlaydi; viewer — faqat ko'radi.

export type BuxCapability =
  | 'ettn.view' | 'ettn.manage'
  | 'settings.manage' | 'users.manage'

export const BUX_ROLES = ['admin', 'accountant', 'viewer'] as const

const MATRIX: Record<string, BuxCapability[]> = {
  admin: ['ettn.view', 'ettn.manage', 'settings.manage', 'users.manage'],
  accountant: ['ettn.view', 'ettn.manage'],
  viewer: ['ettn.view'],
}

export function can(role: string | null | undefined, cap: BuxCapability): boolean {
  return Boolean(role && MATRIX[role]?.includes(cap))
}

export function capabilitiesFor(role: string | null | undefined): BuxCapability[] {
  return role ? [...(MATRIX[role] ?? [])] : []
}

export const ROLE_LABEL: Record<string, string> = { admin: 'Administrator', accountant: 'Hisobchi', viewer: "Ko'ruvchi" }
