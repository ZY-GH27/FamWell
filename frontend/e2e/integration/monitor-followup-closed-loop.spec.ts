import { readFile, writeFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { API, apiLogin, FAMILY_ID, loginPage, resetDemo, SUBJECT_ID } from './support'
import type { components } from '../../src/types/api'

async function navigate(page: Page, href: string) {
  const link = page.locator(`.sidebar a[href="${href}"], .app-content a[href="${href}"]`).first()
  await link.click()
  await expect(page).toHaveURL(new RegExp(`${href}(?:\\?.*)?$`))
}

test('FE-05 真实闭环：模拟异常血压→提醒→随访→周报→资料包→照护者可见', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  const runtimeErrors: string[] = []
  const downloadUrls: string[] = []
  page.on('pageerror', (error) => runtimeErrors.push(error.message))
  page.on('request', (request) => {
    if (request.url().includes('/visit-packages/') && request.url().includes('/download')) {
      downloadUrls.push(request.url())
    }
  })

  await resetDemo(request)
  const token = await apiLogin(request, 'zhangjianguo')
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  const plan = await request.post(`${API}/chronic-plans`, {
    headers: { Authorization: `Bearer ${token}` },
    data: {
      family_id: FAMILY_ID,
      member_id: SUBJECT_ID,
      condition_name: 'FE-05 合成闭环管理',
      start_date: today,
      review_date: today,
      doctor_goal: [{ metric_type: 'blood_pressure_systolic', target_value: 130, unit: 'mmHg', source: 'doctor_instruction' }],
    },
  })
  expect(plan.status()).toBe(201)

  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/metrics')
  await navigate(page, '/metrics/entry')
  await page.getByRole('tab', { name: '模拟设备预览' }).click()
  await page.locator('.simulation-controls .ant-select').click()
  await page.locator('.ant-select-item-option-content').getByText('持续偏高', { exact: true }).click()
  const simulationResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/v1/metrics/simulation' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '生成预览', exact: true }).click()
  const simulation = await simulationResponse
  expect(simulation.status()).toBe(200)
  const simulatedRows = (await simulation.json()).data.measurements as components['schemas']['MetricCreateRequest'][]
  await expect(page.locator('.simulation-preview')).toBeVisible()
  await expect(page.locator('.simulation-preview')).toContainText('模拟设备数据')
  const measurementCount = await page.locator('.simulation-preview li').count()
  expect(measurementCount).toBeGreaterThan(0)

  await page.getByRole('button', { name: '确认逐条入库', exact: true }).click()
  await expect(page.getByRole('button', { name: '确认逐条入库', exact: true })).toBeEnabled({ timeout: 60_000 })
  await expect(page.locator('.submission-item')).toHaveCount(measurementCount)
  await expect(page.locator('.submission-item--saving, .submission-item--waiting')).toHaveCount(0)
  await expect(page.locator('.submission-item--rejected, .submission-item--uncertain')).toHaveCount(0)
  await expect(page.getByRole('alertdialog')).toHaveCount(0)

  await navigate(page, '/metrics/trends')
  await page.locator('.trend-toolbar .ant-select').click()
  const trendResponse = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === '/api/v1/metrics/trends' && url.searchParams.get('type') === 'blood_pressure_systolic'
  })
  await page.locator('.ant-select-item-option-content').getByText('收缩压', { exact: true }).click()
  expect((await trendResponse).status()).toBe(200)
  await expect(page.locator('.trend-group')).toHaveCount(1)
  await expect(page.locator('.trend-group')).toContainText('模拟设备')
  await expect(page.locator('.trend-group')).toContainText('范围')
  await page.locator('.trend-source-records summary').click()
  await expect(page.locator('.trend-source-records tbody tr')).toHaveCount(4)

  await navigate(page, '/metrics/abnormal')
  await expect(page.locator('.care-table tbody tr.ant-table-row').first()).toBeVisible()
  await expect(page.getByText('建议尽快就医', { exact: true }).first()).toBeVisible()

  await navigate(page, '/follow-ups')
  await expect(page.getByText('FE-05 合成闭环管理', { exact: true })).toBeVisible()
  await expect(page.getByText('目标值来自医生医嘱', { exact: true }).first()).toBeVisible()
  await navigate(page, '/follow-ups/tasks')
  const abnormalTask = page.locator('.followup-task').filter({ hasText: '监测持续异常：咨询医生并按计划复查' })
  await expect(abnormalTask).toBeVisible()
  await abnormalTask.getByRole('button', { name: '确认为待复查', exact: true }).click()
  await expect(abnormalTask.getByRole('link', { name: '填写问卷', exact: true })).toBeVisible()
  await abnormalTask.getByRole('link', { name: '填写问卷', exact: true }).click()
  await expect(page).toHaveURL(/\/follow-ups\/questionnaire\?follow_up_id=/)
  await page.getByText('是，已按计划监测', { exact: true }).click()
  await page.getByText('是，已安排', { exact: true }).click()
  await page.getByLabel('准备咨询医生的问题（每行一条）').fill('持续异常血压复查需要准备哪些资料？')
  await page.getByRole('button', { name: '提交随访问卷', exact: true }).click()
  await expect(page.getByRole('article', { name: '随访摘要' })).toBeVisible()
  await expect(page.getByText('需要人工复核', { exact: true })).toBeVisible()

  const weeklyResponse = page.waitForResponse((response) =>
    new URL(response.url()).pathname === '/api/v1/reports/weekly',
  )
  await navigate(page, '/weekly')
  const weekly = await weeklyResponse
  expect(weekly.status()).toBe(200)
  const week = new URL(weekly.url()).searchParams.get('week')
  expect(week).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  const weekStart = Date.parse(`${week}T00:00:00+08:00`)
  const weekEnd = weekStart + 7 * 86_400_000
  // The seven-day simulation can overlap two calendar weeks.
  const weeklySourceCount = simulatedRows.filter((row) =>
    row.type === 'blood_pressure_systolic' && Date.parse(row.measured_at) >= weekStart && Date.parse(row.measured_at) < weekEnd,
  ).length
  expect(weeklySourceCount).toBeGreaterThan(0)
  const systolicStatistic = page.locator('.weekly-statistic').filter({ hasText: '收缩压' })
  await expect(systolicStatistic).toBeVisible()
  await expect(systolicStatistic).toContainText('151')
  await systolicStatistic.click()
  const sourceDrawer = page.getByRole('dialog', { name: /收缩压 · 原始记录溯源/ })
  await expect(sourceDrawer).toBeVisible()
  await expect(sourceDrawer.locator('tbody tr.ant-table-row')).toHaveCount(weeklySourceCount)
  await expect(sourceDrawer).toContainText('模拟设备')
  await sourceDrawer.getByRole('button', { name: '关闭', exact: true }).click()

  await navigate(page, '/visit-package')
  await page.getByRole('button', { name: '生成就诊资料包', exact: true }).click()
  await expect(page.getByText('资料包已生成', { exact: true })).toBeVisible()
  await expect(page.locator('.package-preview')).toContainText('合成过敏史示例')
  await expect(page.locator('.package-preview')).toContainText('模拟设备')
  await page.getByRole('button', { name: /预览 PDF/ }).click()
  await expect(page.getByTitle('就诊资料包 PDF 预览')).toHaveAttribute('src', /^blob:/)
  const downloadEvent = page.waitForEvent('download')
  await page.getByRole('button', { name: /下载 PDF/ }).click()
  const download = await downloadEvent
  expect(download.suggestedFilename()).toMatch(/\.pdf$/)
  const pdfPath = await download.path()
  expect(pdfPath).not.toBeNull()
  expect((await readFile(pdfPath!)).subarray(0, 5).toString()).toBe('%PDF-')
  expect(downloadUrls.length).toBeGreaterThanOrEqual(2)
  expect(downloadUrls.every((url) => !/access_token|refresh_token|Bearer/i.test(url))).toBe(true)
  await page.screenshot({ path: testInfo.outputPath('FE-05-visit-package.png'), fullPage: true })

  await page.locator('.user-chip').click()
  await page.getByText('退出当前会话', { exact: true }).click()
  await loginPage(page, 'zhangming')
  await navigate(page, '/follow-ups')
  await navigate(page, '/caregiver/tasks')
  await expect(page.getByText('监测持续异常：咨询医生并按计划复查', { exact: true })).toBeVisible()
  await expect(page.locator('.caregiver-scope-strip')).toContainText('监测记录：已获授权')
  await expect(page.locator('.caregiver-scope-strip')).toContainText('随访任务：已获授权')
  await expect(page.locator('.caregiver-metric-list')).toContainText('收缩压')
  await expect(page.getByRole('button', { name: '重试失败通知' })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('FE-05-caregiver.png'), fullPage: true })

  await writeFile(testInfo.outputPath('closed-loop-evidence.json'), JSON.stringify({
    mock: false,
    simulated_measurement_count: measurementCount,
    abnormal_follow_up_completed: true,
    weekly_source_records: weeklySourceCount,
    pdf_magic: '%PDF-',
    caregiver_visible: true,
    download_urls_contain_tokens: false,
    runtime_errors: runtimeErrors,
  }, null, 2), 'utf8')
  expect(runtimeErrors).toEqual([])
})
