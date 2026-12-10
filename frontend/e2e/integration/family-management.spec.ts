import { expect, request as requestFactory, test } from '@playwright/test'
import { goTo, loginPage, removeMember, resetDemo, WANG_USER_ID } from './support'

test('真实家庭创建、成员新增编辑与移除、新家庭空状态和本人无档案', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const cleanup = await requestFactory.newContext()
  await resetDemo(cleanup)
  const runtimeErrors: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  try {
    await loginPage(page, 'zhangming')
    await goTo(page, '家庭成员')
    await expect(page.locator('.member-row')).toHaveCount(3)
    await page.getByRole('button', { name: '创建家庭' }).first().click()
    let dialog = page.getByRole('dialog', { name: '创建家庭' })
    await dialog.getByLabel('家庭名称', { exact: true }).fill('FE-02 合成验收家庭')
    const createFamilyResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/v1/families' &&
        response.request().method() === 'POST',
    )
    await dialog.getByRole('button', { name: '创建并进入家庭' }).click()
    expect((await createFamilyResponse).status()).toBe(201)
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.family-summary')).toContainText('FE-02 合成验收家庭')
    await expect(page.locator('.member-row')).toHaveCount(1)

    // 未关联账号的成员可记录为本人；邀请已有账号时才建立照护者关系。
    await page.getByRole('button', { name: '新增成员' }).first().click()
    dialog = page.getByRole('dialog', { name: '新增成员' })
    await dialog.getByLabel('成员姓名', { exact: true }).fill('合成家庭成员')
    await dialog.getByLabel('家庭关系', { exact: true }).fill('家人')
    const createMemberResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/members'),
    )
    await dialog.getByRole('button', { name: '添加成员' }).click()
    expect((await createMemberResponse).status()).toBe(201)
    await expect(dialog).toHaveCount(0)
    let memberRow = page.locator('.member-row').filter({ hasText: '合成家庭成员' })
    await expect(memberRow).toContainText('本人')
    await expect(memberRow).toContainText('未关联账号')
    await memberRow.getByRole('button', { name: '编辑' }).click()
    dialog = page.getByRole('dialog', { name: '编辑成员' })
    await dialog.getByLabel('成员姓名', { exact: true }).fill('合成成员已编辑')
    await dialog.getByLabel('家庭关系', { exact: true }).fill('妹妹')
    const patchResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname.endsWith('/members'),
    )
    await dialog.getByRole('button', { name: '保存修改' }).click()
    expect((await patchResponse).status()).toBe(200)
    await expect(dialog).toHaveCount(0)
    memberRow = page.locator('.member-row').filter({ hasText: '合成成员已编辑' })
    await expect(memberRow).toContainText('妹妹 · 本人')
    await removeMember(page, '合成成员已编辑')

    await page.getByRole('button', { name: '新增成员' }).first().click()
    dialog = page.getByRole('dialog', { name: '新增成员' })
    await dialog.getByLabel('成员姓名', { exact: true }).fill('合成受邀照护者')
    await dialog.getByLabel('家庭关系', { exact: true }).fill('照护者')
    await dialog.locator('.ant-select-selector').click()
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option[title="家庭照护者 · 接受共享授权"]').click()
    await dialog.getByRole('switch', { name: '邀请已有账号加入' }).click()
    await dialog.getByLabel('受邀账号的用户 ID', { exact: true }).fill(WANG_USER_ID)
    const inviteResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/members'),
    )
    await dialog.getByRole('button', { name: '添加成员' }).click()
    expect((await inviteResponse).status()).toBe(201)
    await expect(dialog).toHaveCount(0)
    memberRow = page.locator('.member-row').filter({ hasText: '合成受邀照护者' })
    await expect(memberRow).toContainText('家庭照护者')
    await expect(memberRow).toContainText('待接受邀请')
    await removeMember(page, '合成受邀照护者')
    await expect(page.locator('.member-row')).toHaveCount(1)

    await goTo(page, '家庭首页')
    await expect(page.locator('.dashboard-card')).toHaveCount(5)
    for (const title of ['今日暂无用药计划', '今日暂无监测记录', '暂无待复查事项', '当前无风险提醒', '暂无最近报告']) {
      await expect(page.getByRole('heading', { name: title })).toBeVisible()
    }

    await goTo(page, '健康档案')
    await expect(page.getByText('尚未建立私有基础档案', { exact: true })).toBeVisible()
    const createProfileResponse = page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname.endsWith('/profile'),
    )
    await page.getByRole('button', { name: '创建档案' }).click()
    expect((await createProfileResponse).status()).toBe(201)
    await expect(page.getByRole('button', { name: '保存档案' })).toBeVisible()
    for (const name of ['基础信息', '过敏史', '慢病史', '报告列表', '医嘱', '指标', '历史任务']) {
      await expect(page.getByRole('tab', { name })).toBeVisible()
    }
    await goTo(page, '家庭成员')
    await page.screenshot({ path: testInfo.outputPath('family-management-real.png'), fullPage: true })
    expect(runtimeErrors).toEqual([])
  } finally {
    await resetDemo(cleanup)
    await cleanup.dispose()
  }
})
