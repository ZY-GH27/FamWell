import { expect, test, type Page } from '@playwright/test'
import { API, apiLogin, FAMILY_ID, loginPage, resetDemo, SUBJECT_ID } from './support'

async function navigate(page: Page, href: string) {
  await page.locator(`.sidebar a[href="${href}"]`).click()
  await expect(page).toHaveURL(new RegExp(`${href}$`))
}

const member = { family_id: FAMILY_ID, member_id: SUBJECT_ID }

test('阶段 5：真实持续异常数据与监测录入界面', async ({ page, request }, testInfo) => {
  await resetDemo(request)
  const token = await apiLogin(request, 'zhangjianguo')
  const headers = { Authorization: `Bearer ${token}` }
  const simulation = await request.post(`${API}/metrics/simulation`, { headers, data: { ...member, scenario: 'sustained_high' } })
  expect(simulation.status()).toBe(200)
  const { data } = await simulation.json()
  const readings = data.measurements.filter((item: { type: string }) => item.type === 'blood_pressure_systolic')
  const levels: string[] = []
  for (const reading of readings) {
    const response = await request.post(`${API}/metrics`, { headers, data: { ...member, ...reading } })
    expect(response.status()).toBe(201)
    const saved = (await response.json()).data
    expect(saved.source).toBe('simulated_device')
    levels.push(saved.risk_level)
  }
  expect(levels).toEqual(['attention', 'attention', 'urgent', 'urgent'])
  const repeats = await request.post(`${API}/metrics`, { headers, data: { ...member, ...readings.at(-1) } })
  expect((await repeats.json()).data.duplicate).toBe(true)
  const trends = await request.get(`${API}/metrics/trends?member_id=${SUBJECT_ID}&type=blood_pressure_systolic`, { headers })
  expect((await trends.json()).data.points).toHaveLength(4)
  const record = (await repeats.json()).data
  const shanghai = new Date(new Date(record.measured_at).getTime() + 8 * 3600000)
  shanghai.setUTCDate(shanghai.getUTCDate() - ((shanghai.getUTCDay() + 6) % 7))
  const report = await request.get(`${API}/reports/weekly?member_id=${SUBJECT_ID}&week=${shanghai.toISOString().slice(0, 10)}`, { headers })
  expect(report.status()).toBe(200)
  const stats = (await report.json()).data.statistics.find((stat: { type: string }) => stat.type === 'blood_pressure_systolic')
  expect(stats.record_ids).toContain(record.metric_id)
  expect(stats.mean).toBe(151)

  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/metrics')
  await page.locator('.care-subnav a[href="/metrics/entry"]').click()
  await expect(page.getByRole('heading', { name: '录入一段可核对的测量', exact: true })).toBeVisible()
  await expect(page.getByText('提交前后都保留质量核对')).toBeVisible()
  await expect(page.getByRole('spinbutton')).toHaveCount(3)
  await expect(page.getByLabel('收缩压', { exact: true })).toBeVisible()
  await expect(page.getByLabel('舒张压', { exact: true })).toBeVisible()
  await expect(page.getByLabel('心率', { exact: true })).toBeVisible()
  await expect(page.getByText('mmHg', { exact: true }).first()).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('FE-05-entry.png'), fullPage: true })
})

test('阶段 5：真实问卷、PDF 授权与慢病计划界面', async ({ page, request }, testInfo) => {
  await resetDemo(request)
  const owner = { Authorization: `Bearer ${await apiLogin(request, 'zhangjianguo')}` }
  const helper = { Authorization: `Bearer ${await apiLogin(request, 'zhangming')}` }
  const today = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10)
  const plan = await request.post(`${API}/chronic-plans`, { headers: owner, data: {
    ...member, condition_name: '阶段五合成随访', start_date: today, review_date: today,
    doctor_goal: [{ metric_type: 'weight', target_value: 68, unit: 'kg', source: 'doctor_instruction' }],
  } })
  expect(plan.status()).toBe(201)
  const tasks = await request.get(`${API}/follow-ups?member_id=${SUBJECT_ID}`, { headers: helper })
  expect(tasks.status()).toBe(200)
  const taskId = (await tasks.json()).data.items.find((task: { title: string }) => task.title === '慢病计划复查').id
  const questionnaire = `${API}/follow-ups/${taskId}/questionnaire`
  const answers = { answers: { monitored_as_planned: true, review_scheduled: false, concerns_for_doctor: ['复查需要准备哪些资料？'] } }
  expect((await request.post(questionnaire, { headers: helper, data: answers })).status()).toBe(403)
  expect((await request.post(questionnaire, { headers: owner, data: answers })).status()).toBe(200)
  const read = await request.get(questionnaire, { headers: helper })
  expect((await read.json()).data.summary.need_human_review).toBe(true)
  const now = new Date()
  const pack = await request.post(`${API}/visit-packages`, { headers: owner, data: {
    ...member, from: new Date(now.getTime() - 30 * 86400000).toISOString(), to: now.toISOString(),
  } })
  expect(pack.status()).toBe(201)
  const pdfPath = `${API}/visit-packages/${(await pack.json()).data.id}/download`
  const pdf = await request.get(`${pdfPath}?download=false`, { headers: owner })
  expect(pdf.status()).toBe(200)
  expect(pdf.headers()['content-disposition']).toMatch(/^inline;/)
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-')
  expect((await request.get(pdfPath, { headers: helper })).status()).toBe(403)

  await loginPage(page, 'zhangjianguo')
  await navigate(page, '/follow-ups')
  await expect(page.getByRole('heading', { name: '把医生的目标，放进日常照护', exact: true })).toBeVisible()
  await expect(page.getByText('阶段五合成随访', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '新建慢病计划', exact: true })).toBeVisible()
  await expect(page.getByText('目标值来自医生医嘱', { exact: true }).first()).toBeVisible()
  await expect(page.getByText('68 kg', { exact: true })).toBeVisible()
  await page.screenshot({ path: testInfo.outputPath('FE-05-plans.png'), fullPage: true })
})
