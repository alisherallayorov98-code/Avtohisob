import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import buxApi from '../lib/buxApi'
import { resetCompany } from '../lib/company'

export interface BuxUser {
  id: string
  email: string
  fullName: string
  role: 'admin' | 'accountant' | 'viewer'
  orgId: string
  capabilities?: string[]
  companyName?: string | null
}

interface BuxAuthState {
  user: BuxUser | null
  isAuthenticated: boolean
  isLoading: boolean
  login: (email: string, password: string) => Promise<void>
  refreshMe: () => Promise<void>
  logout: () => void
}

export const useBuxAuthStore = create<BuxAuthState>()(
  persist(
    (set) => ({
      user: null,
      isAuthenticated: false,
      isLoading: false,
      login: async (email, password) => {
        set({ isLoading: true })
        try {
          const res = await buxApi.post('/auth/login', { email, password })
          const { user, token } = res.data.data
          resetCompany()
          localStorage.setItem('bux_token', token)
          set({ user, isAuthenticated: true, isLoading: false })
        } catch (err) {
          set({ isLoading: false })
          throw err
        }
      },
      refreshMe: async () => {
        try {
          const res = await buxApi.get('/auth/me')
          set({ user: res.data.data })
        } catch { /* 401'ni buxApi o'zi hal qiladi */ }
      },
      logout: () => {
        localStorage.removeItem('bux_token')
        resetCompany()
        set({ user: null, isAuthenticated: false })
      },
    }),
    { name: 'bux-auth', partialize: (s) => ({ user: s.user, isAuthenticated: s.isAuthenticated }) },
  ),
)
