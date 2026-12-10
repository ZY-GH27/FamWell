import { expect, type APIRequestContext, type Page } from '@playwright/test'
import type { components } from '../../src/types/api'

export const API = `${process.env.FAMWELL_E2E_API_ORIGIN ?? 'http://localhost:8000'}/api/v1`
export const PASSWORD = process.env.STAGE07_DEMO_PASSWORD ?? 'FamWell-Local-Demo-02!'
export const FAMILY_ID = '00000000-0000-4000-8000-000000000001'
export const WANG_FAMILY_ID = '00000000-0000-4000-8000-000000000030'
export const SUBJECT_ID = '00000000-0000-4000-8000-000000000002'
export const WANG_MEMBER_ID = '00000000-0000-4000-8000-000000000031'
export const WANG_USER_ID = '00000000-0000-4000-8000-000000000102'

export async function apiLogin(request: APIRequestContext, username: string) {
  const postLogin = () =>
    request.post(`${API}/auth/login`, {
      data: { username, password: PASSWORD },
    })
  let response = await postLogin()
  if (response.status() === 429) {
    // 真实服务按来源限制登录为 20 次/60 秒；测试只退避一次，不绕过限流。
    const retryAfter = Number(response.headers()['retry-after'])
    await new Promise((resolve) =>
      setTimeout(resolve, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 61_000),
    )
    response = await postLogin()
  }
  expect(response.status()).toBe(200)
  const body = await response.json()
  expect(body.code).toBe(0)
  return body.data.access_token as string
}

export async function resetDemo(request: APIRequestContext) {
  const token = await apiLogin(request, 'demo_admin')
  const response = await request.post(`${API}/demo/reset`, {
    data: { reset: true },
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(response.status()).toBe(200)
  expect((await response.json()).data.reset).toBe(true)
}

export async function loginPage(
  page: Page,
  username: string,
  familyId = FAMILY_ID,
): Promise<components['schemas']['Dashboard']> {
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  await page.getByLabel('登录账号', { exact: true }).fill(username)
  await page.getByLabel('登录口令', { exact: true }).fill(PASSWORD)
  const dashboardResponse = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === `/api/v1/families/${familyId}/dashboard` &&
      response.request().method() === 'GET',
    { timeout: 90_000 },
  )
  const submitLogin = () => {
    const responsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/auth/login' &&
        response.request().method() === 'POST',
      { timeout: 90_000 },
    )
    return page.getByRole('button', { name: '登录', exact: true }).click().then(() => responsePromise)
  }
  let loginResponse = await submitLogin()
  if (loginResponse.status() === 429) {
    const retryAfter = Number(loginResponse.headers()['retry-after'])
    await page.waitForTimeout(
      Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 61_000,
    )
    loginResponse = await submitLogin()
  }
  expect(loginResponse.status()).toBe(200)
  await expect(page).toHaveURL('/')
  const response = await dashboardResponse
  expect(response.status()).toBe(200)
  const envelope = await response.json()
  expect(envelope.code).toBe(0)
  expect(envelope._mock).toBeUndefined()
  await expect(page.locator('.dashboard-card')).toHaveCount(5)
  return envelope.data as components['schemas']['Dashboard']
}

export async function goTo(page: Page, name: '家庭首页' | '家庭成员' | '共享授权' | '健康档案') {
  const menu = page.getByRole('button', { name: '打开导航', exact: true })
  if (await menu.isVisible()) {
    await menu.click()
    await page.locator('.mobile-navigation').getByRole('link', { name, exact: true }).click()
    await expect(page.locator('.mobile-navigation')).toBeHidden()
  } else {
    await page.locator('.sidebar').getByRole('link', { name, exact: true }).click()
  }
}

export async function removeMember(page: Page, name: string) {
  const row = page.locator('.member-row').filter({ hasText: name })
  await row.getByRole('button', { name: /移除/ }).click()
  const responsePromise = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' &&
      new URL(response.url()).pathname.includes('/members/'),
  )
  await page.getByRole('button', { name: '确认移除', exact: true }).click()
  expect((await responsePromise).status()).toBe(200)
  await expect(row).toHaveCount(0)
}
