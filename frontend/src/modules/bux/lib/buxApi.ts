import axios from 'axios'
import { refreshAccessToken } from '../../../lib/api'
import { currentCompanyId, resetCompany } from './company'

const baseURL = (import.meta.env.VITE_API_URL || 'http://localhost:3001/api')
  .replace(/\/api$/, '') + '/api/bux'

const buxApi = axios.create({ baseURL, timeout: 120000 })

buxApi.interceptors.request.use((config) => {
  // Avval asosiy AutoHisob token (admin soya-kirish), keyin o'z Buxgalteriya tokeni
  const mainToken = localStorage.getItem('accessToken')
  const buxToken = localStorage.getItem('bux_token')
  const token = mainToken || buxToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  const company = currentCompanyId()
  if (company) config.headers['X-Bux-Company'] = company
  ;(config as any)._usedMainToken = Boolean(mainToken) && token === mainToken
  return config
})

async function finalizeAuthFailure() {
  localStorage.removeItem('bux_token')
  try {
    const { useBuxAuthStore } = await import('../stores/buxAuthStore')
    useBuxAuthStore.getState().logout()
  } catch {}
  if (!window.location.pathname.startsWith('/bux/login')) window.location.href = '/bux/login'
}

buxApi.interceptors.response.use(
  (res) => res,
  async (error) => {
    const config = error.config
    const isLogin = String(config?.url || '').includes('/auth/login')
    // Tanlangan korxona o'chirilgan yoki boshqa hisobniki — asosiy korxonadan qayta boshlanadi
    if (error.response?.data?.code === 'COMPANY_NOT_FOUND') { resetCompany(); window.location.assign('/bux') }
    // Asosiy AutoHisob tokeni 1 soatda eskiradi — avval uni yangilab, so'rovni qaytaramiz
    if (error.response?.status === 401 && config && !isLogin && config._usedMainToken && !config._retriedRefresh) {
      config._retriedRefresh = true
      const fresh = await refreshAccessToken()
      if (fresh) {
        config.headers.Authorization = `Bearer ${fresh}`
        try { return await buxApi(config) } catch (e) { return Promise.reject(e) }
      }
    }
    if (error.response?.status === 401 && config && !isLogin && !config._retriedWithBuxToken) {
      const buxToken = localStorage.getItem('bux_token')
      if (config._usedMainToken && buxToken) {
        config._retriedWithBuxToken = true
        config.headers.Authorization = `Bearer ${buxToken}`
        try { return await buxApi(config) } catch (retryErr) { await finalizeAuthFailure(); return Promise.reject(retryErr) }
      }
      await finalizeAuthFailure()
    }
    return Promise.reject(error)
  },
)

/** Server xato matni (blob javobda ham) */
export async function errorText(err: unknown, fallback = 'Xatolik yuz berdi'): Promise<string> {
  const data = (err as any)?.response?.data
  if (data instanceof Blob) {
    try { const j = JSON.parse(await data.text()); return j.error || j.message || fallback } catch { return fallback }
  }
  return data?.error || data?.message || fallback
}
export const errMsg = (err: unknown, fallback = 'Xatolik yuz berdi'): string => {
  const d = (err as any)?.response?.data
  return d?.error || d?.message || fallback
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function downloadFile(path: string, fileName: string, params?: Record<string, string>) {
  const res = await buxApi.get(path, { params, responseType: 'blob' })
  const served = res.headers['x-file-name']
  saveBlob(res.data, served ? decodeURIComponent(served) : fileName)
}

export default buxApi
