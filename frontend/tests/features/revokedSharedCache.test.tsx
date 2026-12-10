import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { BusinessError } from '../../src/api/client'
import { listChronicPlans } from '../../src/api/followup'
import { listMetrics } from '../../src/api/metric'
import { ChronicPlansPage } from '../../src/features/followups/ChronicPlansPage'
import { MetricListPage } from '../../src/features/monitoring/MetricListPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/metric', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/metric')>()),
  listMetrics: vi.fn(),
}))
vi.mock('../../src/api/followup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/followup')>()),
  listChronicPlans: vi.fn(),
  createChronicPlan: vi.fn(),
}))

type Access = Awaited<ReturnType<typeof getMemberAccess>>
type MetricPage = Awaited<ReturnType<typeof listMetrics>>
type ChronicPlanPage = Awaited<ReturnType<typeof listChronicPlans>>

const activeAccess: Access = {
  member_id: 'member-shared',
  profile: false,
  reports: 'active',
  medications: 'unshared',
  metrics: 'active',
  follow_ups: 'active',
  notifications: 'active',
}
const metrics = (JSON.parse(
  readFileSync(resolve(process.cwd(), '../docs/api/mock/list_metrics.json'), 'utf8'),
) as components['schemas']['MetricPageResponse']).data
const chronicPlans: ChronicPlanPage = {
  items: [{
    id: 'plan-shared',
    member_id: 'member-shared',
    condition_name: '阶段 7 撤权验证合成慢病计划',
    doctor_goal: [{
      metric_type: 'weight',
      target_value: 68,
      unit: 'kg',
      source: 'doctor_instruction',
      instruction_note: null,
    }],
    start_date: '2026-12-01',
    review_date: null,
    status: 'active',
    created_by: 'user-owner',
    created_at: '2026-12-01T08:00:00+08:00',
    updated_at: '2026-12-01T08:00:00+08:00',
  }],
  page: 1,
  page_size: 100,
  total: 1,
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function newClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
}

function renderWithClient(client: QueryClient, children: ReactNode) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-caregiver',
    username: 'synthetic-caregiver',
    display_name: '合成照护者',
    roles: ['caregiver'],
  })
  useSessionStore.getState().setCurrentFamily('family-shared', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-shared', '合成成员')
})

afterEach(() => {
  useSessionStore.getState().clearSession()
})

describe('D-07-06 监测记录撤权与复核', () => {
  it('离开后返回先复核权限，挂起及 revoked 后均隐藏旧记录且不发起新读取', async () => {
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listMetrics).mockResolvedValue(metrics as MetricPage)
    const first = renderWithClient(client, <MetricListPage />)
    expect(await screen.findByText('静息心率', { exact: true })).toBeVisible()
    first.unmount()

    const secondAccess = deferred<Access>()
    vi.mocked(getMemberAccess).mockReturnValueOnce(secondAccess.promise)
    const second = renderWithClient(client, <MetricListPage />)
    await waitFor(() => expect(getMemberAccess).toHaveBeenCalledTimes(2))
    expect(screen.getByText('正在核对监测记录权限')).toBeVisible()
    expect(screen.queryByText('静息心率', { exact: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '录入监测' })).not.toBeInTheDocument()
    expect(listMetrics).toHaveBeenCalledTimes(1)

    await act(async () => {
      secondAccess.resolve({ ...activeAccess, metrics: 'revoked' })
      await secondAccess.promise
    })
    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(screen.queryByText('静息心率', { exact: true })).not.toBeInTheDocument()
    expect(listMetrics).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(client.getQueryData(['metrics', 'member-shared', 1])).toBeUndefined()
    })
    second.unmount()
    client.clear()
  })

  it('权限复核超时隐藏缓存，重新加载成功后恢复原记录', async () => {
    const user = userEvent.setup()
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listMetrics).mockResolvedValue(metrics as MetricPage)
    const first = renderWithClient(client, <MetricListPage />)
    expect(await screen.findByText('静息心率', { exact: true })).toBeVisible()
    first.unmount()

    vi.mocked(getMemberAccess)
      .mockRejectedValueOnce(new BusinessError(10001, '请求超时，请检查网络后重试', 'req-access-timeout', {}, 504))
      .mockResolvedValueOnce(activeAccess)
    renderWithClient(client, <MetricListPage />)
    expect(await screen.findByRole('heading', { name: '请求超时' })).toBeVisible()
    expect(screen.getByText('req-access-timeout')).toBeVisible()
    expect(screen.queryByText('静息心率', { exact: true })).not.toBeInTheDocument()
    expect(listMetrics).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: '重新加载' }))
    expect(await screen.findByText('静息心率', { exact: true })).toBeVisible()
    expect(getMemberAccess).toHaveBeenCalledTimes(3)
    // 已复核授权后可恢复原缓存，无需为超时恢复重复读取敏感记录。
    expect(listMetrics).toHaveBeenCalledTimes(1)
    client.clear()
  })
})

describe('D-07-07 慢病计划撤权与只读边界', () => {
  it('复核挂起隐藏计划、目标及授权提示，revoked 后清理缓存且不读取计划', async () => {
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listChronicPlans).mockResolvedValue(chronicPlans)
    const first = renderWithClient(client, <ChronicPlansPage />)
    expect(await screen.findByText('阶段 7 撤权验证合成慢病计划')).toBeVisible()
    expect(screen.getByText('未补充医嘱备注')).toBeVisible()
    expect(screen.getByText('照护者只读视图')).toBeVisible()
    expect(screen.queryByRole('button', { name: '新建慢病计划' })).not.toBeInTheDocument()
    first.unmount()

    const secondAccess = deferred<Access>()
    vi.mocked(getMemberAccess).mockReturnValueOnce(secondAccess.promise)
    const second = renderWithClient(client, <ChronicPlansPage />)
    await waitFor(() => expect(getMemberAccess).toHaveBeenCalledTimes(2))
    expect(screen.getByText('正在核对慢病计划权限')).toBeVisible()
    expect(screen.queryByText('阶段 7 撤权验证合成慢病计划')).not.toBeInTheDocument()
    expect(screen.queryByText('未补充医嘱备注')).not.toBeInTheDocument()
    expect(screen.queryByText('照护者只读视图')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '新建慢病计划' })).not.toBeInTheDocument()
    expect(listChronicPlans).toHaveBeenCalledTimes(1)

    await act(async () => {
      secondAccess.resolve({ ...activeAccess, follow_ups: 'revoked' })
      await secondAccess.promise
    })
    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(screen.queryByText('阶段 7 撤权验证合成慢病计划')).not.toBeInTheDocument()
    expect(screen.queryByText('未补充医嘱备注')).not.toBeInTheDocument()
    expect(listChronicPlans).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(client.getQueryData(['chronicPlans', 'member-shared'])).toBeUndefined()
    })
    second.unmount()
    client.clear()
  })

  it('权限复核超时隐藏旧计划，重新加载成功后恢复只读内容', async () => {
    const user = userEvent.setup()
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listChronicPlans).mockResolvedValue(chronicPlans)
    const first = renderWithClient(client, <ChronicPlansPage />)
    expect(await screen.findByText('阶段 7 撤权验证合成慢病计划')).toBeVisible()
    first.unmount()

    vi.mocked(getMemberAccess)
      .mockRejectedValueOnce(new BusinessError(10001, '请求超时，请检查网络后重试', 'req-plan-access-timeout', {}, 504))
      .mockResolvedValueOnce(activeAccess)
    renderWithClient(client, <ChronicPlansPage />)
    expect(await screen.findByRole('heading', { name: '请求超时' })).toBeVisible()
    expect(screen.getByText('req-plan-access-timeout')).toBeVisible()
    expect(screen.queryByText('阶段 7 撤权验证合成慢病计划')).not.toBeInTheDocument()
    expect(screen.queryByText('未补充医嘱备注')).not.toBeInTheDocument()
    expect(screen.queryByText('照护者只读视图')).not.toBeInTheDocument()
    expect(listChronicPlans).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: '重新加载' }))
    expect(await screen.findByText('阶段 7 撤权验证合成慢病计划')).toBeVisible()
    expect(screen.getByText('照护者只读视图')).toBeVisible()
    expect(getMemberAccess).toHaveBeenCalledTimes(3)
    // 已复核授权后可恢复原缓存，无需为超时恢复重复读取慢病计划。
    expect(listChronicPlans).toHaveBeenCalledTimes(1)
    client.clear()
  })

  it('切换成员立即隐藏旧计划，新成员撤权后不发起计划读取', async () => {
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listChronicPlans).mockResolvedValue(chronicPlans)
    renderWithClient(client, <ChronicPlansPage />)
    expect(await screen.findByText('阶段 7 撤权验证合成慢病计划')).toBeVisible()

    const switchedAccess = deferred<Access>()
    vi.mocked(getMemberAccess).mockReturnValueOnce(switchedAccess.promise)
    act(() => {
      useSessionStore.getState().setCurrentMember('member-other', '另一合成成员')
    })
    await waitFor(() => expect(getMemberAccess).toHaveBeenCalledTimes(2))
    expect(screen.getByText('正在核对慢病计划权限')).toBeVisible()
    expect(screen.queryByText('阶段 7 撤权验证合成慢病计划')).not.toBeInTheDocument()
    expect(screen.queryByText('未补充医嘱备注')).not.toBeInTheDocument()
    expect(listChronicPlans).toHaveBeenCalledTimes(1)

    await act(async () => {
      switchedAccess.resolve({ ...activeAccess, member_id: 'member-other', follow_ups: 'revoked' })
      await switchedAccess.promise
    })
    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(listChronicPlans).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(client.getQueryData(['chronicPlans', 'member-shared'])).toBeUndefined()
    })
    client.clear()
  })
})

describe('D-07-06 成员切换', () => {
  it('切换成员立即隐藏旧监测，新成员权限确认前不读取业务数据', async () => {
    const client = newClient()
    vi.mocked(getMemberAccess).mockResolvedValueOnce(activeAccess)
    vi.mocked(listMetrics).mockResolvedValue(metrics as MetricPage)
    renderWithClient(client, <MetricListPage />)
    expect(await screen.findByText('静息心率', { exact: true })).toBeVisible()

    const switchedAccess = deferred<Access>()
    vi.mocked(getMemberAccess).mockReturnValueOnce(switchedAccess.promise)
    act(() => {
      useSessionStore.getState().setCurrentMember('member-other', '另一合成成员')
    })
    await waitFor(() => expect(getMemberAccess).toHaveBeenCalledTimes(2))
    expect(screen.getByText('正在核对监测记录权限')).toBeVisible()
    expect(screen.queryByText('静息心率', { exact: true })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '录入监测' })).not.toBeInTheDocument()
    expect(listMetrics).toHaveBeenCalledTimes(1)

    await act(async () => {
      switchedAccess.resolve({ ...activeAccess, member_id: 'member-other', metrics: 'revoked' })
      await switchedAccess.promise
    })
    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(listMetrics).toHaveBeenCalledTimes(1)
    await waitFor(() => {
      expect(client.getQueryData(['metrics', 'member-shared', 1])).toBeUndefined()
    })
    client.clear()
  })
})
