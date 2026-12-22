// "Qarzdorlik yo'qligi to'g'risida ma'lumotnoma": berish (bitta / ommaviy), chop etish, QR tekshirish.

import { Request, Response, NextFunction } from 'express'
import QRCode from 'qrcode'
import { prisma } from '../../../lib/prisma'
import { EkoRequest } from '../middleware/ekoAuth'
import { canAccessEntity, entityScopeWhere, isEkoAdmin } from '../lib/ekoScope'
import { uzDate, uzMonth } from '../lib/dateFormat'
import { currentMonthUz, currentYearUz } from '../lib/uzt'
import { generateVerifyToken, isValidVerifyToken } from '../lib/receiptNumber'
import { withOrgLock } from '../lib/orgLock'
import { clearanceVerdict, ClearanceVerdict, lastDayOfMonth, previousMonth } from '../lib/clearance'
import { esc, PRINT_BASE_CSS } from '../lib/printDoc'
import { loadEntityDebts } from '../services/entityDebtLoader'
import { getRequisites, requisitesResolver } from '../services/requisites'
import { qrBaseUrl } from '../lib/qrBaseUrl'

/** Bir ommaviy chop etishda eng ko'pi bilan (brauzer ko'taradigan hajm) */
const BULK_MAX = 300

const ENTITY_SELECT = {
  id: true, name: true, stir: true, address: true, contractNumber: true,
  orgId: true, districtId: true, billingMode: true,
}

async function verdictsFor(entities: any[], orgId: string, confirmed: boolean) {
  const ids = entities.map(e => e.id)
  const debts = await loadEntityDebts(entities, orgId)
  const db = prisma as any
  const [charges, talons, payments] = await Promise.all(
    [db.ekoHisobCharge, db.ekoHisobTalon, db.ekoHisobPayment].map(t =>
      t.findMany({ where: { entityId: { in: ids } }, select: { entityId: true }, distinct: ['entityId'] })),
  )
  const withDocs = new Set<string>([...charges, ...talons, ...payments].map((r: any) => r.entityId))
  const currentMonth = currentMonthUz()
  return new Map<string, ClearanceVerdict>(entities.map(e => {
    const d = debts.get(e.id)!
    return [e.id, clearanceVerdict({
      billingMode: e.billingMode, totalDebt: d.totalDebt, unpaidMonths: d.unpaidMonths,
      currentMonth, hasDocuments: withDocs.has(e.id), confirmed,
    })]
  }))
}

/** Ma'lumotnomalarni yozadi. Shu davr uchun avval berilgan bo'lsa — o'sha qaytadi (raqam ko'paymaydi). */
async function issueCerts(orgId: string, userId: string, entities: any[]): Promise<any[]> {
  const throughMonth = previousMonth(currentMonthUz())
  return withOrgLock(orgId, 'clearance-cert', async (tx: any) => {
    const existing = await tx.ekoHisobClearanceCert.findMany({
      where: { orgId, throughMonth, entityId: { in: entities.map(e => e.id) } },
    })
    const byEntity = new Map<string, any>(existing.map((c: any) => [c.entityId, c]))
    const prefix = `MLM-${currentYearUz()}-`
    const last = await tx.ekoHisobClearanceCert.findFirst({
      where: { orgId, number: { startsWith: prefix } }, orderBy: { number: 'desc' }, select: { number: true },
    })
    let n = last ? Number(last.number.slice(prefix.length)) : 0
    const out: any[] = []
    for (const e of entities) {
      let cert = byEntity.get(e.id)
      if (!cert) {
        cert = await tx.ekoHisobClearanceCert.create({
          data: {
            orgId, entityId: e.id, number: `${prefix}${String(++n).padStart(5, '0')}`, throughMonth,
            entityName: e.name, entityStir: e.stir ?? null, issuedBy: userId, verifyToken: generateVerifyToken(),
          },
        })
      }
      out.push({ cert, entity: e })
    }
    return out
  })
}

function publicBaseUrl(): string {
  return qrBaseUrl(process.env.APP_PUBLIC_URL || process.env.FRONTEND_URL)
}

async function renderCerts(items: any[], orgId: string, note = ''): Promise<string> {
  const requisitesFor = await requisitesResolver(orgId)
  const pages = await Promise.all(items.map(async ({ cert, entity }) => {
    const s: any = requisitesFor(entity.districtId)
    const url = `${publicBaseUrl()}/ekohisob/malumotnoma/${cert.verifyToken}`
    const qr = await QRCode.toDataURL(url, { margin: 0, width: 220 })
    const req = [
      s.orgStir && `STIR ${s.orgStir}`, s.orgAddress, s.orgPhone && `tel. ${s.orgPhone}`,
      s.orgBankAccount && `h/r ${s.orgBankAccount}`, s.orgBankName, s.orgMfo && `MFO ${s.orgMfo}`,
    ].filter(Boolean).map(esc).join(', ')
    return `<div class="sheet">
  <div class="head"><div class="org">${esc(s.orgOfficialName ?? '—')}</div><div class="req">${req}</div></div>
  <div class="meta"><span>№ ${esc(cert.number)}</span><span>${uzDate(cert.issuedAt)}</span></div>
  <h1>MA'LUMOTNOMA</h1>
  <div class="sub">qarzdorlik yo'qligi to'g'risida</div>
  <p>Ushbu ma'lumotnoma quyidagi tashkilotga berildi: <b>${esc(entity.name)}</b>${entity.stir ? `, STIR ${esc(entity.stir)}` : ''}${entity.address ? `, manzili: ${esc(entity.address)}` : ''}.</p>
  <p><b>${uzDate(lastDayOfMonth(cert.throughMonth))}</b> holatiga (${esc(uzMonth(cert.throughMonth))} oyi yakuni bilan) tashkilotning
  maishiy chiqindi olib chiqish xizmati${entity.contractNumber ? ` (shartnoma: ${esc(entity.contractNumber)})` : ''} uchun
  <b>qarzdorligi mavjud emas</b>.</p>
  <p>Ma'lumotnoma talab qilingan joyga taqdim etish uchun berildi.</p>
  <div class="signs">
    <div><span>Rahbar</span><span class="line"></span><span>${esc(s.orgDirector ?? '')}</span></div>
    ${s.orgAccountant ? `<div><span>Bosh hisobchi</span><span class="line"></span><span>${esc(s.orgAccountant)}</span></div>` : ''}
    <div class="mo">M.O'.</div>
  </div>
  <div class="foot"><img src="${qr}" alt="QR"><div>Haqiqiyligini tekshirish: QR kodni skanerlang yoki<br>${esc(url)}</div></div>
</div>`
  }))
  return `<!doctype html>
<html lang="uz"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ma'lumotnoma</title>
<style>
  @page { size: A4; margin: 18mm; }
  ${PRINT_BASE_CSS}
  .btn, .noprint { max-width: 210mm; margin-left: auto; margin-right: auto; }
  .sheet { max-width: 210mm; padding: 18mm; font-size: 13pt; line-height: 1.6; margin-bottom: 6mm; }
  .head { text-align: center; border-bottom: 2.5px solid #000; padding-bottom: 3mm; }
  .org { font-size: 15pt; font-weight: 700; text-transform: uppercase; }
  .req { font-size: 9.5pt; line-height: 1.4; margin-top: 1mm; }
  .meta { display: flex; justify-content: space-between; margin: 5mm 0 12mm; font-weight: 700; }
  h1 { font-size: 18pt; text-align: center; margin: 0; letter-spacing: 1px; }
  .sub { text-align: center; margin-bottom: 9mm; }
  p { text-align: justify; text-indent: 12mm; margin: 0 0 3mm; }
  .signs { margin-top: 18mm; }
  .signs > div { display: flex; align-items: flex-end; gap: 4mm; margin-bottom: 8mm; }
  .signs span:first-child { width: 38mm; font-weight: 700; }
  .line { flex: 1; border-bottom: 1px solid #000; }
  .mo { font-weight: 700; padding-left: 42mm; }
  .foot { display: flex; gap: 4mm; align-items: center; margin-top: 14mm; font-size: 9pt; line-height: 1.4;
          word-break: break-all; }
  .foot img { width: 26mm; height: 26mm; }
  @media print { .sheet { break-after: page; margin: 0; } .sheet:last-child { break-after: auto; } }
</style></head><body>
<button class="btn" onclick="window.print()">Chop etish / PDF saqlash (${items.length})</button>
${note ? `<div class="noprint">${esc(note)}</div>` : ''}
${pages.join('\n')}
</body></html>`
}

/** POST /entities/:id/clearance { confirm? } → chop etiladigan HTML */
export async function issueClearance(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.ekoUser!
    const entity = await (prisma as any).ekoHisobLegalEntity.findUnique({ where: { id: req.params.id }, select: ENTITY_SELECT })
    if (!entity || entity.orgId !== user.orgId) { res.status(404).json({ success: false, error: 'Tashkilot topilmadi' }); return }
    if (!canAccessEntity(user, entity)) { res.status(403).json({ success: false, error: 'Ushbu tumanga kirish taqiqlangan' }); return }

    // Avtomatik tasdiqlab bo'lmaydigan holatni faqat admin tasdiqlaydi
    const confirmed = req.body?.confirm === true && isEkoAdmin(user)
    const v = (await verdictsFor([entity], user.orgId, confirmed)).get(entity.id)!
    if (v.ok === false) {
      if (v.reason === 'debt') {
        res.status(409).json({
          success: false, code: 'HAS_DEBT', data: { amount: v.amount, months: v.months },
          error: `Ma'lumotnoma berilmaydi: ${v.amount.toLocaleString('ru-RU')} so'm qarz bor`,
        })
        return
      }
      res.status(409).json({
        success: false, code: 'NEEDS_CONFIRM', data: { why: v.why },
        error: v.why === 'variable'
          ? "O'zgaruvchan rejimda qarz avtomatik hisoblanmaydi. Qarz yo'qligini admin tasdiqlashi kerak."
          : "Tashkilotda hisob ham, to'lov ham yo'q. Admin tasdiqlashi kerak.",
      })
      return
    }
    const items = await issueCerts(user.orgId, (user as any).id, [entity])
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.send(await renderCerts(items, user.orgId))
  } catch (err) { next(err) }
}

/** POST /entities/clearance/bulk (admin) — qarzi yo'q barcha faol tashkilotlar, har biri alohida varaqda */
export async function issueClearanceBulk(req: EkoRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = req.ekoUser!
    const all = await (prisma as any).ekoHisobLegalEntity.findMany({
      where: { ...entityScopeWhere(user), status: { in: ['active', 'blacklisted'] } },
      select: ENTITY_SELECT, orderBy: { name: 'asc' },
    })
    const verdicts = await verdictsFor(all, user.orgId, false)
    const eligible = all.filter((e: any) => verdicts.get(e.id)!.ok)
    if (!eligible.length) { res.status(404).json({ success: false, error: "Qarzi yo'q tashkilot topilmadi" }); return }
    const offset = Math.max(0, parseInt(String(req.body?.offset ?? 0), 10) || 0)
    const part = eligible.slice(offset, offset + BULK_MAX)
    if (!part.length) { res.status(404).json({ success: false, error: "Boshqa tashkilot qolmadi" }); return }
    const items = await issueCerts(user.orgId, (user as any).id, part)
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    res.setHeader('X-Total-Eligible', String(eligible.length))
    res.setHeader('Access-Control-Expose-Headers', 'X-Total-Eligible')
    res.send(await renderCerts(items, user.orgId,
      eligible.length > part.length ? `Jami ${eligible.length} ta, bu yerda ${offset + 1}–${offset + part.length}.` : ''))
  } catch (err) { next(err) }
}

/** GET /certificates/verify/:token — OCHIQ (rate-limit). Hujjat haqiqiyligi + HOZIRGI holat. */
export async function verifyClearance(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = String(req.params.token ?? '')
    const cert = isValidVerifyToken(token)
      ? await (prisma as any).ekoHisobClearanceCert.findUnique({ where: { verifyToken: token } })
      : null
    if (!cert) { res.json({ success: true, data: { valid: false } }); return }
    const entity = await (prisma as any).ekoHisobLegalEntity.findUnique({ where: { id: cert.entityId }, select: ENTITY_SELECT })
    // To'lov keyin bekor qilingan bo'lishi mumkin — o'sha davr bo'yicha qayta tekshiramiz
    let stillClear: boolean | null = null
    if (entity && entity.billingMode !== 'variable') {
      const d = (await loadEntityDebts([entity], cert.orgId)).get(entity.id)!
      stillClear = !d.unpaidMonths.some(m => m <= cert.throughMonth)
    }
    const s: any = await getRequisites(cert.orgId, entity?.districtId)
    res.json({
      success: true,
      data: {
        valid: true, number: cert.number, issuedAt: cert.issuedAt, asOf: lastDayOfMonth(cert.throughMonth),
        entityName: cert.entityName, entityStir: cert.entityStir, stillClear,
        issuerName: s.orgOfficialName ?? null, issuerPhone: s.orgPhone ?? s.contactPhone ?? null,
      },
    })
  } catch (err) { next(err) }
}
