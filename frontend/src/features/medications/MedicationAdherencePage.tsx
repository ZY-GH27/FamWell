import { BarChartOutlined, ReloadOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, DatePicker, Segmented, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useMemo, useRef, useState } from 'react'
import { getMedicationAdherence } from '@/api/medication'
import { ReactECharts } from '@/components/Chart'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import { MedicationPageHeader, MedicationNavigation } from './MedicationPageHeader'
import { MedicationReadOnlyNotice } from './MedicationReadOnlyNotice'
import {
  buildAdherenceSummary,
  formatAdherenceBucketLabel,
  formatRatio,
  medicationPermissionDescription,
  startOfShanghaiDay,
  toHalfOpenIsoRange,
} from './medicationUtils'
import { useMedicationAccess, useMedicationPermissionCleanup } from './useMedicationAccess'

const { RangePicker } = DatePicker

export function MedicationAdherencePage() {
  const memberName = useSessionStore((state) => state.currentMemberName)
  const {
    memberId,
    access,
    canReadMedications,
    canWriteMedications,
    ...accessQuery
  } = useMedicationAccess()
  const [groupBy, setGroupBy] = useState<'day' | 'week'>('day')
  const [dates, setDates] = useState<[Dayjs, Dayjs]>(() => {
    const today = startOfShanghaiDay(dayjs())
    return [today.subtract(6, 'day'), today]
  })
  const range = useMemo(
    () => toHalfOpenIsoRange(dates[0], dates[1].add(1, 'day')),
    [dates],
  )
  const query = useQuery({
    queryKey: ['medicationAdherence', memberId, groupBy, range.from, range.to],
    queryFn: () => getMedicationAdherence({ member_id: memberId!, ...range, group_by: groupBy }),
    enabled: Boolean(memberId && canReadMedications && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useMedicationPermissionCleanup(accessQuery.error, query.error)

  const data = query.isError || query.isFetching ? undefined : query.data
  const chartOption = useMemo(() => ({
    animationDuration: 220,
    color: ['#9fb9c4', '#0f766e'],
    grid: { left: 52, right: 24, top: 52, bottom: 54, containLabel: true },
    legend: { top: 4, data: ['应服数', '已服数'] },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow' },
      formatter: (params: unknown) => {
        const rows = Array.isArray(params) ? params as { marker?: string; seriesName?: string; value?: number }[] : []
        const index = (Array.isArray(params) ? params[0] as { dataIndex?: number } : undefined)?.dataIndex ?? 0
        const bucket = data?.items[index]
        const heading = bucket ? formatAdherenceBucketLabel(bucket.start_date, groupBy) : ''
        return [heading, ...rows.map((row) => `${row.marker ?? ''}${row.seriesName ?? ''}：${row.value ?? 0} 次`), `依从性：${formatRatio(bucket?.ratio ?? null)}`].join('<br/>')
      },
    },
    xAxis: {
      type: 'category',
      data: data?.items.map((item) => formatAdherenceBucketLabel(item.start_date, groupBy)) ?? [],
      axisLabel: { color: '#526966', interval: 0 },
      axisLine: { lineStyle: { color: '#dce7e5' } },
    },
    yAxis: {
      type: 'value',
      minInterval: 1,
      min: 0,
      name: '次数',
      nameTextStyle: { color: '#526966' },
      axisLabel: { color: '#526966' },
      splitLine: { lineStyle: { color: '#eaf0ef' } },
    },
    series: [
      { name: '应服数', type: 'bar', barMaxWidth: 34, data: data?.items.map((item) => item.planned) ?? [] },
      { name: '已服数', type: 'bar', barMaxWidth: 34, data: data?.items.map((item) => item.taken) ?? [] },
    ],
  }), [data, groupBy])
  const chartRef = useRef<React.ComponentRef<typeof ReactECharts> | null>(null)
  const chartContainerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const container = chartContainerRef.current
    if (!container) return
    const resize = () => {
      const chart = chartRef.current?.getEchartsInstance()
      if (chart && !chart.isDisposed()) {
        chart.resize({ width: container.clientWidth, height: 360 })
      }
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(container)
    window.addEventListener('resize', resize)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', resize)
    }
  }, [data?.items.length])

  let content: React.ReactNode
  if (!memberId) {
    content = <EmptyState title="请先选择家庭与成员" />
  } else if (accessQuery.isLoading || accessQuery.isFetching) {
    content = <PageLoading label="正在核对依从性读取权限" />
  } else if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    content = error.permission
      ? <NoPermission description={medicationPermissionDescription(access)} />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />
  } else if (!canReadMedications) {
    content = <NoPermission description={medicationPermissionDescription(access)} />
  } else if (query.isLoading || query.isFetching) {
    content = <PageLoading label="正在按真实计划计算依从性" />
  } else if (query.isError) {
    const error = toErrorViewModel(query.error)
    content = error.permission
      ? <NoPermission description="授权已变化，旧依从性图表和数据已清理。" />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void query.refetch()} />
  } else {
    content = (
      <>
        {!canWriteMedications ? <MedicationReadOnlyNotice /> : null}
        <section className="business-surface adherence-surface">
          <div className="adherence-toolbar">
            <div><h3>服药执行情况</h3><p>周视图以周一为起始；计划时间未到的记录不计入应服分母。</p></div>
            <div>
              <RangePicker
                aria-label="依从性统计日期"
                allowClear={false}
                value={dates}
                onChange={(value) => { if (value?.[0] && value[1]) setDates([value[0], value[1]]) }}
                format="YYYY-MM-DD"
              />
              <Segmented value={groupBy} onChange={(value) => setGroupBy(value as 'day' | 'week')} options={[{ value: 'day', label: '按天' }, { value: 'week', label: '按周（周一起）' }]} />
              <Button icon={<ReloadOutlined />} onClick={() => void query.refetch()}>刷新</Button>
            </div>
          </div>
          <div className="adherence-summary" aria-label="依从性汇总">
            <div><span>应服数</span><strong>{data?.planned ?? 0}</strong><small>已到计划时间</small></div>
            <div><span>已服数</span><strong>{data?.taken ?? 0}</strong><small>实际打卡</small></div>
            <div><span>依从性</span><strong>{formatRatio(data?.ratio ?? null)}</strong><small>{data?.ratio === null ? '无应服，不计算' : '已服 ÷ 应服'}</small></div>
          </div>
          {data && data.items.length > 0 ? (
            <>
              <div ref={chartContainerRef} className="adherence-chart" role="img" aria-label={`按${groupBy === 'day' ? '天' : '周'}展示应服数与已服数柱状图`}>
                <ReactECharts ref={chartRef} option={chartOption} notMerge style={{ height: 360, width: '100%' }} />
              </div>
              <p className="adherence-text-summary" data-testid="adherence-summary-text">{buildAdherenceSummary(data)}</p>
              <div className="adherence-table-wrap">
                <table>
                  <caption>图表对应的可复算次数</caption>
                  <thead><tr><th>{groupBy === 'week' ? '周起始（周一）' : '日期'}</th><th>应服数</th><th>已服数</th><th>依从性</th></tr></thead>
                  <tbody>{data.items.map((item) => <tr key={item.start_date}><td>{item.start_date}</td><td>{item.planned}</td><td>{item.taken}</td><td>{formatRatio(item.ratio)}</td></tr>)}</tbody>
                </table>
              </div>
            </>
          ) : (
            <EmptyState title="暂无应服统计" description={data ? buildAdherenceSummary(data) : '当前范围没有已到计划时间的应服记录，比例保持为空。'} />
          )}
          <div className="adherence-footnote"><BarChartOutlined /><span>统计仅反映计划执行记录，不用于评价治疗效果，也不生成用药调整建议。</span><Tag>真实次数</Tag></div>
        </section>
      </>
    )
  }

  return (
    <div className="business-page medication-page">
      <MedicationPageHeader
        title="用药依从性"
        description={`按天或按周复算 ${memberName ?? '当前成员'} 的应服数、已服数和比例；无应服记录时明确显示未知。`}
      />
      <MedicationNavigation />
      {content}
    </div>
  )
}
