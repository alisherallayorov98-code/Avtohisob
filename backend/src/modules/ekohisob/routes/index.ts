import { Router } from 'express'
import multer from 'multer'
import { requireEkoAuth, requireEkoAdmin, requireEkoCanWrite } from '../middleware/ekoAuth'
import { authLimiter } from '../../../middleware/rateLimiter'

import { login, me, changePassword, logout } from '../controllers/auth'
import {
  listUsers, createUser, updateUser, assignDistricts, resetPassword, deactivateUser,
  listUserOptions,
} from '../controllers/users'
import {
  listDistricts, createDistrict, updateDistrict, listMahallasInDistrict,
} from '../controllers/districts'
import {
  listMahallas, createMahalla, updateMahalla, deleteMahalla,
} from '../controllers/mahallas'
import {
  listEntities, createEntity, getEntity, updateEntity, updateLocation, softDeleteEntity,
  exportEntitiesXlsx,
} from '../controllers/entities'
import { getEntityCard } from '../controllers/entityCard'
import { lookupSoliq, getSoliqStatus } from '../controllers/soliq'
import { findSimilarEntities } from '../controllers/entitySimilar'
import {
  getKpiScheme, updateKpiScheme, seedKpiIndicators, createKpiIndicator, updateKpiIndicator,
  deactivateKpiIndicator, getKpiResults, getMyKpi, exportKpiXlsx, setKpiEntry,
  createKpiAdjustment, deleteKpiAdjustment, closeKpiPeriod, reopenKpiPeriod,
} from '../controllers/kpi'
import {
  listPayments, recordPayment, deletePayment, getChargeStatus,
} from '../controllers/payments'
import {
  listBlacklist, addToBlacklist, updateBlacklist, removeFromBlacklist,
} from '../controllers/blacklist'
import {
  getDailyList, getMapData, getStats, getOnboardingStatus,
} from '../controllers/dashboard'
import {
  generateCharges, getEntityLedger, bulkSetBillingMode, recalcCharges,
} from '../controllers/charges'
import { listAuditLogs, getAuditSummary } from '../controllers/audit'
import { listTalons, createTalon, updateTalon, deleteTalon } from '../controllers/talons'
import { getReportsOverview, getDistrictMahallas } from '../controllers/reports'
import { getMonthlyReport } from '../controllers/reportsMonthly'
import { exportReportsXlsx, exportDebtorsXlsx, printReport } from '../controllers/reportsExport'
import { getInspectorReport, exportInspectorReportXlsx } from '../controllers/inspectorReport'
import { getDataHealth, getStoppedPaying, getDuplicates } from '../controllers/monitoring'
import {
  getInsights, dismissInsight, listDismissals, restoreDismissal, setVerdict, listVerdicts,
  getTasks, createTask, answerTask, closeTask, runTriageNow, listAssignees,
} from '../controllers/insights'
import { sendDebtReminder, getSmsStatus, listSmsLogs, getSmsEffectiveness, setSmsOptOut } from '../controllers/reminders'
import { listPlans, setPlan, deletePlan, getMyPlan } from '../controllers/plans'
import { tgWebAppAuth, tgAuthRateLimit } from '../controllers/tgAuth'
import { createVisit, listVisits, listBrokenPromises } from '../controllers/visits'
import { getServiceProof } from '../controllers/gpsProof'
import { generateLinkToken, getBotLinkStatus, unlinkBot } from '../controllers/botLink'
import { getReceipt, downloadInvoice } from '../controllers/receipts'
import {
  previewImport, confirmImport, downloadImportTemplate, listImportBatches, undoImportBatch,
} from '../controllers/entityImport'
import {
  printReceipt, verifyReceipt, verifyReceiptByToken, receiptVerifyLimiter,
} from '../controllers/receiptPrint'
import {
  getReconciliation, printReconciliation, downloadReconciliation, downloadReconciliationCsv,
} from '../controllers/reconciliation'
import {
  getSettings, updateSettings, previewSmsTemplate, getBlacklistSuggestions,
} from '../controllers/settings'
import { listDistrictRequisites, saveDistrictRequisites, deleteDistrictRequisites } from '../controllers/districtRequisites'
import { previewDebtReset, downloadDebtResetPlan, runDebtReset, listDebtResets, undoDebtReset } from '../controllers/debtReset'
import { getSystemStatus, getIntegrity, runIntegrity } from '../controllers/system'

import { issueClearance, issueClearanceBulk, verifyClearance } from '../controllers/clearance'
const router = Router()

// Excel import — fayl xotirada saqlanadi (diskka yozilmaydi), 10 MB gacha
const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
})

// ── Auth ──────────────────────────────────────────────────────────────────────
router.post('/auth/login', authLimiter, login) // brute-force himoya: 15 daqiqada 10 urinish
router.get('/auth/me', requireEkoAuth, me)
router.post('/auth/change-password', requireEkoAuth, changePassword) // eski parol bilan; mustChangePassword shu yo'lga ruxsat beradi
router.post('/auth/logout', requireEkoAuth, logout)                  // barcha sessiyalar bekor (tokenVersion++)

// ── Telegram Mini App (Web App) — initData orqali avtomatik kirish ─────────────
router.post('/tg/auth', tgAuthRateLimit, tgWebAppAuth) // IP bo'yicha 15 daqiqada 30 ta

// ── Users ─────────────────────────────────────────────────────────────────────
// Yengil ro'yxat (id + ism) — "kim kiritdi" filtri uchun, barcha kirganlarga.
// Qolgan /users/* marshrutlari faqat admin uchun (pastda).
router.get('/users/options', requireEkoAuth, listUserOptions)

const usersRouter = Router()
usersRouter.get('/', listUsers)
usersRouter.post('/', createUser)
usersRouter.put('/:id', updateUser)
usersRouter.put('/:id/districts', assignDistricts)
usersRouter.put('/:id/password', resetPassword)
usersRouter.delete('/:id', deactivateUser)
router.use('/users', requireEkoAuth, requireEkoAdmin, usersRouter)

// ── Districts ─────────────────────────────────────────────────────────────────
const districtsRouter = Router()
districtsRouter.get('/', listDistricts)
districtsRouter.post('/', requireEkoAdmin, createDistrict)
districtsRouter.put('/:id', requireEkoAdmin, updateDistrict)
districtsRouter.get('/:id/mahallas', listMahallasInDistrict)
router.use('/districts', requireEkoAuth, districtsRouter)

// ── Mahallas ──────────────────────────────────────────────────────────────────
const mahallasRouter = Router()
mahallasRouter.get('/', listMahallas)
mahallasRouter.post('/', requireEkoAdmin, createMahalla)
mahallasRouter.put('/:id', requireEkoAdmin, updateMahalla)
mahallasRouter.delete('/:id', requireEkoAdmin, deleteMahalla)
router.use('/mahallas', requireEkoAuth, mahallasRouter)

// ── Legal Entities ────────────────────────────────────────────────────────────
const entitiesRouter = Router()
entitiesRouter.get('/', listEntities)
// ':id' dan OLDIN — aks holda "export.xlsx" tashkilot id sifatida qabul qilinadi
entitiesRouter.get('/export.xlsx', exportEntitiesXlsx)
// ── Excel import (admin only) — ':id' marshrutlaridan OLDIN turishi shart,
//    aks holda "import" tashkilot id sifatida qabul qilinadi.
entitiesRouter.get('/import/template', requireEkoAdmin, downloadImportTemplate)
entitiesRouter.get('/import/batches', requireEkoAdmin, listImportBatches)
entitiesRouter.post('/import/batches/:id/undo', requireEkoAdmin, undoImportBatch)
entitiesRouter.post('/import/preview', requireEkoAdmin, importUpload.single('file'), previewImport)
entitiesRouter.post('/import/confirm', requireEkoAdmin, importUpload.single('file'), confirmImport)
// O'xshash (ehtimoliy takror) tashkilotlar — ogohlantirish uchun
entitiesRouter.post('/similar', requireEkoCanWrite, findSimilarEntities)
// Qarzdorlik yo'qligi to'g'risida ma'lumotnoma
entitiesRouter.post('/clearance/bulk', requireEkoAdmin, issueClearanceBulk)
entitiesRouter.post('/:id/clearance', requireEkoCanWrite, issueClearance)
entitiesRouter.post('/', requireEkoCanWrite, createEntity)
entitiesRouter.get('/:id', getEntity)
entitiesRouter.get('/:id/card', getEntityCard)
entitiesRouter.get('/:id/service-proof', getServiceProof)
entitiesRouter.get('/:id/invoice', downloadInvoice)
// Akt sverka (solishtirma dalolatnoma) — JSON, chop etiladigan hujjat, Excel
entitiesRouter.get('/:id/reconciliation', getReconciliation)
entitiesRouter.get('/:id/reconciliation/print', printReconciliation)
entitiesRouter.get('/:id/reconciliation.xlsx', downloadReconciliation)
entitiesRouter.get('/:id/reconciliation.csv', downloadReconciliationCsv)
entitiesRouter.put('/:id', requireEkoCanWrite, updateEntity)
entitiesRouter.put('/:id/location', requireEkoCanWrite, updateLocation)
entitiesRouter.patch('/:id/sms-optout', requireEkoCanWrite, setSmsOptOut) // mijoz SMS olishni rad etdi
entitiesRouter.delete('/:id', requireEkoCanWrite, softDeleteEntity)
router.use('/entities', requireEkoAuth, entitiesRouter)

// ── Payments ──────────────────────────────────────────────────────────────────
const paymentsRouter = Router()
paymentsRouter.get('/', listPayments)
paymentsRouter.get('/charge-status', getChargeStatus)
paymentsRouter.post('/', requireEkoCanWrite, recordPayment)
paymentsRouter.delete('/:id', requireEkoAdmin, deletePayment)
router.use('/payments', requireEkoAuth, paymentsRouter)

// ── Talons (talon asosida — kub × narx) ──────────────────────────────────────
const talonsRouter = Router()
talonsRouter.get('/', listTalons)
talonsRouter.post('/', requireEkoCanWrite, createTalon)
talonsRouter.patch('/:id', requireEkoCanWrite, updateTalon)
talonsRouter.delete('/:id', requireEkoCanWrite, deleteTalon)
router.use('/talons', requireEkoAuth, talonsRouter)

// ── Blacklist ─────────────────────────────────────────────────────────────────
const blacklistRouter = Router()
blacklistRouter.get('/', listBlacklist)
blacklistRouter.post('/', requireEkoCanWrite, addToBlacklist)
blacklistRouter.put('/:id', requireEkoCanWrite, updateBlacklist)
blacklistRouter.delete('/:id', requireEkoAdmin, removeFromBlacklist)
router.use('/blacklist', requireEkoAuth, blacklistRouter)

// ── Dashboard ─────────────────────────────────────────────────────────────────
const dashboardRouter = Router()
dashboardRouter.get('/daily', getDailyList)
dashboardRouter.get('/map', getMapData)
dashboardRouter.get('/stats', getStats)
dashboardRouter.get('/onboarding', getOnboardingStatus)
router.use('/dashboard', requireEkoAuth, dashboardRouter)

// ── Reports (hisobot va analitika) ────────────────────────────────────────────
const reportsRouter = Router()
reportsRouter.get('/overview', getReportsOverview)
// Oyma-oy jadval: har oy uchun kutilgan / yig'ilgan / foiz / qarz
reportsRouter.get('/monthly', getMonthlyReport)
reportsRouter.get('/export.xlsx', exportReportsXlsx)
// To'liq qarzdorlar reestri (qarz yoshi bo'yicha tartiblangan)
reportsRouter.get('/export/debtors', exportDebtorsXlsx)
reportsRouter.get('/print', printReport)
// Mahalla kesimi — tuman qatoriga bosilganda talab bo'yicha yuklanadi
reportsRouter.get('/district/:id/mahallas', getDistrictMahallas)
// Bitta inspektor bo'yicha batafsil hisobot.
// Huquq controllerda: admin — hammasi, boshliq — o'z tumanlari,
// inspektor — FAQAT o'zi (ochiq shaxsiy reyting qoidasi).
reportsRouter.get('/inspector/:id', getInspectorReport)
reportsRouter.get('/inspector/:id/export.xlsx', exportInspectorReportXlsx)
router.use('/reports', requireEkoAuth, reportsRouter)

// ── Nazorat (ma'lumot to'liqligi, to'lov xatti-harakati) ─────────────────────
// Talab bo'yicha hisoblanadi — cron va Telegram xabar yo'q.
const monitoringRouter = Router()
monitoringRouter.get('/data-health', getDataHealth)
monitoringRouter.get('/stopped-paying', getStoppedPaying)
monitoringRouter.get('/duplicates', getDuplicates)
router.use('/monitoring', requireEkoAuth, monitoringRouter)

// ── Robot yordamchi (tahlil savollari) ───────────────────────────────────────
// Ko'rish — hamma (rol va tuman doirasida, controller/servisda). Qaror — faqat admin.
// Inspektor faqat o'ziga berilgan topshiriqqa javob yozadi (egalik controllerda tekshiriladi).
const insightsRouter = Router()
insightsRouter.get('/', getInsights)
insightsRouter.get('/tasks', getTasks)
insightsRouter.post('/tasks/:id/answer', requireEkoCanWrite, answerTask)
insightsRouter.post('/tasks', requireEkoAdmin, createTask)
insightsRouter.post('/tasks/:id/close', requireEkoAdmin, closeTask)
insightsRouter.post('/tasks/:id/reopen', requireEkoAdmin, closeTask)
insightsRouter.get('/assignees', requireEkoAdmin, listAssignees)
insightsRouter.post('/dismiss', requireEkoAdmin, dismissInsight)
insightsRouter.get('/dismissals', requireEkoAdmin, listDismissals)
insightsRouter.delete('/dismissals/:id', requireEkoAdmin, restoreDismissal)
insightsRouter.post('/verdict', requireEkoAdmin, setVerdict)
insightsRouter.get('/verdicts', requireEkoAdmin, listVerdicts)
insightsRouter.post('/run-triage', requireEkoAdmin, runTriageNow)
router.use('/insights', requireEkoAuth, insightsRouter)

// ── Reminders (SMS eslatma — qarzdorga) ───────────────────────────────────────
const remindersRouter = Router()
remindersRouter.get('/status', getSmsStatus)
remindersRouter.get('/logs', listSmsLogs)
remindersRouter.get('/effectiveness', getSmsEffectiveness) // SMS'dan keyin 7 kun ichida to'lov ulushi
remindersRouter.post('/sms', requireEkoCanWrite, sendDebtReminder) // boshliq (nazoratchi) yubora olmaydi
router.use('/reminders', requireEkoAuth, remindersRouter)

// ── Plans (kunlik topshiriq — supervisor/admin inspektorga beradi) ────────────
const plansRouter = Router()
plansRouter.get('/my', getMyPlan)        // inspektor o'z plani
plansRouter.get('/', listPlans)          // supervisor/admin
plansRouter.post('/', setPlan)           // supervisor/admin (rol controllerda tekshiriladi)
plansRouter.delete('/:id', deletePlan)
router.use('/plans', requireEkoAuth, plansRouter)

// ── KPI (inspektor ko'rsatkichlari va bonus) ──────────────────────────────────
// Sozlash, natijalar jadvali, qo'lda qiymat/tuzatish, oyni yopish — FAQAT admin.
// Xodim `/kpi/my` orqali faqat o'z natijasini ko'radi (ochiq reyting yo'q).
const kpiRouter = Router()
kpiRouter.get('/my', getMyKpi)
kpiRouter.get('/scheme', requireEkoAdmin, getKpiScheme)
kpiRouter.put('/scheme', requireEkoAdmin, updateKpiScheme)
kpiRouter.post('/indicators/seed-defaults', requireEkoAdmin, seedKpiIndicators)
kpiRouter.post('/indicators', requireEkoAdmin, createKpiIndicator)
kpiRouter.put('/indicators/:id', requireEkoAdmin, updateKpiIndicator)
kpiRouter.delete('/indicators/:id', requireEkoAdmin, deactivateKpiIndicator)
kpiRouter.get('/results', requireEkoAdmin, getKpiResults)
kpiRouter.get('/export.xlsx', requireEkoAdmin, exportKpiXlsx)
kpiRouter.put('/entries', requireEkoAdmin, setKpiEntry)
kpiRouter.post('/adjustments', requireEkoAdmin, createKpiAdjustment)
kpiRouter.delete('/adjustments/:id', requireEkoAdmin, deleteKpiAdjustment)
kpiRouter.post('/periods/:month/close', requireEkoAdmin, closeKpiPeriod)
kpiRouter.post('/periods/:month/reopen', requireEkoAdmin, reopenKpiPeriod)
router.use('/kpi', requireEkoAuth, kpiRouter)

// ── Soliq (STIR bo'yicha korxona ma'lumoti) ───────────────────────────────────
router.get('/soliq/status', requireEkoAuth, getSoliqStatus)
router.get('/soliq/lookup', requireEkoAuth, requireEkoCanWrite, lookupSoliq)

// ── Receipts ──────────────────────────────────────────────────────────────────
// Tekshirish OCHIQ (QR kod shu yerga olib keladi) — ':id' dan OLDIN turishi shart.
// Shaxsiy ma'lumot bermaydi: faqat haqiqiylik, summa, davr; nom maskalanadi.
router.get('/certificates/verify/:token', receiptVerifyLimiter, verifyClearance)
router.get('/receipts/verify-token/:token', receiptVerifyLimiter, verifyReceiptByToken)
router.get('/receipts/verify/:number', receiptVerifyLimiter, verifyReceipt)
router.get('/receipts/:id', requireEkoAuth, getReceipt)
router.get('/receipts/:id/print', requireEkoAuth, printReceipt)

// ── Sozlamalar (avto-SMS, eskalatsiya) — faqat admin ──────────────────────────
// smsMonthlyLimit PUT'da QABUL QILINMAYDI: korxona o'z limitini oshira olmaydi.
const settingsRouter = Router()
settingsRouter.get('/', getSettings)
settingsRouter.put('/', updateSettings)
settingsRouter.get('/debt-reset/preview', previewDebtReset)
settingsRouter.get('/debt-reset/export.xlsx', downloadDebtResetPlan)
settingsRouter.get('/debt-reset', listDebtResets)
settingsRouter.post('/debt-reset', runDebtReset)
settingsRouter.post('/debt-reset/:id/undo', undoDebtReset)
settingsRouter.get('/district-requisites', listDistrictRequisites)
settingsRouter.put('/district-requisites/:districtId', saveDistrictRequisites)
settingsRouter.delete('/district-requisites/:districtId', deleteDistrictRequisites)
settingsRouter.post('/sms-preview', previewSmsTemplate)
settingsRouter.get('/blacklist-suggestions', getBlacklistSuggestions)
router.use('/settings', requireEkoAuth, requireEkoAdmin, settingsRouter)

// ── Tizim holati va pul yaxlitligi tekshiruvi — faqat admin ──────────────────
// status: sozlamalar (faqat mantiqiy qiymat), yetakchi jarayon, cron ishlari. integrity: o'z korxonasining
// oxirgi natijasi; run — 10 daqiqada bir marta, hech narsani o'zgartirmaydi.
const systemRouter = Router()
systemRouter.get('/status', getSystemStatus)
systemRouter.get('/integrity', getIntegrity)
systemRouter.post('/integrity/run', runIntegrity)
router.use('/system', requireEkoAuth, requireEkoAdmin, systemRouter)

// ── Bot linking ───────────────────────────────────────────────────────────────
router.post('/bot/link-token', requireEkoAuth, requireEkoAdmin, generateLinkToken)
router.get('/bot/link-status/:userId', requireEkoAuth, requireEkoAdmin, getBotLinkStatus)
router.delete('/bot/link/:userId', requireEkoAuth, requireEkoAdmin, unlinkBot)

// ── Charges (oylik hisob / qarz) ───────────────────────────────────────────────
const chargesRouter = Router()
chargesRouter.post('/generate', requireEkoAdmin, generateCharges)
// Bir martalik moslash: eski to'lov o'chirishlaridan qolgan noto'g'ri paidAmount'ni
// haqiqiy to'lovlardan qayta hisoblaydi. Admin + confirmPhrase talab qiladi.
chargesRouter.post('/recalc', requireEkoAdmin, recalcCharges)
chargesRouter.put('/bulk-billing-mode', requireEkoAdmin, bulkSetBillingMode)
chargesRouter.get('/entity/:id', getEntityLedger)
router.use('/charges', requireEkoAuth, chargesRouter)

// ── Tashrif qaydlari (to'lanmadi / va'da berdi / tashrif) ───────────────────────
// Yozish: admin va inspektor (boshliq yozmaydi). O'qish: hamma, tuman doirasi (ekoScope) bilan.
const visitsRouter = Router()
visitsRouter.get('/promises', listBrokenPromises) // ':id' emas — '/' dan oldin
visitsRouter.get('/', listVisits)
visitsRouter.post('/', requireEkoCanWrite, createVisit)
router.use('/visits', requireEkoAuth, visitsRouter)

// ── Audit jurnali (kim, qachon, nimani o'zgartirdi) — faqat admin ─────────────
const auditRouter = Router()
auditRouter.get('/', listAuditLogs)
auditRouter.get('/summary', getAuditSummary)
router.use('/audit', requireEkoAuth, requireEkoAdmin, auditRouter)

export default router
