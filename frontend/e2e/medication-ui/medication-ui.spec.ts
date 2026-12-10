import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test, type Page, type TestInfo } from '@playwright/test'
import { collectRuntimeFailures } from '../helpers'
import { mockSession } from '../../src/mocks/session'
import type { components } from '../../src/types/api'

type Medication = components['schemas']['Medication']
type MedicationPlan = components['schemas']['MedicationPlan']
type Screening = components['schemas']['MedicationScreening']
type Access = components['schemas']['MemberAccess']
type Envelope<T> = { code: number; message: string; data: T; request_id: string; _mock: boolean }
type Scenario = 'success' | 'missing' | 'blocked' | 'caregiver' | 'unshared'

const familyId = '00000000-0000-4000-8000-000000000001'
const memberId = '00000000-0000-4000-8000-000000000002'
const orderId = '00000000-0000-4000-8000-000000000006'
const planId = '00000000-0000-4000-8000-000000000007'
const requestId = '00000000-0000-4000-8000-000000000017'
const fixedReply = '涉及加量、停药、换药或其他用药决定，请联系医生或药师确认后再使用。'

function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8')) as T
}

const candidates = fixture<Envelope<{ items: components['schemas']['DrugCandidate'][] }>>('normalize_medication_drug.json')
const infoScreening = fixture<Envelope<Screening>>('screen_medication_order.json').data
const baseOrder = fixture<Envelope<{ items: Medication[] }>>('list_medications.json').data.items[0]!
const families = fixture<unknown>('list_families.json')
const members = fixture<unknown>('list_members.json')

function shanghaiParts(value: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(value)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
    dateTime: `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}`,
  }
}

function success<T>(data: T): Envelope<T> {
  return { code: 0, message: 'ok', data, request_id: requestId, _mock: true }
}

async function openSyntheticPage(page: Page, scenario: Scenario, path = '/medications/instructions') {
  let order: Medication | null = scenario === 'caregiver' ? { ...baseOrder, order_status: 'confirmed' } : null
  let plan: MedicationPlan | null = null
  let denyMedicationReads = scenario === 'unshared'
  let createBody: Record<string, unknown> | null = null
  let confirmRequests = 0
  let medicationReadRequests = 0
  const scheduledAt = new Date(Date.now() - 5 * 60_000)

  await page.route('http://localhost:8000/api/v1/**', async (route) => {
    const request = route.request()
    const pathname = new URL(request.url()).pathname
    const corsHeaders = {
      'Access-Control-Allow-Origin': 'http://127.0.0.1:7102',
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Accept, Authorization, Content-Type',
    }
    const fulfill = (payload: unknown, status = 200) => route.fulfill({
      status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: corsHeaders })
      return
    }

    if (pathname === '/api/v1/families') return fulfill(families)
    if (pathname === `/api/v1/families/${familyId}/members`) return fulfill(members)
    if (pathname === `/api/v1/members/${memberId}/access`) {
      const access: Access = {
        member_id: memberId,
        profile: scenario === 'success' || scenario === 'missing' || scenario === 'blocked',
        reports: 'active',
        medications: denyMedicationReads ? 'unshared' : 'active',
        metrics: 'active', follow_ups: 'active', notifications: 'active',
      }
      return fulfill(success(access))
    }
    if (pathname === '/api/v1/medications/drug-candidates') return fulfill(candidates)
    if (pathname === '/api/v1/medications' && request.method() === 'POST') {
      createBody = request.postDataJSON() as Record<string, unknown>
      const dose = typeof createBody.dose_value === 'number' && typeof createBody.unit === 'string'
        ? `${createBody.dose_value} ${createBody.unit}` : null
      order = {
        ...baseOrder,
        ...createBody,
        family_id: familyId, member_id: memberId, order_id: orderId,
        medication_id: String(createBody.drug_id ?? ''), name: '氨氯地平 2.5 mg',
        dosage: dose, order_status: 'draft', need_human_review: false,
        created_at: new Date().toISOString(), has_photo: false, screening: null,
      } as Medication
      return fulfill(success(order), 201)
    }
    if (pathname === '/api/v1/medications' && request.method() === 'GET') {
      medicationReadRequests += 1
      if (denyMedicationReads) {
        return fulfill({ code: 20002, message: '没有访问该成员用药的权限', details: {}, request_id: requestId }, 403)
      }
      return fulfill(success({ items: order ? [order] : [], page: 1, page_size: 100, total: order ? 1 : 0 }))
    }
    if (pathname === `/api/v1/medication-orders/${orderId}/screening`) {
      if (scenario !== 'blocked') return fulfill(success(infoScreening))
      return fulfill(success({
        ...infoScreening, risk_level: 'urgent', blocked: true, need_human_review: true,
        items: [{
          type: 'interaction', level: 'blocked', message: '合成严重相互作用，阻断后续计划。',
          need_human_review: true,
          evidence: {
            source_id: '2a3dd075-0e43-5c59-95a0-3dc5d9a91ab4', title: '合成药品说明书依据',
            section: 'Interactions', excerpt: '仅供前端合成测试的依据摘录。', url: null,
          },
        }],
      } satisfies Screening))
    }
    if (pathname === `/api/v1/medication-orders/${orderId}/confirm`) {
      confirmRequests += 1
      if (scenario === 'missing') {
        return fulfill({
          code: 40001, message: '医嘱字段尚未完整',
          details: { missing_fields: ['dose_value', 'unit'] }, request_id: requestId,
        }, 409)
      }
      if (!order) throw new Error('确认前缺少合成草稿')
      order = { ...order, order_status: 'confirmed', screening: infoScreening, need_human_review: false }
      plan = {
        plan_id: planId, member_id: memberId, order_id: orderId,
        medication_name: order.name, dosage: order.dosage ?? '',
        scheduled_at: scheduledAt.toISOString(), actual_at: null, status: 'pending',
        order_status: 'confirmed', can_checkin: true,
        checkin_deadline: new Date(scheduledAt.getTime() + 24 * 3_600_000).toISOString(),
      }
      return fulfill(success(order))
    }
    if (pathname === `/api/v1/medication-plans/${memberId}`) {
      return fulfill(success({ items: plan ? [plan] : [], page: 1, page_size: 100, total: plan ? 1 : 0 }))
    }
    if (pathname === '/api/v1/medication-checkins') {
      const body = request.postDataJSON() as components['schemas']['CheckinRequest']
      if (!plan) throw new Error('打卡前缺少合成计划')
      plan = { ...plan, status: body.status, actual_at: body.actual_at ?? null, can_checkin: false }
      return fulfill(success({
        checkin_id: '00000000-0000-4000-8000-000000000008', plan_id: planId,
        scheduled_at: plan.scheduled_at, actual_at: plan.actual_at,
        status: plan.status, recorded_at: new Date().toISOString(),
      }), 201)
    }
    if (pathname === '/api/v1/medication-adherence') {
      const url = new URL(request.url())
      const groupBy = url.searchParams.get('group_by') === 'week' ? 'week' : 'day'
      const taken = plan?.status === 'taken' ? 1 : 0
      return fulfill(success({
        member_id: memberId,
        from: url.searchParams.get('from'), to: url.searchParams.get('to'),
        group_by: groupBy, planned: 1, taken, ratio: 1,
        items: [{ start_date: shanghaiParts(scheduledAt).date, planned: 1, taken, ratio: 1 }],
      }))
    }
    if (pathname === '/api/v1/medication-notifications') {
      return fulfill(success({ items: [], page: 1, page_size: 100, total: 0 }))
    }
    if (pathname === `/api/v1/medication-orders/${orderId}/safety-explanation`) {
      return fulfill(success({
        summary: fixedReply, findings: [], actions: [], evidence: [], risk_level: 'urgent',
        uncertainties: ['仅展示后端固定回复。'], need_human_review: true,
        trace_id: '00000000-0000-4000-8000-000000000018',
      }))
    }
    return fulfill({ code: 10007, message: '合成页面测试未配置此接口', details: {}, request_id: requestId }, 501)
  })

  await page.goto('/login')
  await page.evaluate(async ({ session, nextPath }) => {
    const modulePath = '/src/stores/session.ts'
    const { useSessionStore } = await import(/* @vite-ignore */ modulePath) as typeof import('../../src/stores/session')
    useSessionStore.setState({
      ...session,
      currentUser: { user_id: 'synthetic-owner', username: 'synthetic-owner', display_name: '合成本人', roles: ['self'] },
    })
    window.history.replaceState(null, '', nextPath)
    window.dispatchEvent(new PopStateEvent('popstate'))
  }, { session: mockSession, nextPath: path })

  return {
    getCreateBody: () => createBody,
    getConfirmRequests: () => confirmRequests,
    getMedicationReadRequests: () => medicationReadRequests,
    denyReads: () => { denyMedicationReads = true },
    scheduledAt,
  }
}

async function createDraft(page: Page, complete: boolean) {
  await expect(page.getByRole('region', { name: '药品与医嘱录入表单' })).toBeVisible()
  await page.getByLabel('药品名称', { exact: true }).fill('NORVASC')
  await page.getByRole('button', { name: /查找候选药品/ }).click()
  await expect(page.locator('.drug-candidate')).toHaveCount(2)
  await expect(page.locator('.drug-candidate.is-selected')).toHaveCount(0)
  await page.getByRole('button', { name: '选择 氨氯地平 2.5 mg，商品名 NORVASC', exact: true }).click()
  await page.getByLabel('开具医生', { exact: true }).fill('合成医嘱医生')
  const date = shanghaiParts(new Date()).date
  await page.getByLabel('开具日期', { exact: true }).fill(date)
  await page.getByLabel('开具日期', { exact: true }).press('Enter')
  if (complete) {
    await page.getByLabel('剂量数值', { exact: true }).fill('2.5')
    await page.getByLabel('剂量原单位', { exact: true }).fill('mg')
  }
  await page.getByLabel('用药途径', { exact: true }).fill('口服')
  const courseInputs = page.locator('.medication-order-form .ant-picker-range input')
  await courseInputs.nth(0).fill(date)
  await courseInputs.nth(0).press('Enter')
  await courseInputs.nth(1).fill(shanghaiParts(new Date(Date.now() + 2 * 86_400_000)).date)
  await courseInputs.nth(1).press('Enter')
  await page.getByLabel('每日频次', { exact: true }).fill('1')
  const timeInput = page.getByLabel('第 1 次服药时刻', { exact: true })
  await timeInput.fill(shanghaiParts(new Date(Date.now() - 5 * 60_000)).time)
  await timeInput.press('Enter')
  await page.getByRole('button', { name: /保存并逐项核对/ }).click()
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toBeVisible()
}

async function capture(page: Page, testInfo: TestInfo, slug: string) {
  const overflow: Record<string, boolean> = {}
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 812 })
    // 等待 ResizeObserver 和 ECharts 完成真实重排，再测量页面宽度。
    await page.waitForTimeout(250)
    await page.evaluate(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }))
    overflow[String(width)] = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    await page.screenshot({ path: testInfo.outputPath(`${slug}-${width}.png`), fullPage: true, animations: 'disabled' })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  expect(overflow, `${slug} 的桌面与移动端横向溢出情况`).toEqual({ '1440': false, '375': false })
  return overflow
}

test('合成页面闭环（非真实后端）：录入→核对→初筛→计划→打卡→依从性', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  await openSyntheticPage(page, 'success')
  await createDraft(page, true)
  await page.locator('.medication-review-checkbox input').check()
  await page.getByRole('button', { name: '确认已有医嘱并进行安全初筛', exact: true }).click()
  await expect(page.getByText('既有医嘱确认完成', { exact: true })).toBeVisible()
  const responsive = [await capture(page, testInfo, 'instruction')]

  await page.getByRole('link', { name: /查看服药计划/ }).click()
  await expect(page.locator('.calendar-plan')).toHaveCount(1)
  await page.getByText('周视图', { exact: true }).click()
  await expect(page.locator('.medication-calendar--week')).toBeVisible()
  await page.setViewportSize({ width: 375, height: 812 })
  await expect(page.locator('.medication-calendar--week .medication-calendar-day').first()).toContainText('周一')
  await page.setViewportSize({ width: 1440, height: 1000 })
  responsive.push(await capture(page, testInfo, 'calendar'))

  await page.getByRole('link', { name: '今日打卡', exact: true }).click()
  const planCard = page.getByTestId(`checkin-plan-${planId}`)
  await expect(planCard).toBeVisible()
  await planCard.getByRole('button', { name: /记录已服/ }).click()
  const actualInput = page.getByLabel('实际服药时间', { exact: true })
  await actualInput.fill(shanghaiParts(new Date()).dateTime)
  await actualInput.press('Enter')
  await page.getByRole('button', { name: '确认已服', exact: true }).click()
  await expect(planCard.getByText('已服', { exact: true })).toBeVisible()
  responsive.push(await capture(page, testInfo, 'checkins'))

  await page.getByRole('link', { name: '依从性', exact: true }).click()
  await expect(page.getByTestId('adherence-summary-text')).toContainText('应服 1 次，已服 1 次，依从性为 100%')
  await expect(page.locator('.adherence-chart canvas')).toBeVisible()
  await page.getByText('按周（周一起）', { exact: true }).click()
  await expect(page.getByRole('columnheader', { name: '周起始（周一）' })).toBeVisible()
  responsive.push(await capture(page, testInfo, 'adherence'))

  await page.getByRole('link', { name: '药品清单', exact: true }).click()
  await expect(page.getByText('氨氯地平 2.5 mg', { exact: true })).toBeVisible()
  await expect(page.getByText('已确认', { exact: true }).first()).toBeVisible()
  responsive.push(await capture(page, testInfo, 'list'))
  expect(responsive.every((item) => !item['1440'] && !item['375'])).toBe(true)
  expect(failures).toEqual([])
})

test('合成缺失字段（非真实后端）：40001 返回核对页且不补剂量或单位', async ({ page }) => {
  const api = await openSyntheticPage(page, 'missing')
  await createDraft(page, false)
  await page.locator('.medication-review-checkbox input').check()
  await page.getByRole('button', { name: '确认已有医嘱并进行安全初筛', exact: true }).click()
  await expect(page.getByRole('region', { name: '医嘱逐项确认' })).toBeVisible()
  await expect(page.locator('.missing-fields-alert')).toContainText('剂量数值')
  await expect(page.locator('.missing-fields-alert')).toContainText('剂量原单位')
  await expect(page.locator('.medication-result-surface')).toHaveCount(0)
  expect(api.getCreateBody()).toMatchObject({ dose_value: null, unit: null })
})

test('合成高风险（非真实后端）：urgent 阻断、不确认、不生成计划并原样展示固定回复', async ({ page }, testInfo) => {
  const failures = collectRuntimeFailures(page)
  const api = await openSyntheticPage(page, 'blocked')
  await createDraft(page, true)
  await page.locator('.medication-review-checkbox input').check()
  await page.getByRole('button', { name: '确认已有医嘱并进行安全初筛', exact: true }).click()
  await expect(page.getByRole('heading', { name: '高风险阻断', exact: true })).toBeVisible()
  await expect(page.getByText('计划无法生成', { exact: true })).toBeVisible()
  await expect(page.getByText('相互作用', { exact: true })).toBeVisible()
  await expect(page.getByText('请联系医生或药师确认后再使用', { exact: true }).first()).toBeVisible()
  await expect(page.getByRole('button', { name: /继续确认|绕过|调整剂量|停药|换药|加量|续方/ })).toHaveCount(0)
  expect(api.getConfirmRequests()).toBe(0)
  await page.getByLabel('用药咨询问题', { exact: true }).fill('请医生核对这条既有医嘱。')
  await page.getByRole('button', { name: '提交咨询问题', exact: true }).click()
  await expect(page.getByText(fixedReply, { exact: true })).toBeVisible()
  await capture(page, testInfo, 'blocked')
  expect(failures).toEqual([])
})

test('合成照护者（非真实后端）：已授权只读，403 后隐藏旧记录且不重复请求', async ({ page }, testInfo) => {
  const api = await openSyntheticPage(page, 'caregiver', '/medications')
  await expect(page.getByText(baseOrder.name, { exact: true })).toBeVisible()
  await expect(page.getByText(/照护者只读/).first()).toBeVisible()
  await expect(page.getByRole('link', { name: /录入既有医嘱/ })).toHaveCount(0)
  await capture(page, testInfo, 'caregiver-readonly')

  api.denyReads()
  await page.getByRole('button', { name: /刷新/ }).click()
  await expect(page.getByRole('heading', { name: '暂无访问权限', exact: true })).toBeVisible()
  await expect(page.getByText(baseOrder.name, { exact: true })).toHaveCount(0)
  expect(api.getMedicationReadRequests()).toBe(2)
  await page.waitForTimeout(150)
  expect(api.getMedicationReadRequests()).toBe(2)

  await openSyntheticPage(page, 'unshared', '/medications')
  await expect(page.getByRole('heading', { name: '暂无访问权限', exact: true })).toBeVisible()
  await expect(page.getByText('该成员未向你开放用药数据，可联系成员本人调整共享范围。')).toBeVisible()
})


async function measureAdherenceChart(page: Page) {
  return page.evaluate(() => {
    const container = document.querySelector<HTMLElement>('.adherence-chart')
    const canvas = container?.querySelector<HTMLCanvasElement>('canvas')
    if (!container || !canvas) throw new Error('依从性图表尚未完成渲染')
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: window.innerWidth,
      containerWidth: container.getBoundingClientRect().width,
      canvasCssWidth: canvas.getBoundingClientRect().width,
      canvasBackingWidth: canvas.width / window.devicePixelRatio,
    }
  })
}

test('合成依从性（非真实后端）：桌面与窄屏反复切换不溢出且画布同步缩放', async ({ page }) => {
  const failures = collectRuntimeFailures(page)
  await page.setViewportSize({ width: 1440, height: 1000 })
  await openSyntheticPage(page, 'success', '/medications/adherence')
  await expect(page.locator('.adherence-chart canvas')).toBeVisible()

  for (const width of [1440, 375, 1440, 375, 1440, 375]) {
    await page.setViewportSize({ width, height: width === 1440 ? 1000 : 812 })
    const immediate = await measureAdherenceChart(page)
    expect(immediate.documentWidth).toBeLessThanOrEqual(width + 1)
    expect(immediate.viewportWidth).toBe(width)
    expect(immediate.canvasCssWidth).toBeLessThanOrEqual(immediate.containerWidth + 1)
    await expect.poll(async () => {
      const measured = await measureAdherenceChart(page)
      return Math.abs(measured.canvasBackingWidth - measured.containerWidth)
    }, { timeout: 1_500 }).toBeLessThanOrEqual(1)
  }
  expect(failures).toEqual([])
})
