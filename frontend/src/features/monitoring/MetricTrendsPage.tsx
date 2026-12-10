import { useQuery } from '@tanstack/react-query'
import { Segmented, Select } from 'antd'
import dayjs from 'dayjs'
import { useMemo, useState } from 'react'
import { getMetricTrends, listMetrics } from '@/api/metric'
import { ReactECharts } from '@/components/Chart'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { PageLoading } from '@/components/PageLoading'
import { RiskTag } from '@/components/RiskTag'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { QueryError } from '@/features/shared/QueryError'
import { useSessionStore } from '@/stores/session'
import { formatDateTime } from '@/utils/time'
import { MonitoringPage } from './MonitoringPage'
import {
  buildTrendSeries,
  formatMeasurementCondition,
  getMetricEmergency,
  metricTypeLabels,
  type Metric,
  type MetricType,
} from './monitoringUtils'

const selectableTypes = Object.entries(metricTypeLabels).filter(([type]) => type !== 'other') as [MetricType, string][]

export function MetricTrendsPage() {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const [type, setType] = useState<MetricType>('heart_rate')
  const [days, setDays] = useState(30)
  const range = useMemo(() => ({
    from: dayjs().subtract(days, 'day').startOf('day').toISOString(),
    to: dayjs().add(1, 'day').startOf('day').toISOString(),
  }), [days])
  const trendQuery = useQuery({
    queryKey: ['trends', memberId, type, days],
    queryFn: () => getMetricTrends({ member_id: memberId!, type, ...range }),
    enabled: Boolean(memberId),
  })
  const recordsQuery = useQuery({
    queryKey: ['metrics', memberId, type, 'trend-risk'],
    queryFn: () => listMetrics({ member_id: memberId!, type, page: 1, page_size: 100 }),
    enabled: Boolean(memberId),
  })
  const riskById = useMemo(() => new Map(
    (recordsQuery.data?.items ?? []).map((metric) => [metric.metric_id, metric] as const),
  ), [recordsQuery.data])
  const series = useMemo(() => buildTrendSeries(trendQuery.data?.points ?? []), [trendQuery.data])
  const emergencyKey = recordsQuery.data ? getMetricEmergency(recordsQuery.data.items) : null

  return (
    <MonitoringPage title="趋势不止一条线，也有依据" description="按原单位和血糖条件拆组，异常点使用后端风险记录标记；没有数据时保持空态。">
      <section className="business-surface care-surface">
        <div className="trend-toolbar">
          <Select
            aria-label="趋势指标"
            value={type}
            onChange={setType}
            options={selectableTypes.map(([value, label]) => ({ value, label }))}
          />
          <Segmented
            aria-label="趋势时间范围"
            value={days}
            onChange={(value) => setDays(value as number)}
            options={[{ value: 7, label: '近 7 天' }, { value: 30, label: '近 30 天' }, { value: 90, label: '近 90 天' }]}
          />
        </div>
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && (trendQuery.isLoading || recordsQuery.isLoading) ? <PageLoading label="正在整理趋势与风险记录" /> : null}
        {memberId && trendQuery.isError ? <QueryError error={trendQuery.error} onRetry={() => void trendQuery.refetch()} /> : null}
        {memberId && recordsQuery.isError ? <QueryError error={recordsQuery.error} onRetry={() => void recordsQuery.refetch()} /> : null}
        {trendQuery.isSuccess && recordsQuery.isSuccess && emergencyKey ? (
          <EmergencyInterruption emergencyKey={emergencyKey} needHumanReview={recordsQuery.data.items.some((item) => item.need_human_review)} />
        ) : null}
        {trendQuery.isSuccess && recordsQuery.isSuccess && !emergencyKey && series.length === 0 ? (
          <EmptyState title="该时间范围暂无趋势数据" description="不会用前后记录补齐缺失区间，可调整指标或时间范围。" />
        ) : null}
        {trendQuery.isSuccess && recordsQuery.isSuccess && !emergencyKey && series.length > 0 ? (
          <div className="trend-groups">
            {series.map((group) => {
              const chartData = group.points.map((point) => {
                const risk = point.metric_id ? riskById.get(point.metric_id)?.risk_level : undefined
                const abnormal = risk && risk !== 'info'
                return {
                  value: [point.measured_at, point.value],
                  name: risk ? `后端风险：${risk}` : '风险记录待核对',
                  itemStyle: { color: abnormal ? '#b42318' : '#138177' },
                  symbolSize: abnormal ? 13 : 8,
                }
              })
              return (
                <article className="trend-group" key={group.key}>
                  <div className="trend-group__heading">
                    <div><h3>{metricTypeLabels[trendQuery.data.type]} · {group.label}</h3><p>{group.summary}</p></div>
                    {group.simulated ? <SimulatedBadge /> : null}
                  </div>
                  <ReactECharts
                    className="monitoring-trend-chart"
                    option={{
                      animation: false,
                      grid: { left: 56, right: 24, top: 28, bottom: 54 },
                      tooltip: { trigger: 'axis', valueFormatter: (value: string | number) => `${String(value)} ${group.unit}` },
                      xAxis: { type: 'time', axisLabel: { hideOverlap: true } },
                      yAxis: { type: 'value', name: group.unit, scale: true },
                      series: [{ type: 'line', data: chartData, connectNulls: false, showSymbol: true, lineStyle: { color: '#138177', width: 2 } }],
                    }}
                  />
                  <details className="trend-source-records">
                    <summary>核对本组 {group.points.length} 条原始记录</summary>
                    <div className="care-table-scroll">
                      <table>
                        <thead><tr><th>时间</th><th>原值</th><th>条件</th><th>来源</th><th>规则风险</th></tr></thead>
                        <tbody>
                          {group.points.map((point, index) => {
                            const record: Metric | undefined = point.metric_id ? riskById.get(point.metric_id) : undefined
                            return (
                              <tr key={point.metric_id ?? `${point.measured_at}-${index}`}>
                                <td>{formatDateTime(point.measured_at)}</td>
                                <td><strong>{point.value} {point.unit}</strong></td>
                                <td>{formatMeasurementCondition({ glucose_context: point.glucose_context, measurement_condition: record?.measurement_condition })}</td>
                                <td>{point.source === 'simulated_device' ? <SimulatedBadge /> : '手动录入'}</td>
                                <td>{record ? <RiskTag level={record.risk_level} /> : '未在本次风险页中'}</td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                  </details>
                </article>
              )
            })}
          </div>
        ) : null}
      </section>
    </MonitoringPage>
  )
}
