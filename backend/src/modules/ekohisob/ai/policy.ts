// EkoHisob AI agent — RUXSAT SIYOSATI (yagona manba).
//
// Qoidalar:
//  - Faqat ro'yxatdagi (botga ulangan, faol) xodimlar.
//  - Inspektor (va admin) yozadi; boshliq (supervisor / "nazoratchi") FAQAT ko'radi.
//  - O'chirish, qarzni bekor qilish, tarif o'zgartirish funksiyasi UMUMAN YO'Q — ro'yxatda ham,
//    kodda ham. `FORBIDDEN_CAPABILITIES` testda tekshiriladi: bunday nomli vosita paydo bo'lsa test yiqiladi.
//  - Hudud cheklovi: agent hamma narsani foydalanuvchining O'Z tokeni bilan EkoHisob API orqali
//    qiladi, ya'ni ekoScope qoidasi o'zgarishsiz ishlaydi (bu yerda takrorlanmaydi).

export const AI_ROLES = ['admin', 'inspector', 'supervisor'] as const

export const READ_TOOLS = ['search_entities', 'list_debtors', 'list_districts'] as const
export const WRITE_TOOLS = ['propose_create_entity', 'propose_record_payment'] as const

export type ReadToolName = typeof READ_TOOLS[number]
export type WriteToolName = typeof WRITE_TOOLS[number]

/** Bu so'zlardan birini o'z ichiga olgan vosita nomi HECH QACHON bo'lmasligi kerak. */
export const FORBIDDEN_CAPABILITIES = [
  'delete', 'remove', 'cancel', 'void', 'reverse', 'undo', 'write_off', 'writeoff', 'forgive',
  'tariff', 'fee', 'price', 'update', 'edit', 'change', 'deactivate', 'blacklist',
] as const

export function isAiRole(role: string): boolean {
  return (AI_ROLES as readonly string[]).includes(role)
}

/** Yozish (tasdiqqa taklif) huquqi: boshliq — yo'q. */
export function canPropose(role: string): boolean {
  return role === 'admin' || role === 'inspector'
}

export function allowedToolNames(role: string): string[] {
  if (!isAiRole(role)) return []
  return canPropose(role) ? [...READ_TOOLS, ...WRITE_TOOLS] : [...READ_TOOLS]
}

export function isToolAllowed(role: string, name: string): boolean {
  return allowedToolNames(role).includes(name)
}
