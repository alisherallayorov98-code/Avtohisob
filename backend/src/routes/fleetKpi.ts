// AutoHisob KPI (mexanik + haydovchi). Rahbariyat — natijalar, xodim — faqat o'zi.
import { Router, Response, NextFunction } from 'express'
import { authenticate } from '../middleware/auth'
import { authorize } from '../middleware/rbac'
import { AuthRequest, successResponse } from '../types'
import {
  getScheme, updateIndicator, updateSettings, getResults, getMy, closePeriod, reopenPeriod,
} from '../controllers/fleetKpi'

type Handler = (req: AuthRequest) => Promise<unknown>
const wrap = (fn: Handler) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try { res.json(successResponse(await fn(req))) } catch (err) { next(err) }
}

const ADMIN = authorize('admin', 'super_admin')
const LEAD = authorize('admin', 'super_admin', 'manager', 'branch_manager')

const router = Router()
router.use(authenticate)

router.get('/my', wrap(req => getMy(req.user!, req.query.month)))
router.get('/results', LEAD, wrap(req => getResults(req.user!, req.query.month)))

router.get('/scheme', ADMIN, wrap(req => getScheme(req.user!)))
router.put('/indicators/:id', ADMIN, wrap(req => updateIndicator(req.user!, req.params.id, req.body)))
router.put('/settings', ADMIN, wrap(req => updateSettings(req.user!, req.body)))
router.post('/periods/:month/close', ADMIN, wrap(req => closePeriod(req.user!, req.params.month)))
router.post('/periods/:month/reopen', ADMIN, wrap(req => reopenPeriod(req.user!, req.params.month, req.body)))

export default router
