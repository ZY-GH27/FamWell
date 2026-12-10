import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { getFollowUps } from '../../src/api/followup'
import { listMetrics } from '../../src/api/metric'
import { CaregiverTasksPage } from '../../src/features/followups/CaregiverTasksPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/followup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/followup')>()),
  getFollowUps: vi.fn(),
  listCaregiverNotifications: vi.fn(),
  createCaregiverNotification: vi.fn(),
  retryCaregiverNotification: vi.fn(),
}))
vi.mock('../../src/api/metric', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/metric')>()),
  listMetrics: vi.fn(),
}))

type Access = components['schemas']['MemberAccessResponse']['data']
const activeAccess: Access = {
  member_id: 'member-self',
  profile: false,
  reports: 'revoked',
  medications: 'revoked',
  metrics: 'active',
  follow_ups: 'active',
  notifications: 'revoked',
}
const revokedAccess: Access = {
  ...activeAccess,
  metrics: 'revoked',
  follow_ups: 'revoked',
}

function fixture<T>(name: string): T {
  return (JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as { data: T }).data
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolvePromise) => { resolve = resolvePromise })
  return { promise, resolve }
}

function renderPage(queryClient: QueryClient) {
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter><CaregiverTasksPage /></MemoryRouter>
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
  useSessionStore.getState().setCurrentFamily('family-self', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
  vi.mocked(getMemberAccess).mockResolvedValue(activeAccess)
  const tasks = fixture<components['schemas']['FollowUpPage']>('list_follow_ups.json')
  tasks.items[0]!.title = 'D-05-03 合成旧任务'
  vi.mocked(getFollowUps).mockResolvedValue(tasks)
  const metrics = fixture<components['schemas']['MetricPage']>('list_metrics.json')
  metrics.items[0]!.metric_name = 'D-05-03 合成旧指标'
  vi.mocked(listMetrics).mockResolvedValue(metrics)
})

describe('D-05-03 照护者授权复核与缓存清理', () => {
  it('重进复核挂起及撤销响应后均隐藏旧标签、任务和监测，且不重复请求源资料', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const first = renderPage(queryClient)
    expect(await screen.findByText('D-05-03 合成旧任务')).toBeVisible()
    expect(await screen.findByText('D-05-03 合成旧指标')).toBeVisible()
    expect(screen.getByText('随访任务：已获授权')).toBeVisible()
    first.unmount()

    const pending = deferred<Access>()
    vi.mocked(getMemberAccess).mockReturnValueOnce(pending.promise)
    renderPage(queryClient)
    await waitFor(() => expect(getMemberAccess).toHaveBeenCalledTimes(2))

    expect(screen.getByText('正在核对照护者授权')).toBeVisible()
    expect(screen.queryByText('随访任务：已获授权')).not.toBeInTheDocument()
    expect(screen.queryByText('D-05-03 合成旧任务')).not.toBeInTheDocument()
    expect(screen.queryByText('D-05-03 合成旧指标')).not.toBeInTheDocument()
    expect(getFollowUps).toHaveBeenCalledTimes(1)
    expect(listMetrics).toHaveBeenCalledTimes(1)

    await act(async () => { pending.resolve(revokedAccess) })
    const scopes = await screen.findByLabelText('成员授权范围')
    expect(within(scopes).getByText('随访任务：未获授权')).toBeVisible()
    expect(screen.queryByText('D-05-03 合成旧任务')).not.toBeInTheDocument()
    expect(screen.queryByText('D-05-03 合成旧指标')).not.toBeInTheDocument()
    expect(getFollowUps).toHaveBeenCalledTimes(1)
    expect(listMetrics).toHaveBeenCalledTimes(1)
  }, 15_000)
})
