// Buxgalteriya — ELEX brauzer kengaytmasi uchun yo'l (/api/bux/connector).
// server.ts'da umumiy CORS'dan OLDIN ulanadi: so'rov chrome-extension:// manbasidan keladi,
// cookie ishlatilmaydi — kirish faqat X-Bux-Connector ulash kodi bilan.

import { Router } from 'express'
import express from 'express'
import cors from 'cors'
import rateLimit from 'express-rate-limit'
import { requireConnector, connectorPing, connectorKnown, connectorIngest } from '../controllers/elex'

const router = Router()

router.use(cors({
  origin: (origin, cb) => cb(null, !origin || origin.startsWith('chrome-extension://')),
  allowedHeaders: ['Content-Type', 'X-Bux-Connector'],
  methods: ['GET', 'POST'],
}))
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 600, standardHeaders: true, legacyHeaders: false, message: { success: false, error: "Juda ko'p so'rov" } }))
router.use(express.json({ limit: '8mb' }))

router.get('/ping', requireConnector, connectorPing)
router.post('/known', requireConnector, connectorKnown)
router.post('/ingest', requireConnector, connectorIngest)

export default router
