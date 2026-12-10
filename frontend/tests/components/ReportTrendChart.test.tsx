import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import type { EChartsOption } from 'echarts'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getReportTrends } from '../../src/api/report'
import { ReportTrends, TrendChart } from '../../src/features/reports/ReportTrendChart'
import { parseReferenceRange } from '../../src/features/reports/reportTrendUtils'
import type { components } from '../../src/types/api'

const chart = vi.hoisted(() => ({ current: null as unknown }))

vi.mock('echarts-for-react/lib/core', () => ({
  default: ({ option }: { option: EChartsOption }) => {
    chart.current = option
    return <div data-testid="trend-chart-canvas" aria-label="ECharts 趋势图" />
  },
}))
vi.mock('../../src/api/report', () => ({ getReportTrends: vi.fn() }))

const trend: components['schemas']['ReportTrend'] = {
  indicator: 'alt',
  name: '丙氨酸氨基转移酶',
  yoy_change: 5,
  yoy_percent: 9.090909,
  consecutive_out_of_range: 2,
  points: [
    { report_date: '2025-11-20', value: 60, unit: 'U/L', flag: 'high', reference_range: '7-40', reference_unit: 'U/L' },
    { report_date: '2024-11-20', value: 55, unit: 'U/L', flag: 'high', reference_range: '7-40', reference_unit: 'U/L' },
  ],
}

beforeEach(() => {
  chart.current = null
  vi.clearAllMocks()
})

describe('报告历年趋势', () => {
  it('按报告日期排序，显示单位、同比与原参考区间背景带', () => {
    render(<TrendChart trend={trend} />)
    expect(screen.getByTestId('trend-chart-canvas')).toBeVisible()
    expect(screen.getByText('同比 +5 U/L（+9.1%）')).toBeVisible()
    expect(screen.getByText(/报告日期 2024-11-20、2025-11-20/)).toBeVisible()
    expect(chart.current).toMatchObject({
      xAxis: { data: ['2024-11-20', '2025-11-20'], name: '数据来源报告日期' },
      yAxis: { name: '结果（U/L）' },
      series: [{ markArea: { data: [[{ yAxis: 7 }, { yAxis: 40 }]] } }],
    })
    expect(screen.getAllByText('该指标高于参考范围', { exact: false })).toHaveLength(2)
  })

  it('只解析完整、顺序合法的数字区间，不推断其他医学范围', () => {
    expect(parseReferenceRange(' 7～40 ')).toEqual([7, 40])
    expect(parseReferenceRange('-2.5 - 3.5')).toEqual([-2.5, 3.5])
    expect(parseReferenceRange('40-7')).toBeNull()
    expect(parseReferenceRange('<5.0')).toBeNull()
    expect(parseReferenceRange(null)).toBeNull()
  })

  it('单个数据点或没有历史项目时明确显示无法对比趋势', async () => {
    const { unmount } = render(<TrendChart trend={{ ...trend, points: [trend.points[0]], yoy_change: null, yoy_percent: null }} />)
    expect(screen.getByText('暂无历史数据，无法对比趋势')).toBeVisible()
    expect(screen.queryByTestId('trend-chart-canvas')).not.toBeInTheDocument()
    unmount()

    vi.mocked(getReportTrends).mockResolvedValue({ items: [] })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <ReportTrends reportId="report-synthetic" memberId="member-synthetic" />
      </QueryClientProvider>,
    )
    expect(await screen.findByText('暂无历史数据，无法对比趋势')).toBeVisible()
  })
})
