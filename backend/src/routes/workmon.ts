// Xodimlar faolligi — ikki router:
//  - agentRouter: ishxona kompyuteridagi agent (qurilma tokeni bilan, foydalanuvchi JWT'siz).
//    Umumiy /api limiteridan OLDIN ulanadi: ishxona kompyuterlari bitta IP'dan chiqadi va
//    daqiqalik yuborish xodimlarning oddiy sayt ishini cheklab qo'ymasligi kerak.
//  - adminRouter: faqat admin (hozircha hisobot faqat egaga).
import { Router, Response, NextFunction, Request } from 'express'
import rateLimit from 'express-rate-limit'
import { authenticate } from '../middleware/auth'
import { authorize } from '../middleware/rbac'
import { AuthRequest, successResponse } from '../types'
import { AppError } from '../middleware/errorHandler'
import { resolveOrgId } from '../lib/orgFilter'
import {
  agentRegister, agentDevice, agentConfigFor, agentIngest, agentStop, CONSENT_TEXT,
  listDevices, createDevice, updateDevice, newCode, revokeDevice, deleteDevice,
  loadSchedule, saveSchedule, overview, personDay, todayUz,
} from '../services/workmonService'

// ─── Agent ───────────────────────────────────────────────────────────────────

export const agentRouter = Router()

// Qurilma bo'yicha cheklov (token bo'lmasa — IP bo'yicha)
const agentLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: (req: Request) => String(req.headers.authorization ?? req.ip),
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: "Juda ko'p so'rov" },
})
const registerLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false })

type AgentHandler = (req: Request) => Promise<unknown>
const wrapA = (fn: AgentHandler) => async (req: Request, res: Response, next: NextFunction) => {
  try { res.json(successResponse(await fn(req))) } catch (err) { next(err) }
}

agentRouter.get('/consent', (_req, res) => { res.json(successResponse({ text: CONSENT_TEXT })) })
agentRouter.post('/register', registerLimiter, wrapA(req => agentRegister(req.body)))
agentRouter.get('/config', agentLimiter, wrapA(async req => agentConfigFor(await agentDevice(req.headers.authorization))))
agentRouter.post('/minutes', agentLimiter, wrapA(async req => agentIngest(await agentDevice(req.headers.authorization), req.body)))
agentRouter.post('/stop', agentLimiter, wrapA(async req => agentStop(await agentDevice(req.headers.authorization))))

// ─── Admin ───────────────────────────────────────────────────────────────────

export const adminRouter = Router()
adminRouter.use(authenticate)
adminRouter.use(authorize('admin', 'super_admin'))

type Handler = (req: AuthRequest, orgId: string) => Promise<unknown>
const wrap = (fn: Handler) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const orgId = await resolveOrgId(req.user!)
    if (!orgId) throw new AppError('Tashkilot aniqlanmadi', 400)
    res.json(successResponse(await fn(req, orgId)))
  } catch (err) { next(err) }
}
const dateOf = (req: AuthRequest) => (typeof req.query.date === 'string' && req.query.date ? req.query.date : todayUz())

adminRouter.get('/overview', wrap((req, orgId) => overview(orgId, dateOf(req))))
adminRouter.get('/people/:deviceId', wrap((req, orgId) => personDay(orgId, req.params.deviceId, dateOf(req))))

adminRouter.get('/devices', wrap((_req, orgId) => listDevices(orgId)))
adminRouter.post('/devices', wrap((req, orgId) => createDevice(orgId, req.user!.id, req.body)))
adminRouter.put('/devices/:id', wrap((req, orgId) => updateDevice(orgId, req.params.id, req.body)))
adminRouter.post('/devices/:id/code', wrap((req, orgId) => newCode(orgId, req.params.id)))
adminRouter.post('/devices/:id/revoke', wrap((req, orgId) => revokeDevice(orgId, req.params.id)))
adminRouter.delete('/devices/:id', wrap((req, orgId) => deleteDevice(orgId, req.params.id)))

adminRouter.get('/settings', wrap(async (_req, orgId) => ({ ...(await loadSchedule(orgId)), consentText: CONSENT_TEXT })))
adminRouter.put('/settings', wrap((req, orgId) => saveSchedule(orgId, req.body)))
