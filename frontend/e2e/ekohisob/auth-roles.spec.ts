import { test, expect } from '@playwright/test'
import { uiLogin, assertLocalTarget, PASSWORD, type Role } from './helpers'

test.beforeAll(() => { assertLocalTarget(); if (!PASSWORD) throw new Error('E2E_EKO_PASSWORD kerak') })

const nav = (page: import('@playwright/test').Page, name: string) =>
  page.getByRole('link', { name, exact: true }).first()

for (const role of ['admin', 'inspector', 'supervisor'] as Role[]) {
  test(`kirish: ${role} — dashboard ochiladi, menyu roliga mos`, async ({ page }) => {
    await uiLogin(page, role)
    await expect(page).toHaveURL(/\/ekohisob\/dashboard/)
    await expect(nav(page, 'Tashkilotlar')).toBeVisible()
    // Faqat admin: Jurnal, Foydalanuvchilar, Sozlamalar
    for (const adminOnly of ['Jurnal', 'Foydalanuvchilar', 'Sozlamalar']) {
      if (role === 'admin') await expect(nav(page, adminOnly)).toBeVisible()
      else await expect(nav(page, adminOnly)).toHaveCount(0)
    }
    // KPI — boshliq (supervisor) ko'rmaydi
    if (role === 'supervisor') await expect(nav(page, 'KPI')).toHaveCount(0)
    else await expect(nav(page, 'KPI')).toBeVisible()
  })
}

test('noto\'g\'ri parol — kirmaydi', async ({ page }) => {
  await page.goto('/ekohisob/login')
  await page.getByLabel('Email yoki telefon').fill('yoq-foydalanuvchi@staging.local')
  await page.getByLabel('Parol', { exact: true }).fill('xato-parol-123')
  await page.getByRole('button', { name: 'Kirish' }).click()
  await expect(page).toHaveURL(/\/ekohisob\/login/)
})
