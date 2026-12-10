import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'
import {
  API,
  apiLogin,
  FAMILY_ID,
  loginPage,
  resetDemo,
  SUBJECT_ID,
} from './support'
import type { components } from '../../src/types/api'

type Medication = components['schemas']['Medication']
type MedicationPlan = components['schemas']['MedicationPlan']
type Adherence = components['schemas']['Adherence']

const DRUG_IDS = {
  amlodipine: '00000000-0000-4000-8000-000000002101',
  simvastatin: '00000000-0000-4000-8000-000000002111',
  clarithromycin: '00000000-0000-4000-8000-000000002131',
}

function shanghaiParts(value: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    dateTime: `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`,
  }
}

async function clientGo(page: Page, path: string) {
  await page.evaluate((nextPath) => {
    window.history.pushState({}, '', nextPath)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, path)
}

async function openInstruction(page: Page) {
  await clientGo(page, '/medications/instructions')
  await expect(page.locator('#medication-page-title')).toHaveText('医嘱录入与确认')
  await expect(page.getByRole('region', { name: '药品与医嘱录入表单' })).toBeVisible()
}

async function createDraftThroughUi(
  page: Page,
  input: {
    query: string
    candidateName: string
    doseValue?: string
    unit?: string
    dailyTime: string
    courseStart: string
    courseEnd: string
  },
): Promise<Medication> {
  await openInstruction(page)
  await page.getByLabel('药品名称', { exact: true }).fill(input.query)
  const candidateResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medications/drug-candidates' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: /查找候选药品/ }).click()
  const candidateResponse = await candidateResponsePromise
  expect(candidateResponse.status()).toBe(200)
  const candidates = (await candidateResponse.json()).data
  expect(candidates._mock).toBeUndefined()
  await expect(page.locator('.drug-candidate').first()).toBeVisible()
  await expect(page.locator('.drug-candidate.is-selected')).toHaveCount(0)
  await page.getByRole('button', { name: input.candidateName, exact: true }).click()
  await expect(page.getByRole('button', { name: input.candidateName, exact: true })).toHaveAttribute('aria-pressed', 'true')

  await page.getByLabel('开具医生', { exact: true }).fill('合成医嘱医生')
  await page.getByLabel('开具日期', { exact: true }).fill(input.courseStart)
  await page.getByLabel('开具日期', { exact: true }).press('Enter')
  if (input.doseValue !== undefined) await page.getByLabel('剂量数值', { exact: true }).fill(input.doseValue)
  if (input.unit !== undefined) await page.getByLabel('剂量原单位', { exact: true }).fill(input.unit)
  await page.getByLabel('用药途径', { exact: true }).fill('口服')
  const courseInputs = page.locator('.medication-order-form .ant-picker-range input')
  await expect(courseInputs).toHaveCount(2)
  await courseInputs.nth(0).fill(input.courseStart)
  await courseInputs.nth(0).press('Enter')
  await courseInputs.nth(1).fill(input.courseEnd)
  await courseInputs.nth(1).press('Enter')
  await page.getByLabel('每日频次', { exact: true }).fill('1')
  const timeInput = page.getByLabel('第 1 次服药时刻', { exact: true })
  await timeInput.fill(input.dailyTime)
  await timeInput.press('Enter')

  const createResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medications' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: /保存并逐项核对/ }).click()
  const createResponse = await createResponsePromise
  expect(createResponse.status()).toBe(201)
  const envelope = await createResponse.json()
  expect(envelope.code).toBe(0)
  expect(envelope._mock).toBeUndefined()
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toBeVisible()
  return envelope.data as Medication
}

async function reviewAndConfirm(page: Page) {
  await page.locator('.medication-review-checkbox input').check()
  const confirmResponsePromise = page.waitForResponse(
    (response) => /\/api\/v1\/medication-orders\/[0-9a-f-]+\/confirm$/.test(new URL(response.url()).pathname) && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '确认已有医嘱并进行安全初筛', exact: true }).click()
  return confirmResponsePromise
}

async function createConfirmedOrder(
  request: APIRequestContext,
  token: string,
  drugId: string,
  dailyTime: string,
): Promise<Medication> {
  const today = new Date()
  const body: components['schemas']['MedicationCreateRequest'] = {
    family_id: FAMILY_ID,
    member_id: SUBJECT_ID,
    drug_id: drugId,
    source: 'manual',
    doctor: '合成医嘱医生',
    issued_on: shanghaiParts(today).date,
    dose_value: 1,
    unit: '片',
    frequency: 1,
    route: '口服',
    course_start: shanghaiParts(today).date,
    course_end: shanghaiParts(new Date(today.getTime() + 2 * 86_400_000)).date,
    daily_times: [dailyTime],
    special_populations: [],
  }
  const created = await request.post(`${API}/medications`, {
    headers: { Authorization: `Bearer ${token}` },
    data: body,
  })
  expect(created.status()).toBe(201)
  const order = (await created.json()).data as Medication
  const confirmed = await request.post(`${API}/medication-orders/${order.order_id}/confirm`, {
    headers: { Authorization: `Bearer ${token}` },
    data: { instruction_confirmed: true, days: 2 },
  })
  expect(confirmed.status()).toBe(200)
  return (await confirmed.json()).data as Medication
}

test('真实完整闭环：录入→手选→确认→初筛→计划→打卡→依从性，五页桌面与移动视图', async ({ page, request }, testInfo) => {
  test.setTimeout(360_000)
  const failures = collectRuntimeFailures(page)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const token = await apiLogin(request, 'zhangjianguo')
  const scheduled = new Date(Date.now() + 150_000)
  const schedule = shanghaiParts(scheduled)
  const draft = await createDraftThroughUi(page, {
    query: 'NORVASC',
    candidateName: '选择 氨氯地平 2.5 mg，商品名 NORVASC',
    doseValue: '2.5',
    unit: 'mg',
    dailyTime: schedule.time,
    courseStart: shanghaiParts(new Date()).date,
    courseEnd: shanghaiParts(new Date(Date.now() + 2 * 86_400_000)).date,
  })
  expect(draft.drug_id).toBe(DRUG_IDS.amlodipine)
  expect(draft.order_status).toBe('draft')
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toContainText('2.5 mg')
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toContainText(schedule.time)

  const confirmResponse = await reviewAndConfirm(page)
  expect(confirmResponse.status()).toBe(200)
  const confirmed = (await confirmResponse.json()).data as Medication
  expect(confirmed.order_status).toBe('confirmed')
  expect(confirmed.screening?.screening_id).toBeTruthy()
  await expect(page.getByText('既有医嘱确认完成', { exact: true })).toBeVisible()
  await expect(page.getByTestId('medication-screening')).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('confirmed-screening-desktop.png'), fullPage: true, animations: 'disabled' })

  const plansResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/v1/medication-plans/${SUBJECT_ID}` && response.request().method() === 'GET',
  )
  await page.getByRole('link', { name: /查看服药计划/ }).click()
  const plansResponse = await plansResponsePromise
  expect(plansResponse.status()).toBe(200)
  const plans = (await plansResponse.json()).data.items as MedicationPlan[]
  const plan = plans.find((item) => item.order_id === draft.order_id)
  expect(plan).toBeDefined()
  expect(plan!.can_checkin).toBe(false)
  const [scheduleYear, scheduleMonth, scheduleDay] = schedule.date.split('-').map(Number)
  const scheduleDayLabel = `${scheduleYear}年${scheduleMonth}月${scheduleDay}日`
  const scheduleDayCell = page.locator(`.medication-calendar-day[aria-label="${scheduleDayLabel}，1 条计划"]`)
  await expect(scheduleDayCell.locator('.calendar-plan').filter({ hasText: '氨氯地平 2.5 mg' }).filter({ hasText: schedule.time })).toHaveCount(1)

  await clientGo(page, '/medications/checkins')
  const planCard = page.getByTestId(`checkin-plan-${plan!.plan_id}`)
  await expect(planCard).toBeVisible()
  await expect(planCard.getByRole('button', { name: /记录已服/ })).toHaveCount(0)
  const waitMs = Math.max(0, new Date(plan!.scheduled_at).getTime() - Date.now() + 1_500)
  expect(waitMs).toBeLessThan(180_000)
  await page.waitForTimeout(waitMs)
  await page.getByRole('button', { name: /刷新状态/ }).click()
  await expect(planCard.getByRole('button', { name: /记录已服/ })).toBeVisible({ timeout: 15_000 })
  await planCard.getByRole('button', { name: /记录已服/ }).click()
  const actualInput = page.getByLabel('实际服药时间', { exact: true })
  await actualInput.fill(shanghaiParts(new Date(plan!.scheduled_at)).dateTime)
  await actualInput.press('Enter')
  await page.screenshot({ path: testInfo.outputPath('checkin-modal-desktop.png'), fullPage: true, animations: 'disabled' })
  const checkinResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medication-checkins' && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '确认已服', exact: true }).click()
  const checkinResponse = await checkinResponsePromise
  expect(checkinResponse.status()).toBe(201)
  expect((await checkinResponse.json()).data.status).toBe('taken')
  await expect(planCard.getByText('已服', { exact: true })).toBeVisible({ timeout: 15_000 })

  const adherenceResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medication-adherence' && new URL(response.url()).searchParams.get('group_by') === 'day',
  )
  await clientGo(page, '/medications/adherence')
  const adherenceResponse = await adherenceResponsePromise
  expect(adherenceResponse.status()).toBe(200)
  const adherence = (await adherenceResponse.json()).data as Adherence
  expect(adherence.planned).toBe(1)
  expect(adherence.taken).toBe(1)
  expect(adherence.ratio).toBe(1)
  await expect(page.getByTestId('adherence-summary-text')).toContainText('应服 1 次，已服 1 次，依从性为 100%')
  await expect(page.locator('.adherence-chart canvas')).toBeVisible()
  const weekResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medication-adherence' && new URL(response.url()).searchParams.get('group_by') === 'week',
  )
  await page.getByText('按周（周一起）', { exact: true }).click()
  expect((await weekResponsePromise).status()).toBe(200)
  await expect(page.getByRole('columnheader', { name: '周起始（周一）' })).toBeVisible()

  const views = [
    { slug: 'list', path: '/medications', title: '药品与医嘱清单' },
    { slug: 'instruction', path: `/medications/instructions?order_id=${draft.order_id}`, title: '医嘱录入与确认' },
    { slug: 'calendar', path: `/medications/calendar?order_id=${draft.order_id}`, title: '服药日历' },
    { slug: 'checkins', path: '/medications/checkins', title: '今日用药打卡' },
    { slug: 'adherence', path: '/medications/adherence', title: '用药依从性' },
  ]
  const responsiveEvidence: { slug: string; desktopOverflow: boolean; mobileOverflow: boolean }[] = []
  for (const view of views) {
    await page.setViewportSize({ width: 1440, height: 1000 })
    await clientGo(page, view.path)
    await expect(page.locator('#medication-page-title')).toHaveText(view.title)
    await expect(page.locator('.state-panel[role="status"]')).toHaveCount(0, { timeout: 20_000 })
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }))
    await page.screenshot({ path: testInfo.outputPath(`${view.slug}-desktop.png`), fullPage: true, animations: 'disabled' })
    const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    await page.setViewportSize({ width: 375, height: 812 })
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }))
    await page.screenshot({ path: testInfo.outputPath(`${view.slug}-mobile.png`), fullPage: true, animations: 'disabled' })
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    responsiveEvidence.push({ slug: view.slug, desktopOverflow, mobileOverflow })
  }
  await testInfo.attach('medication-closed-loop-evidence.json', {
    body: JSON.stringify({
      msw: false,
      order_id: draft.order_id,
      plan_id: plan!.plan_id,
      order_status: confirmed.order_status,
      checkin_status: 'taken',
      adherence: { planned: adherence.planned, taken: adherence.taken, ratio: adherence.ratio },
      responsive: responsiveEvidence,
    }, null, 2),
    contentType: 'application/json',
  })
  const apiAdherence = await request.get(`${API}/medication-adherence?member_id=${SUBJECT_ID}&group_by=day`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  expect(apiAdherence.status()).toBe(200)
  expect((await apiAdherence.json()).data).toMatchObject({ planned: 1, taken: 1, ratio: 1 })
  expect(responsiveEvidence.every((item) => !item.desktopOverflow && !item.mobileOverflow)).toBe(true)
  expect(failures).toEqual([])
})

test('真实缺失剂量：40001 回到逐项核对，草稿保留且无计划', async ({ page, request }) => {
  test.setTimeout(120_000)
  await resetDemo(request)
  await loginPage(page, 'zhangjianguo')
  const today = new Date()
  const draft = await createDraftThroughUi(page, {
    query: 'NORVASC',
    candidateName: '选择 氨氯地平 2.5 mg，商品名 NORVASC',
    dailyTime: '23:59',
    courseStart: shanghaiParts(today).date,
    courseEnd: shanghaiParts(new Date(today.getTime() + 86_400_000)).date,
  })
  const response = await reviewAndConfirm(page)
  expect(response.status()).toBe(409)
  const envelope = await response.json()
  expect(envelope.code).toBe(40001)
  expect(envelope.details.missing_fields).toEqual(expect.arrayContaining(['dose_value', 'unit']))
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toBeVisible()
  await expect(page.locator('.missing-fields-alert')).toContainText('剂量数值')
  await expect(page.locator('.missing-fields-alert')).toContainText('剂量原单位')
  await expect(page.locator('.medication-result-surface')).toHaveCount(0)

  const token = await apiLogin(request, 'zhangjianguo')
  const orders = await request.get(`${API}/medications?member_id=${SUBJECT_ID}&page=1&page_size=100`, { headers: { Authorization: `Bearer ${token}` } })
  expect(orders.status()).toBe(200)
  const latest = (await orders.json()).data.items.find((item: Medication) => item.order_id === draft.order_id) as Medication
  expect(latest.order_status).toBe('draft')
  expect(latest.dose_value).toBeNull()
  expect(latest.unit).toBeNull()
})

test('真实严重相互作用：urgent 阻断不调用确认，不生成计划并原样展示固定回复', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  await resetDemo(request)
  const token = await apiLogin(request, 'zhangjianguo')
  await createConfirmedOrder(request, token, DRUG_IDS.simvastatin, '23:58')
  await loginPage(page, 'zhangjianguo')
  let confirmRequests = 0
  page.on('request', (browserRequest) => {
    if (browserRequest.method() === 'POST' && /\/medication-orders\/[0-9a-f-]+\/confirm$/.test(new URL(browserRequest.url()).pathname)) confirmRequests += 1
  })
  const today = new Date()
  const blockedOrder = await createDraftThroughUi(page, {
    query: '克拉霉素',
    candidateName: '选择 克拉霉素 500 mg，商品名 Clarithromycin tablets (PD-Rx)',
    doseValue: '500',
    unit: 'mg',
    dailyTime: '23:59',
    courseStart: shanghaiParts(today).date,
    courseEnd: shanghaiParts(new Date(today.getTime() + 86_400_000)).date,
  })
  await page.locator('.medication-review-checkbox input').check()
  const screeningResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/v1/medication-orders/${blockedOrder.order_id}/screening` && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '确认已有医嘱并进行安全初筛', exact: true }).click()
  const screeningResponse = await screeningResponsePromise
  expect(screeningResponse.status()).toBe(200)
  expect((await screeningResponse.json()).data.blocked).toBe(true)
  await expect(page.getByRole('heading', { name: '高风险阻断', exact: true })).toBeVisible()
  await expect(page.getByText('计划无法生成', { exact: true })).toBeVisible()
  await expect(page.getByText('相互作用', { exact: true })).toBeVisible()
  expect(confirmRequests).toBe(0)
  expect(page.getByRole('button', { name: /继续确认|绕过|调整剂量|停药|换药|加量|续方/ })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('severe-interaction-blocked.png'), fullPage: true, animations: 'disabled' })

  await page.getByLabel('用药咨询问题', { exact: true }).fill('请医生核对这条既有医嘱的相互作用。')
  const explanationResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === `/api/v1/medication-orders/${blockedOrder.order_id}/safety-explanation` && response.request().method() === 'POST',
  )
  await page.getByRole('button', { name: '提交咨询问题', exact: true }).click()
  expect((await explanationResponsePromise).status()).toBe(200)
  await expect(page.getByText('涉及加量、停药、换药或其他用药决定，请联系医生或药师确认后再使用。', { exact: true })).toBeVisible()

  const plansResponse = await request.get(`${API}/medication-plans/${SUBJECT_ID}?page=1&page_size=100`, { headers: { Authorization: `Bearer ${token}` } })
  expect(plansResponse.status()).toBe(200)
  const blockedPlans = (await plansResponse.json()).data.items.filter((item: MedicationPlan) => item.order_id === blockedOrder.order_id)
  expect(blockedPlans).toEqual([])
  const ordersResponse = await request.get(`${API}/medications?member_id=${SUBJECT_ID}&page=1&page_size=100`, { headers: { Authorization: `Bearer ${token}` } })
  const latest = (await ordersResponse.json()).data.items.find((item: Medication) => item.order_id === blockedOrder.order_id) as Medication
  expect(latest.order_status).toBe('draft')
})

test('真实照护者：已授权只读，撤销后刷新显示 NoPermission 且清除旧清单', async ({ page, request }, testInfo) => {
  test.setTimeout(120_000)
  await resetDemo(request)
  await loginPage(page, 'zhangming')
  const initialResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medications' && response.request().method() === 'GET',
  )
  await clientGo(page, '/medications')
  expect((await initialResponsePromise).status()).toBe(200)
  await expect(page.getByText('张家合成用药计划', { exact: true })).toBeVisible()
  await expect(page.getByText(/照护者只读/).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /录入既有医嘱/ })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /记录已服|记录本次跳过/ })).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('caregiver-authorized-readonly.png'), fullPage: true, animations: 'disabled' })

  const ownerToken = await apiLogin(request, 'zhangjianguo')
  const grantsResponse = await request.get(`${API}/members/${SUBJECT_ID}/grants?page=1&page_size=100`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  expect(grantsResponse.status()).toBe(200)
  const grant = (await grantsResponse.json()).data.items.find((item: components['schemas']['Grant']) => !item.revoked_at)
  expect(grant).toBeDefined()
  const revoked = await request.delete(`${API}/members/${SUBJECT_ID}/grants?grant_id=${grant.grant_id}`, { headers: { Authorization: `Bearer ${ownerToken}` } })
  expect(revoked.status()).toBe(200)

  const deniedResponsePromise = page.waitForResponse(
    (response) => new URL(response.url()).pathname === '/api/v1/medications' && response.request().method() === 'GET',
  )
  await page.getByRole('button', { name: /刷新/ }).click()
  expect((await deniedResponsePromise).status()).toBe(403)
  await expect(page.getByRole('heading', { name: '暂无访问权限', exact: true })).toBeVisible()
  await expect(page.getByText('张家合成用药计划', { exact: true })).toHaveCount(0)
  await expect(page.locator('.medication-list-surface')).toHaveCount(0)
  await page.screenshot({ path: testInfo.outputPath('caregiver-revoked-no-permission.png'), fullPage: true, animations: 'disabled' })

  const caregiverToken = await apiLogin(request, 'zhangming')
  const direct = await request.get(`${API}/medications?member_id=${SUBJECT_ID}`, { headers: { Authorization: `Bearer ${caregiverToken}` } })
  expect(direct.status()).toBe(403)
  expect((await direct.json()).code).toBe(20002)
})
