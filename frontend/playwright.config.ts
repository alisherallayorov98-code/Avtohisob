import { defineConfig } from '@playwright/test'

/**
 * EkoHisob E2E — FAQAT staging (anonimlashtirilgan nusxa) bazasiga qarshi, egasining kompyuterida.
 * CI'ga ULANMAGAN. Production manziliga yo'naltirish taqiqlanadi (helpers.assertLocalTarget).
 * Ishga tushirish: docs/ekohisob-staging.md
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? 'http://localhost:3000',
    // 'chrome' — kompyuterdagi Chrome (hech narsa yuklab olinmaydi); bo'sh qoldirilsa Playwright chromium'i
    channel: process.env.E2E_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
})
