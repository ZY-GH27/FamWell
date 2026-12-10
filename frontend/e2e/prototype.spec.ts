import { expect, test } from '@playwright/test'
import { collectRuntimeFailures } from './helpers'

const navigationCases = [
  ['家庭成员', '家庭与成员管理'],
  ['健康档案', '成员健康档案'],
  ['体检报告', '体检报告'],
  ['用药管理', '药品与医嘱清单'],
  ['健康监测', '暂无访问权限'],
  ['复查随访', '暂无访问权限'],
  ['健康周报', '健康周报'],
  ['就诊资料包', '就诊资料包'],
  ['健康助手', 'Agent 助手'],
  ['技术视图', '多智能体技术视图'],
] as const

test('桌面首页、全部主导航与老人模式可用', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  await page.goto('/')
  await expect(page.getByText('张家（合成）', { exact: true })).toBeVisible()
  await expect(page.getByText('已授权成员', { exact: true })).toBeVisible()
  await expect(
    page.getByText('本系统为健康管理辅助工具，不能替代医生诊断和治疗。'),
  ).toBeVisible()

  for (const [label, heading] of navigationCases) {
    await page.getByRole('link', { name: label, exact: true }).click()
    await expect(
      page.locator('#main-content').getByRole('heading', { name: heading, exact: true }),
    ).toBeVisible()
  }

  await page.getByRole('button', { name: '安全说明' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: '知道了' }).click()
  await expect(page.getByRole('dialog')).not.toBeVisible()

  await page.getByRole('switch', { name: '老人模式' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-elder-mode', 'true')
  await page.reload()
  await expect(page.getByRole('switch', { name: '老人模式' })).toBeChecked()
  expect(failures).toEqual([])
})

test('移动端抽屉导航、家庭上下文与页面重排可用', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  await page.setViewportSize({ width: 375, height: 812 })
  await page.goto('/')
  await expect(page.getByRole('button', { name: '打开导航' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '当前家庭' })).toBeVisible()
  await expect(page.getByRole('combobox', { name: '当前成员' })).toBeVisible()
  await page.getByRole('button', { name: '打开导航' }).click()
  await page.getByRole('link', { name: '健康监测', exact: true }).click()
  await expect(
    page.locator('#main-content').getByRole('heading', { name: '暂无访问权限' }),
  ).toBeVisible()
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  ).toBe(true)
  expect(failures).toEqual([])
})

test('生产路由不包含状态画廊，未知页面可正常返回首页', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  await page.goto('/states')
  await expect(
    page.locator('#main-content').getByRole('heading', { name: '页面不存在' }),
  ).toBeVisible()
  await expect(page.getByText('合成组件预览')).toHaveCount(0)
  await page.getByRole('link', { name: '返回家庭首页' }).click()
  await expect(
    page.getByRole('heading', { name: '让每一份健康记录，都接续到下一步照护' }),
  ).toBeVisible()
  expect(failures).toEqual([])
})
