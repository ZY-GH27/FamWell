import { writeFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import {
  API,
  apiLogin,
  FAMILY_ID,
  loginPage,
  SUBJECT_ID,
  WANG_FAMILY_ID,
} from './support'

test('王家仅显示自身家庭，直接请求张家资源由真实接口拒绝', async ({ page, request }, testInfo) => {
  const runtimeErrors: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  await loginPage(page, 'wangliyuan', WANG_FAMILY_ID)
  await expect(page.locator('.scope-select').nth(0)).toContainText('王家')
  await expect(page.locator('.scope-select').nth(1)).toContainText('王丽媛')
  await expect(page.locator('.dashboard-card').nth(4)).toContainText('王家合成体检报告')
  await expect(page.locator('.dashboard-card').nth(4)).not.toContainText('张家合成体检报告')
  await expect(page.locator('.scope-select').nth(0)).not.toContainText('张家')

  const token = await apiLogin(request, 'wangliyuan')
  const checks = []
  for (const path of [
    `/families/${FAMILY_ID}/dashboard`,
    `/members/${SUBJECT_ID}/access`,
    `/members/${SUBJECT_ID}/profile`,
  ]) {
    const response = await request.get(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(response.status()).toBe(403)
    const envelope = await response.json()
    expect(envelope.code).toBe(20002)
    checks.push({ path, status: response.status(), code: envelope.code })
  }
  await writeFile(
    testInfo.outputPath('family-isolation.json'),
    JSON.stringify({ family: '王家', checks }, null, 2),
    'utf8',
  )
  await page.screenshot({ path: testInfo.outputPath('wang-isolation.png'), fullPage: true })
  expect(runtimeErrors).toEqual([])
})

test('登录错误明确反馈，修正账号密码后进入真实家庭首页', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('登录账号', { exact: true }).fill('zhangming')
  await page.getByLabel('登录口令', { exact: true }).fill('synthetic-wrong-password')
  const rejected = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/auth/login' &&
      response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '登录', exact: true }).click()
  expect((await rejected).status()).toBe(401)
  await expect(page.locator('.auth-page__error')).toBeVisible()
  await expect(page).toHaveURL('/login')
  await page.getByLabel('登录口令', { exact: true }).fill('FamWell-Local-Demo-02!')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expect(page.locator('.dashboard-card')).toHaveCount(5)
  await expect(page.locator('.scope-select').nth(1)).toContainText('张建国')
})
