// Buxgalteriya moduli — /api/bux. Hozircha bitta bo'lim: ETTN (avtomatik TTN).

import { Router } from 'express'
import multer from 'multer'
import { requireBuxAuth, requireBuxPermission } from '../middleware/buxAuth'
import { authLimiter } from '../../../middleware/rateLimiter'
import { login, me } from '../controllers/auth'
import { listUsers, createUser, updateUser } from '../controllers/users'
import { getSettings, saveSettings, testSoliqHandler, importDesktop } from '../controllers/settings'
import { listVehicles, createVehicle, updateVehicle, deleteVehicle, listFleetCandidates, importFromFleet } from '../controllers/vehicles'
import { listCustomers, saveCustomer, deleteCustomer, lookupCustomer, confirmCustomerAddress, autoFixCustomers } from '../controllers/customers'
import { voidDidoxTty } from '../controllers/ttyVoid'
import { listInvoices, listInvoiceIds, uploadInvoices, createInvoice, updateInvoice, setPackaging, setTons, setWritten, deleteInvoices } from '../controllers/invoices'
import {
  planEttn, generateEttn, listBatches, getBatch, downloadBatch, cancelBatch, getReport, exportReportXlsx, getDashboard,
} from '../controllers/ettn'
import { didoxCheck } from '../controllers/didoxCheck'
import { listTty, checkAllTty, retryTty, markTty, cancelTty, exportTty } from '../controllers/ttyControl'
import { analyzeTty, setTtyError } from '../controllers/ttyAnalysis'
import { reassignTty } from '../controllers/ttyReassign'
import { exportInvoiceTty } from '../controllers/invoiceTty'
import { listCompanies, createCompany, deleteCompany, listCompanyVehicles, attachVehicles } from '../controllers/companies'
import { elexStatus, createElexToken, revokeElexToken } from '../controllers/elex'

const router = Router()

// PDF/ZIP — xotirada; PDF, ZIP, Didox arxivi/Excel; bitta fayl 50 MB, bir yuklashda 100 tagacha
const pdfUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 100 } })
// Didox ro'yxati (xlsx/csv) yoki hujjatlar arxivi (zip, 228 TTY ~ 15 MB; nginx chegarasi 50 MB) — 10 tagacha fayl
const xlsxUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024, files: 10 } })
const jsonUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } })

const view = requireBuxPermission('ettn.view')
const manage = requireBuxPermission('ettn.manage')
const settingsPerm = requireBuxPermission('settings.manage')
const usersPerm = requireBuxPermission('users.manage')

// ── Auth ──
router.post('/auth/login', authLimiter, login)
router.get('/auth/me', requireBuxAuth, me)

router.use(requireBuxAuth)

// ── Korxonalar (joriysi — X-Bux-Company sarlavhasi) ──
router.get('/companies', view, listCompanies)
router.post('/companies', settingsPerm, createCompany)
router.delete('/companies/:id', settingsPerm, deleteCompany)

// ── Bosh sahifa ──
router.get('/dashboard', view, getDashboard)

// ── Fakturalar ──
router.get('/invoices', view, listInvoices)
router.get('/invoices/tty-export', view, exportInvoiceTty)
router.get('/invoices/ids', manage, listInvoiceIds)
router.post('/invoices/upload', manage, pdfUpload.array('files', 100), uploadInvoices)
router.post('/invoices', manage, createInvoice)
router.put('/invoices/:id', manage, updateInvoice)
router.patch('/invoices/:id/packaging', manage, setPackaging)
router.patch('/invoices/:id/tons', manage, setTons)
router.post('/invoices/written', manage, setWritten)
router.post('/invoices/delete', manage, deleteInvoices)
router.post('/invoices/:id/tty-void', manage, voidDidoxTty)

// ── ETTN ──
router.post('/ettn/plan', manage, planEttn)
router.post('/ettn/generate', manage, generateEttn)
router.get('/ettn/batches', view, listBatches)
router.get('/ettn/batches/:id', view, getBatch)
router.get('/ettn/batches/:id/download', view, downloadBatch)
router.post('/ettn/batches/:id/cancel', manage, cancelBatch)
router.post('/ettn/batches/:id/didox-check', manage, xlsxUpload.array('files', 10), didoxCheck)
// ── TTY nazorati (barcha fayllar bo'yicha Didox holati) ──
router.get('/tty', view, listTty)
router.get('/tty/export', view, exportTty)
router.post('/tty/didox-check', manage, xlsxUpload.array('files', 10), checkAllTty)
router.post('/tty/retry', manage, retryTty)
router.post('/tty/mark', manage, markTty)
router.post('/tty/cancel', manage, cancelTty)
router.get('/tty/analysis', view, analyzeTty)
router.post('/tty/error', manage, setTtyError)
router.post('/tty/reassign', manage, reassignTty)
router.get('/ettn/report', view, getReport)
router.get('/ettn/report/xlsx', view, exportReportXlsx)

// ── Mashinalar ──
router.get('/vehicles', view, listVehicles)
router.post('/vehicles', manage, createVehicle)
router.put('/vehicles/:id', manage, updateVehicle)
router.delete('/vehicles/:id', manage, deleteVehicle)
router.get('/vehicles/company', manage, listCompanyVehicles)
router.post('/vehicles/attach', manage, attachVehicles)
router.get('/vehicles/fleet', manage, listFleetCandidates)
router.post('/vehicles/import-fleet', manage, importFromFleet)

// ── Mijozlar ──
router.get('/customers', view, listCustomers)
router.post('/customers', manage, saveCustomer)
router.put('/customers/:id', manage, saveCustomer)
router.delete('/customers/:id', manage, deleteCustomer)
router.get('/customers/lookup/:tin', manage, lookupCustomer)
router.post('/customers/auto-fix', manage, autoFixCustomers)
router.post('/customers/:id/confirm-address', manage, confirmCustomerAddress)

// ── Sozlamalar ──
router.get('/settings', view, getSettings)
router.put('/settings', settingsPerm, saveSettings)
router.post('/settings/soliq-test', settingsPerm, testSoliqHandler)
router.post('/settings/import-desktop', settingsPerm, jsonUpload.single('file'), importDesktop)
router.get('/elex/status', view, elexStatus)
router.post('/elex/token', settingsPerm, createElexToken)
router.delete('/elex/token', settingsPerm, revokeElexToken)

// ── Xodimlar ──
router.get('/users', usersPerm, listUsers)
router.post('/users', usersPerm, createUser)
router.put('/users/:id', usersPerm, updateUser)

export default router
