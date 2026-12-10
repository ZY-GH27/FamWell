import { expect, test } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { collectRuntimeFailures } from '../helpers'
import { API, apiLogin, FAMILY_ID, loginPage, resetDemo, SUBJECT_ID } from './support'

const frontendDir = fileURLToPath(new URL('../..', import.meta.url))
const screenshotDir = process.env.FAMWELL_E2E_REPORT_SCREENSHOTS ?? path.resolve(frontendDir, '../docs/handoff/screenshots/FE-03')
const samples = [
  { file: 'single_column.png', slug: 'single-column' },
  { file: 'two_column.pdf', slug: 'two-column' },
  { file: 'phone_photo.jpg', slug: 'phone-photo' },
]

async function selectAndUpload(page: Parameters<typeof loginPage>[0], file: string) {
  // 会话仅保存在内存中，必须通过客户端导航，不能整页刷新后假设仍在登录。
  await page
    .locator('.sidebar')
    .getByRole('link', { name: '体检报告', exact: true })
    .click()
  await page.getByRole('link', { name: /上传新报告|上传第一份报告/ }).click()
  await expect(
    page.getByRole('heading', { name: '上传体检报告', exact: true }),
  ).toBeVisible()
  await page
    .getByLabel('选择报告文件', { exact: true })
    .setInputFiles(path.resolve(frontendDir, `../test_data/reports/${file}`))
  await expect(page.locator('.upload-file')).toHaveCount(1)
  if (file.endsWith('.pdf')) {
    await expect(page.locator('object[aria-label$="PDF 首页预览"]')).toBeVisible()
  } else {
    await expect(page.locator('img[alt$="缩略图"]')).toBeVisible()
  }
  const responsePromise = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === '/api/v1/reports/upload' &&
      response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: /开始上传（1）/ }).click()
  const response = await responsePromise
  expect(response.status()).toBe(202)
  const envelope = await response.json()
  expect(envelope.code).toBe(0)
  expect(envelope._mock).toBeUndefined()
  return envelope.data.items[0] as { report_id: string; task_id: string; status: string }
}

test('真实三版式：关闭 MSW 上传，并展示当前 OCR disabled 的明确失败', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(180_000)
  const failures = collectRuntimeFailures(page)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const evidence = []
  for (const sample of samples) {
    const task = await selectAndUpload(page, sample.file)
    await page.evaluate(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    await page.screenshot({
      path: path.join(screenshotDir, `${sample.slug}-upload.png`),
      fullPage: true,
    })
    await expect(page.getByText('报告处理失败', { exact: true })).toBeVisible({
      timeout: 45_000,
    })
    await expect(page.getByText('处理失败', { exact: true }).first()).toBeVisible()
    await page.evaluate(() => {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    })
    await page.screenshot({
      path: path.join(screenshotDir, `${sample.slug}-failure.png`),
      fullPage: true,
      animations: 'disabled',
    })
    evidence.push({ ...sample, ...task, observed: 'failed', msw: false })
  }
  await testInfo.attach('real-upload-results.json', {
    body: JSON.stringify(evidence, null, 2),
    contentType: 'application/json',
  })
  expect(failures).toEqual([])
})

async function confirmOcr(page: Parameters<typeof loginPage>[0]) {
  await page.getByRole('link', { name: /核对 OCR 结果/ }).click({ timeout: 90_000 })
  await expect(page).toHaveURL(/\/reports\/[^/]+\/confirm/)
  const reportDate = page.getByLabel('报告日期', { exact: true })
  if (!(await reportDate.inputValue())) {
    await reportDate.fill('2026-01-15')
    await reportDate.press('Enter')
  }
  const rows = page.locator('[data-testid^="ocr-field-"]')
  await expect(rows.first()).toBeVisible({ timeout: 45_000 })
  for (const row of await rows.all()) {
    const exclude = row.getByRole('checkbox', { name: '无法辨认，排除此行' })
    const confirm = row.getByRole('button', { name: /^确认 / })
    if (await confirm.isDisabled()) {
      await exclude.check()
    }
    await row.getByRole('button', { name: /^确认 / }).click()
  }
  const submit = page.getByRole('button', { name: /提交确认结果/ })
  await expect(submit).toBeEnabled()
  await submit.click()
  await expect(page.getByText(/你修改了/)).toBeVisible()
  await page.getByRole('button', { name: /确认并提交/ }).click()
  await expect(page).toHaveURL(/\/reports\/[^/]+\/interpretation/)
}

test('完整闭环：上传→逐项确认→解读→创建复查任务→首页待复查', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(240_000)
  const failures = collectRuntimeFailures(page)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  await selectAndUpload(page, 'single_column.png')
  await confirmOcr(page)
  const completed = page.getByText('报告解读已完成', { exact: true })
  const failed = page.getByText(/失败码：[0-9]+/)
  await expect(completed.or(failed).first()).toBeVisible({ timeout: 120_000 })
  const failureCode = await failed.isVisible() ? await failed.textContent() : null
  expect(failureCode, '生产报告解读失败').toBeNull()
  await expect(completed).toBeVisible()
  const result = page.getByRole('article', { name: 'Agent 结构化结果' })
  await expect(result).toBeVisible()
  const evidence = result.locator('.evidence-collapse')
  const source = evidence.getByRole('button').first()
  await expect(source).toBeVisible()
  await source.click()
  await expect(evidence.getByText(/来源标识：.+ · 章节：.+/).first()).toBeVisible()
  await expect(evidence.locator('blockquote').first()).toHaveText(/\S/)
  await expect(result.locator('code')).toHaveText(/^[0-9a-f-]{36}$/)
  await result.screenshot({ path: testInfo.outputPath('report-evidence.png'), animations: 'disabled' })

  const followUpTitle = '合成闭环：携带报告咨询复查安排'
  await page.getByRole('button', { name: /手动新增/ }).click()
  await page.getByLabel('新复查标题', { exact: true }).fill(followUpTitle)
  const due = page.getByLabel('新复查时间', { exact: true })
  const dueDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
    .format(new Date(Date.now() + 2 * 86_400_000))
  await due.fill(`${dueDate} 09:00`)
  await due.press('Enter')
  await page.getByRole('button', { name: /确认创建复查任务/ }).click()
  await expect(page.getByText('复查任务已创建，家庭首页“待复查”可见')).toBeVisible()
  await page
    .locator('.sidebar')
    .getByRole('link', { name: '家庭首页', exact: true })
    .click()
  const section = page.locator('[aria-labelledby="dashboard-待复查"]')
  await expect(section).toContainText(followUpTitle)
  await page.evaluate(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await page.screenshot({
    path: testInfo.outputPath('closed-loop-home.png'),
    fullPage: true,
  })
  expect(failures).toEqual([])
})

test('真实 OCR 入档与 Agent 禁用降级', async ({ page, request }, testInfo) => {
  test.skip(process.env.FAMWELL_E2E_REPORT_AGENT_DISABLED !== '1', '此测试需要真实 OCR 和禁用的报告 Agent')
  test.setTimeout(240_000)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const { report_id: reportId } = await selectAndUpload(page, 'single_column.png')
  await confirmOcr(page)
  await expect(page.getByText('智能解读暂不可用，已确认的指标已保存', { exact: true })).toBeVisible({ timeout: 120_000 })
  await expect(page.getByText('失败码：70001', { exact: true })).toBeVisible()
  await expect(page.locator('.agent-result-card')).toHaveCount(0)
  const token = await apiLogin(request, 'zhangjianguo')
  const response = await request.get(`${API}/reports/${reportId}`, { headers: { Authorization: `Bearer ${token}` } })
  expect(response.status()).toBe(200)
  const envelope = await response.json()
  expect(envelope._mock).toBeUndefined()
  expect(envelope).toMatchObject({ code: 0, data: { confirmed: true, failure: { code: 70001 } } })
  await testInfo.attach('ocr-confirmed-agent-disabled.json', {
    body: JSON.stringify({ confirmed: envelope.data.confirmed, failureCode: envelope.data.failure.code, msw: false }),
    contentType: 'application/json',
  })
})

test('共享照护者只读：隐藏写入口且真实后端拒绝直接上传', async ({ page, request }) => {
  await resetDemo(request)
  await loginPage(page, 'zhangming')
  // 只读列表不显示上传入口；通过客户端路由直达只读页，不能刷新丢失内存会话。
  await page.evaluate(() => {
    window.history.pushState({}, '', '/reports/upload')
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
  await expect(page.getByText('当前为共享照护者只读视图', { exact: true })).toBeVisible()
  await expect(
    page.locator('.upload-dropzone'),
  ).toHaveAttribute('aria-disabled', 'true')
  await expect(page.getByRole('button', { name: /^开始上传/ })).toHaveCount(0)
  await page.evaluate(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  })
  await page.screenshot({
    path: path.join(screenshotDir, 'caregiver-upload-readonly.png'),
    fullPage: true,
  })

  const token = await apiLogin(request, 'zhangming')
  const response = await request.post(`${API}/reports/upload`, {
    headers: { Authorization: `Bearer ${token}` },
    multipart: {
      family_id: FAMILY_ID,
      member_id: SUBJECT_ID,
      files: {
        name: 'synthetic-permission-probe.png',
        mimeType: 'image/png',
        buffer: Buffer.from('not-a-real-report'),
      },
    },
  })
  expect(response.status()).toBe(403)
  expect(await response.json()).toMatchObject({ code: 20002 })
})

test('D-03-03：SSE 心跳 EOF 后查询原任务并恢复 OCR 确认入口', async ({
  page,
  request,
}, testInfo) => {
  test.setTimeout(300_000)
  const failures = collectRuntimeFailures(page)
  let uploadCount = 0
  let eventCount = 0
  const recoveredTaskIds: string[] = []
  page.on('request', (browserRequest) => {
    const url = new URL(browserRequest.url())
    if (url.pathname === '/api/v1/reports/upload' && browserRequest.method() === 'POST') {
      uploadCount += 1
    }
    if (eventCount > 0 && browserRequest.method() === 'GET') {
      const match = url.pathname.match(/^\/api\/v1\/agent\/tasks\/([0-9a-f-]+)$/)
      if (match) recoveredTaskIds.push(match[1])
    }
  })
  await page.route('**/api/v1/agent/tasks/*/events', async (route) => {
    eventCount += 1
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream; charset=utf-8',
      headers: {
        'Access-Control-Allow-Origin': 'http://127.0.0.1:7100',
        'Access-Control-Allow-Credentials': 'true',
        'Cache-Control': 'no-cache',
      },
      body: ': synthetic heartbeat\n\n',
    })
  })

  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const task = await selectAndUpload(page, 'two_column.pdf')
  const token = await apiLogin(request, 'zhangjianguo')
  // 首次模型加载不计入前端恢复时限；真实任务就绪后，页面必须在 7 秒内恢复。
  await expect
    .poll(
      async () => {
        const response = await request.get(
          `${API}/agent/tasks/${task.task_id}`,
          { headers: { Authorization: `Bearer ${token}` } },
        )
        expect(response.status()).toBe(200)
        const envelope = await response.json()
        expect(envelope.code).toBe(0)
        expect(envelope._mock).toBeUndefined()
        if (envelope.data.status === 'failed') {
          throw new Error(
            `真实 OCR 任务失败：${envelope.data.failure?.code ?? 'unknown'}`,
          )
        }
        return envelope.data.status as string
      },
      { timeout: 190_000, intervals: [1_000, 2_000] },
    )
    .toBe('need_confirmation')
  const confirmationLink = page.getByRole('link', { name: /核对 OCR 结果/ })
  await expect(confirmationLink).toBeVisible({ timeout: 7_000 })
  expect(uploadCount).toBe(1)
  expect(eventCount).toBeGreaterThan(0)
  expect(recoveredTaskIds).toContain(task.task_id)
  await page.screenshot({
    path: path.join(screenshotDir, 'd-03-03-sse-recovered.png'),
    fullPage: true,
    animations: 'disabled',
  })

  await confirmationLink.click()
  await expect(page).toHaveURL(new RegExp(`/reports/${task.report_id}/confirm`))
  await expect(
    page.getByRole('heading', { name: 'OCR 结果确认', exact: true }),
  ).toBeVisible()
  await expect(page.locator('[data-testid^="ocr-field-"]').first()).toBeVisible({
    timeout: 45_000,
  })
  await page.screenshot({
    path: path.join(screenshotDir, 'd-03-03-confirm-restored.png'),
    fullPage: true,
    animations: 'disabled',
  })
  await testInfo.attach('d-03-03-recovery.json', {
    body: JSON.stringify(
      {
        uploadCount,
        eventCount,
        recoveredTaskIds: [...new Set(recoveredTaskIds)],
        expectedTaskId: task.task_id,
        msw: false,
      },
      null,
      2,
    ),
    contentType: 'application/json',
  })
  expect(failures).toEqual([])
})


test('D-07-09 双栏 OCR 30004 返回候选行，修正后重新提交', async ({ page, request }, testInfo) => {
  test.setTimeout(240_000)
  const failures = collectRuntimeFailures(page)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const task = await selectAndUpload(page, 'two_column.pdf')
  await page.getByRole('link', { name: /核对 OCR 结果/ }).click({ timeout: 90_000 })
  await expect(page).toHaveURL(new RegExp(`/reports/${task.report_id}/confirm`))
  const reportDate = page.getByLabel('报告日期', { exact: true })
  if (!(await reportDate.inputValue())) {
    await reportDate.fill('2026-01-15')
    await reportDate.press('Enter')
  }
  const rows = page.locator('[data-testid^="ocr-field-"]')
  await expect(rows).toHaveCount(8, { timeout: 90_000 })
  await page.getByRole('textbox', { name: '单位 HDL-C', exact: true }).fill('mmol/L')
  for (const row of await rows.all()) {
    await row.getByRole('button', { name: /^确认 / }).click()
  }

  const confirmPath = `/api/v1/reports/${task.report_id}/confirm`
  const rejectedResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === confirmPath,
  )
  await page.getByRole('button', { name: /提交确认结果/ }).click()
  await page.getByRole('button', { name: /确认并提交/ }).click()
  const rejected = await rejectedResponse
  expect(rejected.status()).toBe(422)
  const rejectedBody = await rejected.json()
  expect(rejectedBody.code).toBe(30004)
  expect(rejectedBody._mock).toBeUndefined()

  const alert = page.locator('.ocr-submit-error')
  await expect(alert).toContainText('提交未通过，请返回核对标记行')
  await expect(alert).toContainText('后端未提供具体字段明细')
  await expect(alert).toContainText('UA')
  await expect(alert).toContainText('LDL-C')
  await expect(alert).not.toContainText('HDL-C')
  await expect(alert).toContainText(rejectedBody.request_id)
  for (const rawName of ['UA', 'LDL-C']) {
    const row = page.locator('tr', { has: page.getByText(`原文：${rawName}`, { exact: true }) })
    await expect(row).toHaveClass(/ocr-row--submit-review/)
    await expect(row.getByText(/提交未通过，请按原件重点核对本行/)).toBeVisible()
  }
  await page.screenshot({ path: testInfo.outputPath('D-07-09-review-rows.png'), fullPage: true })

  await page.getByRole('textbox', { name: '单位 UA', exact: true }).fill('μmol/L')
  await page.getByRole('button', { name: '确认 UA', exact: true }).click()
  await page.getByRole('textbox', { name: '单位 LDL-C', exact: true }).fill('mmol/L')
  await page.getByRole('button', { name: '确认 LDL-C', exact: true }).click()
  await expect(page.locator('.ocr-row--submit-review')).toHaveCount(0)

  const acceptedResponse = page.waitForResponse((response) =>
    response.request().method() === 'POST' && new URL(response.url()).pathname === confirmPath,
  )
  await page.getByRole('button', { name: /提交确认结果/ }).click()
  await page.getByRole('button', { name: /确认并提交/ }).click()
  const accepted = await acceptedResponse
  expect(accepted.status()).toBe(200)
  expect((await accepted.json()).code).toBe(0)
  await expect(page).toHaveURL(new RegExp(`/reports/${task.report_id}/interpretation`))
  await testInfo.attach('D-07-09-real-result.json', {
    body: JSON.stringify({
      report_id: task.report_id,
      rejected: { status: rejected.status(), code: rejectedBody.code, request_id: rejectedBody.request_id },
      accepted: { status: accepted.status(), code: 0 },
      review_rows: ['UA', 'LDL-C'],
      corrected_units: { UA: 'μmol/L', 'LDL-C': 'mmol/L' },
      msw: false,
    }, null, 2),
    contentType: 'application/json',
  })
  // 浏览器会为服务端按契约拒绝的 422 打一条资源日志；只允许这一条，其他异常仍失败。
  const expectedValidationLog = 'console: Failed to load resource: the server responded with a status of 422 (Unprocessable Entity)'
  expect(failures.filter((item) => item === expectedValidationLog)).toHaveLength(1)
  expect(failures.filter((item) => item !== expectedValidationLog)).toEqual([])
})
