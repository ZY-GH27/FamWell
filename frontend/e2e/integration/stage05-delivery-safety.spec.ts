import { writeFile } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { API, apiLogin, FAMILY_ID, loginPage, resetDemo, SUBJECT_ID, WANG_FAMILY_ID } from './support'

const member = { member_id: SUBJECT_ID, family_id: FAMILY_ID }
const accessPath = `/api/v1/members/${SUBJECT_ID}/access`
const apiPath = (url: string) => new URL(url).pathname
const title = '慢病计划复查'

async function navigate(page: Page, href: string) {
  await page.locator(`.sidebar a[href="${href}"], .app-content a[href="${href}"]`).first().click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
}

function postResponse(page: Page, path: string) {
  return page.waitForResponse((response) => apiPath(response.url()) === `/api/v1${path}` && response.request().method() === 'POST')
}

async function expectEmergency(page: Page) {
  const dialog = page.getByRole('alertdialog', { name: '紧急提示' })
  await expect(dialog).toBeVisible()
  await expect(dialog).toContainText('立即拨打 120 或前往急诊')
  await expect(dialog.getByRole('link', { name: '拨打 120' })).toHaveAttribute('href', 'tel:120')
}

test('FE-05 真实录入：急症打断血压组且不请求 Agent', async ({ page, request }, testInfo) => {
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/metrics')
  await navigate(page, '/metrics/entry')
  const metricWrites: string[] = []
  const agentRequests: string[] = []
  page.on('request', (req) => {
    if (req.method() !== 'POST') return
    if (apiPath(req.url()) === '/api/v1/metrics') metricWrites.push(req.postDataJSON().type)
    if (apiPath(req.url()) === '/api/v1/monitoring/agent') agentRequests.push(apiPath(req.url()))
  })
  await page.getByLabel('收缩压', { exact: true }).fill('185')
  await page.getByLabel('舒张压', { exact: true }).fill('85')
  await page.getByLabel('心率', { exact: true }).fill('78')
  await page.locator('.ant-select').filter({ has: page.locator('#symptomatic') }).click()
  await page.locator('.ant-select-item-option-content').getByText('有症状', { exact: true }).click()
  await page.locator('.symptom-options label').filter({ hasText: '胸痛' }).click()
  await expect(page.getByRole('checkbox', { name: '胸痛' })).toBeChecked()
  const posted = postResponse(page, '/metrics')
  await page.getByRole('button', { name: '提交监测记录' }).click()
  const response = await posted
  expect(response.status()).toBe(201)
  expect((await response.json()).data.risk_level).toBe('emergency')
  await expectEmergency(page)
  expect(metricWrites).toEqual(['blood_pressure_systolic'])
  expect(agentRequests).toEqual([])
  await page.screenshot({ path: testInfo.outputPath('emergency-201.png') })
})

test('FE-05 真实录入：疑似单位错误、422 急症优先及五分钟合并', async ({ page, request }, testInfo) => {
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/metrics')
  await navigate(page, '/metrics/entry')
  const submit = async () => {
    const posted = postResponse(page, '/metrics')
    await page.getByRole('button', { name: '提交监测记录' }).click()
    return posted
  }
  await page.getByRole('button', { name: '体重', exact: true }).click()
  await page.getByRole('spinbutton', { name: /体重/ }).fill('79')
  expect((await submit()).status()).toBe(201)
  const duplicate = await submit()
  expect((await duplicate.json()).data.duplicate).toBe(true)
  await expect(page.locator('.submission-item--merged').getByText('5 分钟内存在相同记录，已合并，未重复写入', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: '血糖', exact: true }).click()
  await page.getByRole('spinbutton', { name: /血糖/ }).fill('120')
  await page.locator('.ant-select').filter({ has: page.locator('#glucose_context') }).click()
  await page.locator('.ant-select-item-option-content').getByText('空腹', { exact: true }).click()
  const rejected = await submit()
  expect(rejected.status()).toBe(422)
  const body = await rejected.json()
  expect(body.code).toBe(50001)
  await expect(page.getByText(/mg\/dL/).first()).toBeVisible()
  await expect(page.getByRole('alertdialog')).toHaveCount(0)
  await page.locator('.symptom-options label').filter({ hasText: '意识改变' }).click()
  await expect(page.getByRole('checkbox', { name: '意识改变' })).toBeChecked()
  const emergency = await submit()
  expect(emergency.status()).toBe(422)
  expect((await emergency.json()).details.risk_alert.risk_level).toBe('emergency')
  await expectEmergency(page)
  await page.screenshot({ path: testInfo.outputPath('emergency-422.png') })
})

test('FE-05 独立随访：本人录入医生目标，创建监测安排并查看服务端日历', async ({ page, request }) => {
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/follow-ups')
  await page.getByRole('button', { name: '新建慢病计划' }).click()
  const planName = 'FE-05 独立合成管理计划'
  await page.getByLabel('慢病或管理项目名称').fill(planName)
  const goal = page.getByRole('spinbutton', { name: '医生目标值' })
  await expect(goal).toHaveValue('')
  await goal.fill('68')
  const planResponse = postResponse(page, '/chronic-plans')
  await page.getByRole('button', { name: '保存医嘱目标' }).click()
  const plan = await planResponse
  expect(plan.status()).toBe(201)
  expect((await plan.json()).data.doctor_goal[0]).toMatchObject({ source: 'doctor_instruction', target_value: 68, unit: 'kg' })
  await expect(page.getByText(planName, { exact: true })).toBeVisible()
  await navigate(page, '/follow-ups/calendar')
  await page.getByRole('combobox', { name: '关联慢病计划' }).click()
  await page.locator('.ant-select-item-option-content').getByText(planName, { exact: true }).click()
  const scheduleResponse = postResponse(page, '/monitoring-schedules')
  const calendarResponse = page.waitForResponse((response) => apiPath(response.url()) === '/api/v1/monitoring-calendar')
  await page.getByRole('button', { name: '保存监测安排' }).click()
  const schedule = await scheduleResponse
  expect(schedule.status()).toBe(201)
  const id = (await schedule.json()).data.id
  const calendar = await calendarResponse
  expect(calendar.status()).toBe(200)
  const item = (await calendar.json()).data.items.find((row: { id: string }) => row.id === id)
  expect(item.occurrences.length).toBeGreaterThan(0)
  await expect(page.locator('.calendar-occurrences li').filter({ hasText: '体重' }).first()).toBeVisible()
})

test('FE-05 撤销授权后重新进入照护者页，复核中及拒绝后均隐藏缓存资料', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  await resetDemo(request)
  const owner = { Authorization: `Bearer ${await apiLogin(request, 'zhangjianguo')}` }
  const helper = { Authorization: `Bearer ${await apiLogin(request, 'zhangming')}` }
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  expect((await request.post(`${API}/chronic-plans`, { headers: owner, data: {
    ...member, condition_name: 'FE-05 撤销授权合成计划', start_date: today, review_date: today,
    doctor_goal: [{ metric_type: 'weight', target_value: 68, unit: 'kg', source: 'doctor_instruction' }],
  } })).status()).toBe(201)
  await loginPage(page, 'zhangming')
  await navigate(page, '/follow-ups')
  await navigate(page, '/caregiver/tasks')
  const scopes = page.locator('.caregiver-scope-strip')
  const task = page.locator('.caregiver-task-list').getByText(title, { exact: true })
  const records = page.locator('.caregiver-metric-list article')
  await expect(scopes).toContainText('随访任务：已获授权')
  await expect(task).toBeVisible()
  await expect(records.first()).toBeVisible()
  const returnLink = page.locator('.sidebar a[href="/follow-ups"]').first()
  await navigate(page, '/family')
  const grantsUrl = `${API}/members/${SUBJECT_ID}/grants`
  const grants = await request.get(grantsUrl, { headers: owner })
  expect(grants.status()).toBe(200)
  const active = (await grants.json()).data.items.filter((grant: { revoked_at?: string }) => !grant.revoked_at)
  expect(active).toHaveLength(1)
  const revoked = await request.delete(`${grantsUrl}?grant_id=${active[0].grant_id}`, { headers: owner })
  expect(revoked.status()).toBe(200)
  const sourceStatuses = Object.fromEntries(await Promise.all(['metrics', 'follow-ups', 'caregiver-notifications'].map(async (key) => [key,
    (await request.get(`${API}/${key}?member_id=${SUBJECT_ID}`, { headers: helper })).status(),
  ])))
  expect(sourceStatuses).toEqual({ metrics: 403, 'follow-ups': 403, 'caregiver-notifications': 403 })

  let holdAccess = false
  let realAccess: { status: number; requestId?: string; data: unknown } | undefined
  let release!: () => void
  let received!: () => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const fetched = new Promise<void>((resolve) => { received = resolve })
  await page.route((url) => url.pathname === accessPath, async (route) => {
    if (!holdAccess || route.request().method() !== 'GET') return route.continue()
    const response = await route.fetch()
    realAccess = { status: response.status(), requestId: response.headers()['x-request-id'], data: (await response.json()).data }
    received()
    await gate
    await route.fulfill({ response })
  })
  const visible = async () => ({
    old_task_visible: await task.isVisible(),
    old_record_visible: await records.first().isVisible(),
    old_active_scope_visible: (await scopes.textContent())?.includes('随访任务：已获授权') ?? false,
  })
  // The link goes through the follow-up overview before reaching the caregiver view.
  // Keep the browser session and React Query cache intact while the real response waits.
  holdAccess = true
  let pending
  try {
    await returnLink.click()
    await navigate(page, '/caregiver/tasks')
    await fetched
    pending = await visible()
    await page.screenshot({ path: testInfo.outputPath('D-05-03-permission-pending.png'), animations: 'disabled' })
  } finally {
    release()
  }
  await expect(scopes).toContainText('随访任务：未获授权')
  const after = await visible()
  await page.screenshot({ path: testInfo.outputPath('D-05-03-permission-revoked.png'), animations: 'disabled' })
  await writeFile(testInfo.outputPath('D-05-03-permission.json'), JSON.stringify({
    mock: false, revoke_status: revoked.status(), source_statuses: sourceStatuses, real_access: realAccess,
    while_revalidating: pending, after_revalidation: after,
  }, null, 2), 'utf8')
  const hidden = { old_task_visible: false, old_record_visible: false, old_active_scope_visible: false }
  expect.soft(pending, '授权复核中须隐藏缓存与已授权标签').toEqual(hidden)
  expect(after, '撤销授权后须隐藏缓存与已授权标签').toEqual(hidden)
})


test('FE-05 默认 30 天资料包在浏览器时钟跨毫秒时仍能生成', async ({ page, request }, testInfo) => {
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  // Simulate normal millisecond rollover between consecutive dayjs() calls.
  // Keep the backend, request body generation and API response real.
  await page.evaluate(() => {
    const NativeDate = window.Date
    let millisecond = NativeDate.now() - 1000
    window.Date = new Proxy(NativeDate, {
      construct(target, args, newTarget) {
        return Reflect.construct(target, args.length ? args : [millisecond++], newTarget)
      },
    })
  })
  await navigate(page, '/visit-package')
  const posted = postResponse(page, '/visit-packages')
  await page.getByRole('button', { name: '生成就诊资料包' }).click()
  const response = await posted
  const { from, to } = response.request().postDataJSON()
  const spanMs = Date.parse(to) - Date.parse(from)
  const body = await response.json()
  await writeFile(testInfo.outputPath('D-05-04-default-range.json'), JSON.stringify({
    mock: false, browser_clock_step_ms: 1, from, to, span_ms: spanMs,
    max_span_ms: 30 * 86400000, status: response.status(), code: body.code,
    request_id: body.request_id,
  }, null, 2), 'utf8')
  if (!response.ok()) {
    await expect(page.getByText('资料包已生成', { exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('D-05-04-default-range.png'), animations: 'disabled' })
  }
  expect(response.status()).toBe(201)
  expect(spanMs).toBeLessThanOrEqual(30 * 86400000)
})


async function selectScope(page: Page, label: '当前成员' | '当前家庭', name: string) {
  await page.locator('.scope-bar .ant-select').filter({ has: page.getByRole('combobox', { name: label, exact: true }) }).click()
  await page.locator('.ant-select-item-option-content').getByText(name, { exact: true }).click()
}

test('FE-05 照护者仅获通知授权，切换成员隔离缓存，成员移除后按 403 隐藏资料', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  await resetDemo(request)
  const owner = { Authorization: `Bearer ${await apiLogin(request, 'zhangjianguo')}` }
  const helper = { Authorization: `Bearer ${await apiLogin(request, 'zhangming')}` }
  const grantsUrl = `${API}/members/${SUBJECT_ID}/grants`
  const grants = await request.get(grantsUrl, { headers: owner })
  expect(grants.status()).toBe(200)
  const [previous] = (await grants.json()).data.items
  expect((await request.delete(`${grantsUrl}?grant_id=${previous.grant_id}`, { headers: owner })).status()).toBe(200)
  const scopedGrant = await request.post(grantsUrl, { headers: owner, data: {
    grantee_user_id: previous.grantee_user_id, scopes: ['notifications'],
  } })
  expect(scopedGrant.status()).toBe(201)
  const alert = await request.post(`${API}/metrics`, { headers: owner, data: {
    ...member, type: 'blood_pressure_systolic', metric_name: '合成血压复验', value: 150,
    unit: 'mmHg', measured_at: new Date().toISOString(), source: 'manual', measurement_condition: { posture: 'seated' },
  } })
  expect(alert.status()).toBe(201)
  expect((await alert.json()).data.risk_level).toBe('attention')

  await loginPage(page, 'zhangming')
  await navigate(page, '/follow-ups')
  const sourceRequests: string[] = []
  page.on('request', (req) => {
    const url = new URL(req.url())
    if (['/api/v1/metrics', '/api/v1/follow-ups'].includes(url.pathname) && url.searchParams.get('member_id') === SUBJECT_ID) {
      sourceRequests.push(url.pathname)
    }
  })
  await navigate(page, '/caregiver/tasks')
  const scopes = page.locator('.caregiver-scope-strip')
  const notificationRows = page.locator('.notification-list article')
  const expectNotificationOnly = async () => {
    await expect(scopes).toContainText('站内通知：已获授权')
    await expect(scopes).toContainText('监测记录：未获授权')
    await expect(scopes).toContainText('随访任务：未获授权')
    await expect(notificationRows).toHaveCount(1)
    await expect(page.locator('.caregiver-metric-list article, .caregiver-task-list article')).toHaveCount(0)
  }
  await expectNotificationOnly()
  await selectScope(page, '当前成员', '张明')
  await expect(page.locator('.scope-bar__note')).toContainText('张明')
  await expect(scopes).toContainText('监测记录：已获授权')
  await expect(notificationRows).toHaveCount(0)
  await selectScope(page, '当前成员', '张建国')
  await expectNotificationOnly()
  await navigate(page, '/family')
  const removed = await request.delete(`${API}/families/${FAMILY_ID}/members/${SUBJECT_ID}`, { headers: helper })
  expect(removed.status()).toBe(200)
  const response = page.waitForResponse((res) => apiPath(res.url()) === accessPath && res.status() === 403)
  await navigate(page, '/follow-ups')
  await navigate(page, '/caregiver/tasks')
  const denied = await response
  expect((await denied.json()).code).toBe(20002)
  await expect(page.getByText('暂无访问权限', { exact: true })).toBeVisible()
  await expect(scopes).not.toContainText('已获授权')
  await expect(page.locator('.caregiver-task-list article, .caregiver-metric-list article, .notification-list article')).toHaveCount(0)
  expect(sourceRequests).toEqual([])
  await writeFile(testInfo.outputPath('caregiver-scope-switch.json'), JSON.stringify({
    mock: false, active_scopes_before_switch: ['notifications'], ungranted_source_requests: sourceRequests,
    source_member_notification_hidden_after_switch: true, member_removal_status: removed.status(),
    access_status_after_removal: denied.status(), request_id: denied.headers()['x-request-id'], old_data_hidden_after_removal: true,
  }, null, 2), 'utf8')
})

async function openPackageWithSecondFamily(page: Page, request: APIRequestContext) {
  await resetDemo(request)
  const subject = { Authorization: `Bearer ${await apiLogin(request, 'zhangjianguo')}` }
  const otherFamily = { Authorization: `Bearer ${await apiLogin(request, 'wangliyuan')}` }
  const me = await request.get(`${API}/me`, { headers: subject })
  expect(me.status()).toBe(200)
  const targetName = 'FE-05 第二家庭合成本人'
  const invited = await request.post(`${API}/families/${WANG_FAMILY_ID}/members`, { headers: otherFamily, data: {
    name: targetName, family_role: '合成复验', access_role: 'self', user_id: (await me.json()).data.user_id,
  } })
  expect(invited.status()).toBe(201)
  const targetId = (await invited.json()).data.member_id
  expect((await request.post(`${API}/members/${targetId}/accept`, { headers: subject })).status()).toBe(200)
  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/visit-package')
  return { targetId, targetName }
}

async function selectSecondPackageMember(page: Page, { targetId, targetName }: { targetId: string; targetName: string }) {
  const targetAccess = page.waitForResponse((res) => apiPath(res.url()) === `/api/v1/members/${targetId}/access`)
  await selectScope(page, '当前家庭', '王家')
  await selectScope(page, '当前成员', targetName)
  const identity = await targetAccess
  expect((await identity.json()).data).toMatchObject({ member_id: targetId, profile: true })
  await expect(page.locator('.scope-bar__note')).toContainText(targetName)
  await expect(page.getByRole('button', { name: '生成就诊资料包', exact: true })).toBeEnabled()
  await expect(page.locator('.package-preview')).toHaveCount(0)
}

test('FE-05 切换家庭时丢弃原成员仍在途的资料包生成响应', async ({ page, request }, testInfo) => {
  const target = await openPackageWithSecondFamily(page, request)
  let release!: () => void
  let received!: (payload: { status: number; memberId: string; requestId: string }) => void
  const gate = new Promise<void>((resolve) => { release = resolve })
  const fetched = new Promise<{ status: number; memberId: string; requestId: string }>((resolve) => { received = resolve })
  await page.route((url) => url.pathname === '/api/v1/visit-packages', async (route) => {
    if (route.request().method() !== 'POST') return route.continue()
    const response = await route.fetch()
    const body = await response.json()
    received({ status: response.status(), memberId: body.data?.member_id, requestId: body.request_id })
    await gate
    await route.fulfill({ response })
  })
  const posted = page.waitForResponse((res) => apiPath(res.url()) === '/api/v1/visit-packages' && res.request().method() === 'POST', { timeout: 30_000 })
  const generate = page.getByRole('button', { name: '生成就诊资料包', exact: true })
  await generate.click()
  let original
  try {
    original = await fetched
    expect(original).toMatchObject({ status: 201, memberId: SUBJECT_ID })
    await selectSecondPackageMember(page, target)
  } finally {
    release()
  }
  expect((await posted).status()).toBe(201)
  await expect(generate).toBeEnabled()
  await expect(generate).not.toHaveClass(/ant-btn-loading/)
  const oldPackageVisible = await page.locator('.package-preview').isVisible()
  const oldAllergyVisible = await page.getByText('合成过敏史示例', { exact: true }).isVisible()
  const previewActionVisible = await page.getByRole('button', { name: /预览 PDF/ }).isVisible()
  await writeFile(testInfo.outputPath('D-05-05-visit-package-member-switch.json'), JSON.stringify({
    mock: false, original, selected_member_id: target.targetId, old_package_visible: oldPackageVisible,
    old_allergy_visible: oldAllergyVisible, preview_action_visible: previewActionVisible,
  }, null, 2), 'utf8')
  if (oldPackageVisible) {
    await page.screenshot({ path: testInfo.outputPath('D-05-05-visit-package-member-switch.png'), animations: 'disabled' })
  }
  expect(oldPackageVisible, '放行旧响应后，第二家庭页面仍应隐藏原成员资料包').toBe(false)
  expect(oldAllergyVisible).toBe(false)
  expect(previewActionVisible).toBe(false)
})


for (const [mode, label] of [['preview', '预览'], ['download', '下载']] as const) {
  test(`FE-05 切换家庭后忽略原成员在途的 PDF ${label}响应`, async ({ page, request }, testInfo) => {
    // Track browser-side PDF effects and allow the Axios response handler to run before checking.
    await page.addInitScript(() => {
      const pdfUrls = new Set<string>()
      function increment(name: string) {
        const state = document.documentElement.dataset
        state[name] = String(Number(state[name] ?? 0) + 1)
      }
      const create = URL.createObjectURL.bind(URL)
      URL.createObjectURL = (blob) => {
        const url = create(blob)
        if (blob instanceof Blob && blob.type === 'application/pdf') {
          pdfUrls.add(url)
          increment('pdfUrlsCreated')
        }
        return url
      }
      const revoke = URL.revokeObjectURL.bind(URL)
      URL.revokeObjectURL = (url) => {
        if (pdfUrls.delete(url)) increment('pdfUrlsRevoked')
        revoke(url)
      }
      const send = XMLHttpRequest.prototype.send
      XMLHttpRequest.prototype.send = function (...args) {
        this.addEventListener('loadend', () => {
          if (/\/api\/v1\/visit-packages\/[^/]+\/download\?/.test(this.responseURL)) {
            requestAnimationFrame(() => increment('pdfResponsesHandled'))
          }
        }, { once: true })
        send.apply(this, args)
      }
    })
    const downloads: string[] = []
    page.on('download', (download) => downloads.push(download.suggestedFilename()))
    const target = await openPackageWithSecondFamily(page, request)
    const posted = postResponse(page, '/visit-packages')
    await page.getByRole('button', { name: '生成就诊资料包', exact: true }).click()
    const created = await posted
    expect(created.status()).toBe(201)
    const { data: original } = await created.json()
    expect(original.member_id).toBe(SUBJECT_ID)

    const pdfFrame = page.getByTitle('就诊资料包 PDF 预览')
    await page.getByRole('button', { name: /预览 PDF/ }).click()
    await expect(pdfFrame).toHaveAttribute('src', /^blob:/)
    const counters = page.locator('html')
    await expect(counters).toHaveAttribute('data-pdf-urls-created', '1')
    await expect(counters).toHaveAttribute('data-pdf-responses-handled', '1')

    const pdfPath = `/api/v1/visit-packages/${original.id}/download`
    const isDownload = String(mode === 'download')
    const matches = (url: URL) => url.pathname === pdfPath && url.searchParams.get('download') === isDownload
    type PdfResponse = { status: number; requestId?: string; signature: string; disposition?: string }
    let release!: () => void
    let received!: (payload: PdfResponse) => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const fetched = new Promise<PdfResponse>((resolve) => { received = resolve })
    await page.route(matches, async (route) => {
      if (route.request().method() !== 'GET') return route.continue()
      const response = await route.fetch()
      received({
        status: response.status(),
        requestId: response.headers()['x-request-id'],
        signature: (await response.body()).subarray(0, 5).toString(),
        disposition: response.headers()['content-disposition']?.split(';')[0],
      })
      await gate
      await route.fulfill({ response })
    })
    const delivered = page.waitForResponse((response) => matches(new URL(response.url())), { timeout: 30_000 })
    let realPdf: PdfResponse
    try {
      await page.getByRole('button', { name: new RegExp(`${label} PDF`) }).click()
      realPdf = await fetched
      expect(realPdf).toMatchObject({ status: 200, signature: '%PDF-', disposition: mode === 'download' ? 'attachment' : 'inline' })
      await selectSecondPackageMember(page, target)
      await expect(counters).toHaveAttribute('data-pdf-urls-revoked', '1')
      await expect(pdfFrame).toHaveCount(0)
    } finally {
      release()
    }
    expect((await delivered).status()).toBe(200)
    await expect(counters).toHaveAttribute('data-pdf-responses-handled', '2')
    await expect(counters).toHaveAttribute('data-pdf-urls-created', '1')
    await expect(pdfFrame).toHaveCount(0)
    await expect(page.locator('.package-preview')).toHaveCount(0)
    expect(downloads).toEqual([])
    await writeFile(testInfo.outputPath(`D-05-05-pdf-${mode}-switch.json`), JSON.stringify({
      mock: false, original_member_id: original.member_id, selected_member_id: target.targetId,
      real_pdf: realPdf, existing_object_url_revoked: true, new_object_url_created: false,
      old_pdf_preview_visible: false, browser_downloads: downloads.length,
    }, null, 2), 'utf8')
  })
}
