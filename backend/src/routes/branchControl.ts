// Filial nazorati (rahbar kabineti): filial rahbari/menejer — o'z filiali, admin — barcha filiallar.
import { Router } from 'express'
import { authenticate } from '../middleware/auth'
import { authorize } from '../middleware/rbac'
import { getControl, getControlReport } from '../controllers/branchControl'

const router = Router()
router.use(authenticate)
router.use(authorize('admin', 'super_admin', 'manager', 'branch_manager'))

router.get('/', getControl)
router.get('/report.xlsx', getControlReport)

export default router
