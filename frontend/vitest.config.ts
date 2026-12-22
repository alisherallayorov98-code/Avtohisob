import { defineConfig } from 'vitest/config'

// Faqat src ichidagi birlik testlar. `e2e/` — Playwright (alohida: `npm run e2e`), vitest unga tegmasin.
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
})
