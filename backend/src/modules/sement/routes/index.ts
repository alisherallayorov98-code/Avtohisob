// Sement moduli — /api/sement. Ish holati akkaunt bo'yicha Postgres'da (bitta JSON).
// Telegram bot / SMS bu versiyada YO'Q (ular har tashkilot uchun alohida token talab qiladi).

import express, { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { authLimiter } from '../../../middleware/rateLimiter'
import { requireSementAuth, requireSementAdmin, requireSementSuperadmin } from '../middleware/sementAuth'
import { login, me } from '../controllers/auth'
import { getState, putState, putStateFile, patchState, listAudit, health } from '../controllers/state'
import * as sa from '../controllers/superadmin'

const router = Router()

// Bir ofis = bitta IP, har xodim holatni tez-tez saqlaydi (~30/daq) — umumiy limiterdan alohida, kengroq
router.use(rateLimit({
  windowMs: 60 * 1000, max: 1200, standardHeaders: true, legacyHeaders: false,
  message: { ok: false, error: "Juda ko'p so'rov. Birozdan keyin urinib ko'ring." },
}))

router.get('/health', health)
router.post('/auth/login', authLimiter, login)

// Sayt egasi (AutoHisob super_admin)
router.get('/sa/me', requireSementSuperadmin, sa.saMe)
router.get('/sa/accounts', requireSementSuperadmin, sa.list)
router.post('/sa/accounts', requireSementSuperadmin, sa.create)
router.post('/sa/accounts/:acc/password', requireSementSuperadmin, sa.setPassword)
router.post('/sa/accounts/:acc/status', requireSementSuperadmin, sa.setStatus)
router.post('/sa/accounts/:acc/wipe', requireSementSuperadmin, sa.wipe)
router.post('/sa/accounts/:acc/delete', requireSementSuperadmin, sa.remove)
router.post('/sa/accounts/:acc/storage', requireSementSuperadmin, sa.storage)
router.get('/sa/accounts/:acc/backups', requireSementSuperadmin, sa.backups)

// Tashkilot xodimlari
router.get('/auth/me', requireSementAuth, me)
router.get('/state', requireSementAuth, getState)
router.put('/state', requireSementAuth, putState) // eski ochiq sahifalar va nusxadan tiklash
router.put('/state/file', requireSementAuth, requireSementAdmin, express.raw({ type: 'application/octet-stream', limit: '60mb' }), putStateFile)
router.patch('/state', requireSementAuth, patchState)
router.get('/audit', requireSementAuth, requireSementAdmin, listAudit)

export default router
