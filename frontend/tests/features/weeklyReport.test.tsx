import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getWeeklyReport } from '../../src/api/followup'
import { listMetrics } from '../../src/api/metric'
import { WeeklyReportPage } from '../../src/features/monitoring/WeeklyReportPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/followup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/followup')>()),
  getWeeklyReport: vi.fn(),
}))
vi.mock('../../src/api/metric', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/metric')>()),
  listMetrics: vi.fn(),
}))

function fixtureData<T>(name: string): T {
  return (JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as { data: T }).data
}

const weekly = fixtureData<components['schemas']['WeeklyReport']>('get_weekly_report.json')
const records = fixtureData<components['schemas']['MetricPage']>('list_metrics.json')

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
  vi.mocked(getWeeklyReport).mockResolvedValue(structuredClone(weekly))
  vi.mocked(listMetrics).mockResolvedValue(structuredClone(records))
})

describe('FE-05 健康周报数字溯源', () => {
  it('点击统计后按 record_ids 显示对应原始记录，无到期计划不显示 0%', async () => {
    const user = userEvent.setup()
    const { container } = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><WeeklyReportPage /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText('张家合成周报')).toBeInTheDocument()
    expect(screen.getByText('无到期计划')).toBeInTheDocument()
    expect(screen.queryByText('0%')).not.toBeInTheDocument()

    const statistic = container.querySelector('.weekly-statistic')
    expect(statistic).not.toBeNull()
    await user.click(statistic as HTMLElement)
    expect(await screen.findByText(/record_ids：00000000-0000-4000-8000-000000000009/)).toBeInTheDocument()
    expect(await screen.findByText('静息心率')).toBeInTheDocument()
    expect(screen.getAllByText('72').length).toBeGreaterThan(0)
    expect(listMetrics).toHaveBeenCalledWith({ member_id: 'member-self', page: 1, page_size: 100 })

    await user.click(screen.getByRole('button', { name: /无到期计划/ }))
    expect(await screen.findByRole('link', { name: '前往用药打卡' })).toHaveAttribute('href', '/medications/checkins')
  })
})
