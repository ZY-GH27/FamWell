import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { BusinessError } from '../../src/api/client'
import { createMetric } from '../../src/api/metric'
import { MetricEntryPage } from '../../src/features/monitoring/MetricEntryPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/metric', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/metric')>()),
  createMetric: vi.fn(),
  previewSimulatedMetrics: vi.fn(),
  listMetrics: vi.fn(),
  getMetricTrends: vi.fn(),
}))

type Metric = components['schemas']['Metric']
const baseMetric = (JSON.parse(
  readFileSync(resolve(process.cwd(), '../docs/api/mock/create_metric.json'), 'utf8'),
) as { data: Metric }).data

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <MemoryRouter>
        <MetricEntryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function fillBloodPressure(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText('收缩压'), '190')
  await user.type(screen.getByLabelText('舒张压'), '110')
  await user.type(screen.getByLabelText('心率'), '96')
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-self',
    username: 'synthetic-self',
    display_name: '合成本人',
    roles: ['self'],
  })
  useSessionStore.getState().setCurrentFamily('family-self', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
  vi.mocked(getMemberAccess).mockResolvedValue({
    member_id: 'member-self',
    profile: true,
    reports: 'active',
    medications: 'active',
    metrics: 'active',
    follow_ups: 'active',
    notifications: 'active',
  })
})

describe('FE-05 监测录入校验与质量提示', () => {
  it('必填值缺失时阻止请求，并在提交前说明质量检查', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(await screen.findByText('提交前后都保留质量核对')).toBeInTheDocument()
    expect(screen.getByText(/疑似 mg\/dL 只提示核对，不会自动换算/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '提交监测记录' }))
    expect(await screen.findByText('请输入收缩压')).toBeInTheDocument()
    expect(screen.getByText('请输入舒张压')).toBeInTheDocument()
    expect(screen.getByText('请输入心率')).toBeInTheDocument()
    expect(createMetric).not.toHaveBeenCalled()
  }, 15_000)

  it('50001 展示原始质量 issues，不把疑似单位错误换算后写入', async () => {
    const user = userEvent.setup()
    vi.mocked(createMetric).mockRejectedValue(new BusinessError(
      50001,
      '原始值未通过质量检查',
      'request-quality',
      { issues: [{ code: 'suspected_unit', message: '疑似 mg/dL，请核对原单位' }] },
      422,
    ))
    renderPage()
    await user.click(await screen.findByRole('button', { name: '体重', exact: true }))
    await user.type(screen.getByLabelText('体重'), '160')
    await user.click(screen.getByRole('button', { name: '提交监测记录' }))

    expect(await screen.findByText('疑似 mg/dL，请核对原单位')).toBeInTheDocument()
    expect(screen.getByText('未写入')).toBeInTheDocument()
    expect(createMetric).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createMetric).mock.calls[0]![0]).toMatchObject({ value: 160, unit: 'kg' })
  }, 15_000)
})

describe('FE-05 急症录入中断', () => {
  it('收缩压成功响应为 emergency 时，不再请求舒张压和心率', async () => {
    const user = userEvent.setup()
    vi.mocked(createMetric).mockResolvedValue({
      ...baseMetric,
      metric_id: 'metric-emergency-success',
      type: 'blood_pressure_systolic',
      metric_name: '收缩压',
      value: 190,
      unit: 'mmHg',
      risk_level: 'emergency',
      need_human_review: true,
      risk_alert: {
        risk_level: 'emergency',
        need_human_review: true,
        rule_id: 'synthetic-emergency',
        message: '立即拨打 120 或前往急诊',
        agent_skipped: true,
      },
    })
    renderPage()
    await fillBloodPressure(user)
    await user.click(screen.getByRole('button', { name: '提交监测记录' }))

    expect(await screen.findByRole('alertdialog', { name: '紧急提示' })).toBeVisible()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute('href', 'tel:120')
    expect(screen.getByRole('button', { name: '我已知晓' })).toBeInTheDocument()
    expect(createMetric).toHaveBeenCalledTimes(1)
    expect(vi.mocked(createMetric).mock.calls[0]![0].type).toBe('blood_pressure_systolic')
    expect(screen.getAllByText('急症中断，未发起此请求。')).toHaveLength(2)
  }, 15_000)

  it('收缩压 422 仍返回 emergency 时，同样终止后续请求', async () => {
    const user = userEvent.setup()
    vi.mocked(createMetric).mockRejectedValue(new BusinessError(
      50001,
      '记录拒收但命中急症规则',
      'request-emergency-422',
      { risk_alert: { risk_level: 'emergency' } },
      422,
    ))
    renderPage()
    await fillBloodPressure(user)
    await user.click(screen.getByRole('button', { name: '提交监测记录' }))

    expect(await screen.findByRole('alertdialog', { name: '紧急提示' })).toBeVisible()
    expect(screen.getByText(/即使记录被拒收，后端仍返回急症信号/)).toBeInTheDocument()
    expect(createMetric).toHaveBeenCalledTimes(1)
    expect(screen.getAllByText('急症中断，未发起此请求。')).toHaveLength(2)
  }, 15_000)
})
