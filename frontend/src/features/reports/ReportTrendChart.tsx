import { useQuery } from '@tanstack/react-query'
import { Alert, Select, Tag } from 'antd'
import type { EChartsOption } from 'echarts'
import { useEffect, useMemo, useState } from 'react'
import { getReportTrends } from '@/api/report'
import { ReactECharts } from '@/components/Chart'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { parseReferenceRange } from './reportTrendUtils'

type ReportTrend = components['schemas']['ReportTrend']

function formatChange(trend: ReportTrend, unit: string): string {
  if (trend.yoy_change === null) return '暂无可比同期数据'
  const sign = trend.yoy_change > 0 ? '+' : ''
  const percent = trend.yoy_percent === null ? '' : `（${sign}${trend.yoy_percent.toFixed(1)}%）`
  return `同比 ${sign}${trend.yoy_change} ${unit}${percent}`
}

export function TrendChart({ trend }: { trend: ReportTrend }) {
  const points = useMemo(() => [...trend.points].sort((a, b) => a.report_date.localeCompare(b.report_date)), [trend.points])
  const latest = points.at(-1)
  const unit = latest?.unit ?? ''
  const range = parseReferenceRange(latest?.reference_range ?? null)
  const option = useMemo<EChartsOption>(() => ({
    animationDuration: 500,
    grid: { left: 58, right: 28, top: 42, bottom: 54 },
    tooltip: {
      trigger: 'axis',
      valueFormatter: (value) => `${String(value)} ${unit}`,
    },
    xAxis: {
      type: 'category',
      data: points.map((point) => point.report_date),
      name: '数据来源报告日期',
      nameLocation: 'middle',
      nameGap: 36,
      axisLabel: { color: '#526966' },
    },
    yAxis: {
      type: 'value',
      name: `结果（${unit}）`,
      scale: true,
      axisLabel: { color: '#526966' },
      splitLine: { lineStyle: { color: '#eaf0ef' } },
    },
    series: [{
      name: trend.name,
      type: 'line',
      smooth: 0.25,
      symbol: 'circle',
      symbolSize: 10,
      lineStyle: { width: 3, color: '#0f766e' },
      itemStyle: { color: '#0f766e', borderColor: '#fcfefd', borderWidth: 3 },
      data: points.map((point) => ({
        value: point.value,
        itemStyle: point.flag === 'high' || point.flag === 'low' ? { color: '#a3470d' } : undefined,
      })),
      markArea: range ? {
        silent: true,
        itemStyle: { color: 'rgba(19, 129, 119, 0.09)' },
        label: {
          show: true,
          position: 'insideTopRight',
          color: '#526966',
          formatter: `参考区间 ${latest?.reference_range} ${latest?.reference_unit ?? unit}`,
        },
        data: [[{ yAxis: range[0] }, { yAxis: range[1] }]],
      } : undefined,
    }],
  }), [latest, points, range, trend.name, unit])

  if (points.length < 2) {
    return <EmptyState compact title="暂无历史数据，无法对比趋势" description="当前报告指标已保存；积累至少两份同指标、同标准单位的已确认报告后，趋势会在这里显示。" />
  }
  return (
    <div className="report-trend-chart">
      <div className="report-trend-chart__summary">
        <Tag color="teal">{formatChange(trend, unit)}</Tag>
        <span>连续超出参考范围：{trend.consecutive_out_of_range} 次</span>
      </div>
      <ReactECharts option={option} style={{ height: 340, width: '100%' }} notMerge />
      <p className="chart-caption">数据来源：已确认报告，报告日期 {points.map((point) => point.report_date).join('、')}；单位 {unit}。参考区间背景带来自最新原报告{latest?.reference_range ? `（${latest.reference_range} ${latest?.reference_unit}）` : '，原区间未知'}。</p>
      <ul className="trend-accessible-values" aria-label={`${trend.name} 趋势数据`}>
        {points.map((point) => <li key={point.report_date}>{point.report_date}：{point.value} {point.unit}；{point.flag === 'high' ? '该指标高于参考范围' : point.flag === 'low' ? '该指标低于参考范围' : '参考标记见原报告'}。</li>)}
      </ul>
    </div>
  )
}

export function ReportTrends({ reportId, memberId }: { reportId: string; memberId: string }) {
  const [indicator, setIndicator] = useState<string>()
  const query = useQuery({
    queryKey: ['report', 'trends', memberId, reportId],
    queryFn: () => getReportTrends(reportId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const items = useMemo(() => query.data?.items ?? [], [query.data?.items])
  useEffect(() => {
    if (!indicator && items[0]) setIndicator(items[0].indicator)
    if (indicator && !items.some((item) => item.indicator === indicator)) setIndicator(items[0]?.indicator)
  }, [indicator, items])
  const active = items.find((item) => item.indicator === indicator) ?? items[0]

  if (query.isLoading || query.isFetching) return <PageLoading label="正在读取已确认指标趋势" />
  if (query.isError) return <ErrorState message={toErrorViewModel(query.error).message} requestId={toErrorViewModel(query.error).requestId} timeout={toErrorViewModel(query.error).timeout} onRetry={() => void query.refetch()} />
  if (!items.length) {
    return <EmptyState compact title="暂无历史数据，无法对比趋势" description="当前还没有可用于历年对比的已确认指标记录。" />
  }
  return (
    <div className="report-trends">
      <div className="report-trends__toolbar">
        <div><strong>历年指标趋势</strong><span>仅连接相同标准指标与单位，不静默换算或混合不同来源。</span></div>
        {items.length > 1 ? <Select aria-label="选择趋势指标" value={active?.indicator} options={items.map((item) => ({ value: item.indicator, label: item.name }))} onChange={setIndicator} /> : null}
      </div>
      {items.some((item) => item.points.some((point) => !point.reference_range)) ? <Alert type="info" showIcon message="部分原报告参考区间未知，趋势图不会自行补充。" /> : null}
      {active ? <TrendChart trend={active} /> : null}
    </div>
  )
}
