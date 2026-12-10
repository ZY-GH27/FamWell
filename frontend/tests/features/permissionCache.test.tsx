import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { BusinessError } from '../../src/api/client'
import { pageDefinitions } from '../../src/app/pageDefinitions'
import { HomePage } from '../../src/features/home/HomePage'
import { PrototypePage } from '../../src/features/shared/PrototypePage'
import { usePageQuery, type PageData } from '../../src/features/shared/usePageQuery'
import type { components } from '../../src/types/api'

vi.mock('../../src/features/shared/usePageQuery', () => ({ usePageQuery: vi.fn() }))

function fixture<T>(name: string): T {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as T
}

function permissionErrorResult(data: PageData): ReturnType<typeof usePageQuery> {
  return {
    data,
    error: new BusinessError(20002, '没有操作权限', 'req-permission-test', {}, 403),
    isError: true,
    isLoading: false,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof usePageQuery>
}

function expectNoStaleEmergency() {
  expect(screen.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
  expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  expect(screen.queryByText('紧急：请立即拨打 120 或前往急诊')).not.toBeInTheDocument()
  expect(
    screen.queryByText('紧急流程已中断普通操作，请优先采取紧急行动。'),
  ).not.toBeInTheDocument()
  expect(screen.queryByText('该结果需要医生或药师确认')).not.toBeInTheDocument()
}

describe('授权错误与缓存展示优先级', () => {
  it('首页重取 403 后隐藏缓存的 Dashboard emergency', () => {
    const response =
      fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')
    response.data.risk_level = 'emergency'
    response.data.need_human_review = true
    vi.mocked(usePageQuery).mockReturnValue(permissionErrorResult(response.data))

    render(
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>,
    )

    expectNoStaleEmergency()
    expect(screen.queryByText('今日用药')).not.toBeInTheDocument()
  })

  it('监测页重取 403 后隐藏缓存的 Metric emergency', () => {
    const response =
      fixture<components['schemas']['MetricPageResponse']>('list_metrics.json')
    response.data.items[0]!.risk_level = 'emergency'
    response.data.items[0]!.need_human_review = true
    vi.mocked(usePageQuery).mockReturnValue(permissionErrorResult(response.data))
    const definition = pageDefinitions.find((item) => item.path === '/metrics')!

    render(
      <MemoryRouter>
        <PrototypePage definition={definition} />
      </MemoryRouter>,
    )

    expectNoStaleEmergency()
    expect(screen.queryByText('静息心率')).not.toBeInTheDocument()
  })

  it('报告重新核对挂起时不渲染旧列表、风险或人工复核内容', () => {
    const response =
      fixture<components['schemas']['ReportSummaryPageResponse']>('list_reports.json')
    const reportTitle = response.data.items[0]!.title
    vi.mocked(usePageQuery).mockReturnValue({
      data: response.data,
      error: null,
      isError: false,
      isLoading: false,
      isFetching: true,
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof usePageQuery>)
    const definition = pageDefinitions.find((item) => item.path === '/reports')!

    render(
      <MemoryRouter>
        <PrototypePage definition={definition} />
      </MemoryRouter>,
    )

    expect(screen.getByText('正在加载，请稍候')).toBeVisible()
    expect(screen.queryByText(reportTitle)).not.toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.queryByText('该结果需要医生或药师确认')).not.toBeInTheDocument()
  })

  it('首页复核期间保持中断，同记录不重弹且新记录重弹', async () => {
    const user = userEvent.setup()
    const first = fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')
    first.data.latest_metrics[0]!.risk_level = 'emergency'
    const renderPage = () => <MemoryRouter><HomePage /></MemoryRouter>
    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data))
    const { rerender } = render(renderPage())
    await user.click(screen.getByRole('button', { name: '我已知晓' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data, true))
    rerender(renderPage())
    expect(screen.getByRole('region', { name: '紧急状态' })).toBeVisible()
    expect(screen.queryByRole('link', { name: '查看当前成员档案' })).not.toBeInTheDocument()

    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data))
    rerender(renderPage())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    const next = structuredClone(first)
    next.data.latest_metrics[0]!.metric_id = '00000000-0000-4000-8000-000000000091'
    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(next.data))
    rerender(renderPage())
    expect(await screen.findByRole('alertdialog', { name: '紧急提示' })).toBeVisible()
  })

  it('监测复核期间保持中断，同记录不重弹且新记录重弹', async () => {
    const user = userEvent.setup()
    const first = fixture<components['schemas']['MetricPageResponse']>('list_metrics.json')
    first.data.items[0]!.risk_level = 'emergency'
    const definition = pageDefinitions.find((item) => item.path === '/metrics')!
    const renderPage = () => <MemoryRouter><PrototypePage definition={definition} /></MemoryRouter>
    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data))
    const { rerender } = render(renderPage())
    await user.click(screen.getByRole('button', { name: '我已知晓' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data, true))
    rerender(renderPage())
    expect(screen.getByRole('region', { name: '紧急状态' })).toBeVisible()
    expect(screen.queryByRole('link', { name: '查看监测趋势' })).not.toBeInTheDocument()

    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(first.data))
    rerender(renderPage())
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    const next = structuredClone(first)
    next.data.items[0]!.metric_id = '00000000-0000-4000-8000-000000000091'
    vi.mocked(usePageQuery).mockReturnValue(activeEmergencyResult(next.data))
    rerender(renderPage())
    expect(await screen.findByRole('alertdialog', { name: '紧急提示' })).toBeVisible()
  })
})

function activeEmergencyResult(data: PageData, isFetching = false): ReturnType<typeof usePageQuery> {
  return {
    data,
    error: null,
    isError: false,
    isLoading: false,
    isFetching,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof usePageQuery>
}
