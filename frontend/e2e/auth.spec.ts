import { expect, test } from '@playwright/test'
import { collectRuntimeFailures } from './helpers'

test('登录必填校验、Mock 合成会话与无权限页面可用', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: '登录与家庭授权' })).toBeVisible()
  await expect(page.getByText(/不代表真实鉴权/)).toBeVisible()
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByText('请输入登录账号')).toBeVisible()
  await expect(page.getByText('请输入登录口令')).toBeVisible()

  await page.getByRole('textbox', { name: '登录账号' }).fill('demo-zhang-son')
  await page.getByLabel('登录口令', { exact: true }).fill('synthetic-only-password')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('button', { name: '用户菜单' })).toContainText('张明')

  await page.goto('/403')
  await expect(page.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
  await page.getByRole('link', { name: '返回家庭首页' }).click()
  await expect(page).toHaveURL('/')
  expect(failures).toEqual([])
})
