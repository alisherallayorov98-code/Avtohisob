// Savdo — tovar harakati kartochkasi (pure): kirim, sotuv, ko'chirish, inventarizatsiya va ularning
// bekor qilinishi vaqt bo'yicha, har qadamdan keyingi qoldiq bilan. Kamomadni tekshirishda birinchi hisobot.
// Davr berilsa: boshlang'ich qoldiq = davrdan oldingi barcha harakatlar yig'indisi.

const r3 = (n: number): number => Math.round(n * 1000) / 1000

export type MovementType =
  | 'purchase' | 'purchase_cancel' | 'sale' | 'sale_cancel'
  | 'transfer_out' | 'transfer_in' | 'transfer_in_cancel' | 'transfer_back'
  | 'inventory'

export const MOVEMENT_LABEL: Record<MovementType, string> = {
  purchase: 'Kirim',
  purchase_cancel: 'Kirim bekor qilindi / tahrirlandi',
  sale: 'Sotuv',
  sale_cancel: 'Sotuv bekor qilindi',
  transfer_out: "Ko'chirish (chiqim)",
  transfer_in: "Ko'chirish (kirim)",
  transfer_in_cancel: "Ko'chirish bekor qilindi (qaytarildi)",
  transfer_back: "Ko'chirish bekor qilindi (qaytib keldi)",
  inventory: 'Inventarizatsiya farqi',
}

export interface MovementEvent {
  at: Date
  type: MovementType
  /** Ishorali miqdor: + kirdi, − chiqdi */
  qty: number
  doc: string
  warehouseId: string
  /** Frontend havola uchun (sotuv id va h.k.) */
  ref?: { kind: 'sale' | 'purchase_doc'; id: string } | null
  party?: string | null
}

export interface MovementRow extends MovementEvent { label: string; balance: number }

export function buildMovementCard(events: MovementEvent[], from?: Date | null, to?: Date | null) {
  const sorted = [...events].sort((a, b) => a.at.getTime() - b.at.getTime())
  let balance = 0
  let opening = 0
  let inQty = 0
  let outQty = 0
  const rows: MovementRow[] = []
  for (const e of sorted) {
    balance = r3(balance + e.qty)
    if (from && e.at < from) { opening = balance; continue }
    if (to && e.at > to) continue
    if (e.qty > 0) inQty += e.qty; else outQty += -e.qty
    rows.push({ ...e, label: MOVEMENT_LABEL[e.type], balance })
  }
  const closing = rows.length ? rows[rows.length - 1].balance : opening
  return { opening: r3(opening), inQty: r3(inQty), outQty: r3(outQty), closing: r3(closing), rows }
}
