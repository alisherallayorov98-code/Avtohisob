// Buxgalteriya — korxona bo'yicha navbat: bir vaqtda ikki marta bosilgan tugma yoki ikki oynadagi yuklash
// bir xil faktura/TTY'ni ikki marta yozmasin (PM2'dagi hamma jarayon uchun umumiy, tranzaksiya tugagach ochiladi).
import { prisma } from '../../../lib/prisma'

export function withOrgLock<T>(orgId: string, fn: (tx: any) => Promise<T>): Promise<T> {
  return prisma.$transaction(async (tx: any) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'bux:' + orgId}))`
    return fn(tx)
  }, { timeout: 60_000, maxWait: 20_000 })
}
