import { FileTextOutlined, RightOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Alert, DatePicker, Drawer, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { getWeeklyReport } from '@/api/followup'
import { listMetrics } from '@/api/metric'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useSessionStore } from '@/stores/session'
import { formatDate, formatDateTime } from '@/utils/time'
import type { components } from '@/types/api'
import { MetricTable } from './MetricTable'
import { getShanghaiWeek, glucoseContextLabels, metricTypeLabels } from './monitoringUtils'

type WeeklyReport = components['schemas']['WeeklyReport']
type WeeklyStatistic = WeeklyReport['statistics'][number]

export function WeeklyReportPage() {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const [week, setWeek] = useState(getShanghaiWeek())
  const [selectedStatistic, setSelectedStatistic] = useState<WeeklyStatistic>()
  const [adherenceOpen, setAdherenceOpen] = useState(false)
  const weeklyQuery = useQuery({
    queryKey: ['weekly', memberId, week],
    queryFn: () => getWeeklyReport({ member_id: memberId!, week }),
    enabled: Boolean(memberId),
  })
  const recordsQuery = useQuery({
    queryKey: ['metrics', memberId, 'weekly-source'],
    queryFn: () => listMetrics({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && selectedStatistic),
  })
  const sourceRecords = selectedStatistic
    ? (recordsQuery.data?.items ?? []).filter((metric) => selectedStatistic.record_ids.includes(metric.metric_id))
    : []
  const missingRecordIds = selectedStatistic
    ? selectedStatistic.record_ids.filter((id) => !sourceRecords.some((metric) => metric.metric_id === id))
    : []
  const data = weeklyQuery.data
  const unavailable = (section: WeeklyReport['unavailable_sections'][number]) => data?.unavailable_sections.includes(section) ?? false

  return (
    <div className="business-page care-page">
      <header className="care-page-header care-page-header--weekly">
        <div className="care-page-header__copy">
          <span className="care-page-header__eyebrow"><FileTextOutlined />一周回顾 · 数字可溯源</span>
          <h2>健康周报</h2>
          <p>按 Asia/Shanghai 周一汇总，统计均值、极值与异常数均来自后端；点击数字核对原始 record_ids。</p>
        </div>
        <Link className="secondary-action" to="/visit-package">整理就诊资料包<RightOutlined /></Link>
      </header>
      <section className="business-surface care-surface weekly-workspace">
        <div className="weekly-toolbar">
          <div><strong>选择所在周</strong><span>请求参数自动转换为上海时区周一</span></div>
          <DatePicker
            aria-label="周报所在周"
            value={dayjs(week)}
            onChange={(value: Dayjs | null) => { if (value) setWeek(getShanghaiWeek(value.toDate())) }}
            allowClear={false}
          />
          <Tag>{week}</Tag>
        </div>
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && weeklyQuery.isLoading ? <PageLoading label="正在生成周报视图" /> : null}
        {memberId && weeklyQuery.isError ? <QueryError error={weeklyQuery.error} onRetry={() => void weeklyQuery.refetch()} /> : null}
        {data?.risk_level === 'emergency' ? <EmergencyInterruption emergencyKey={`weekly:${data.member_id}:${data.week}`} needHumanReview={data.need_human_review} /> : null}
        {data && data.risk_level !== 'emergency' ? (
          <>
            <section className="weekly-summary">
              <div><span>{data.week} 所在周</span><h3>{data.summary}</h3></div>
              {data.need_human_review ? <Alert type="warning" showIcon message="该结果需要医生或药师确认" /> : null}
            </section>
            {data.unavailable_sections.length ? <Alert type="warning" showIcon message="部分栏目未授权或暂不可用" description={`${data.unavailable_sections.join('、')} 不展示假 0，也不沿用旧缓存。`} /> : null}
            <div className="weekly-section-grid">
              <section className="weekly-section weekly-section--metrics">
                <div className="weekly-section__heading"><h3>监测统计</h3><span>{data.statistics.length} 组</span></div>
                {unavailable('metrics') ? <EmptyState compact title="监测栏目未授权或不可用" /> : null}
                {!unavailable('metrics') && data.statistics.length === 0 ? <EmptyState compact title="本周暂无监测统计" /> : null}
                {!unavailable('metrics') ? (
                  <div className="weekly-statistics">
                    {data.statistics.map((statistic) => (
                      <button key={`${statistic.type}-${statistic.glucose_context}-${statistic.unit}`} type="button" className="weekly-statistic" onClick={() => setSelectedStatistic(statistic)}>
                        <span>{metricTypeLabels[statistic.type]}{statistic.glucose_context ? ` · ${glucoseContextLabels[statistic.glucose_context]}` : ''}</span>
                        <strong>{statistic.mean}<small>{statistic.unit} 均值</small></strong>
                        <dl><div><dt>最高</dt><dd>{statistic.highest}</dd></div><div><dt>最低</dt><dd>{statistic.lowest}</dd></div><div><dt>异常</dt><dd>{statistic.abnormal_count}</dd></div></dl>
                        <em>查看 {statistic.record_ids.length} 条原始记录<RightOutlined /></em>
                      </button>
                    ))}
                  </div>
                ) : null}
              </section>
              <section className="weekly-section">
                <div className="weekly-section__heading"><h3>用药依从性</h3></div>
                {unavailable('medications') || !data.medication_adherence ? <EmptyState compact title="用药栏目未授权或不可用" /> : (
                  <button type="button" className="adherence-weekly" onClick={() => setAdherenceOpen(true)}>
                    <strong>{data.medication_adherence.ratio === null ? '无到期计划' : `${Math.round(data.medication_adherence.ratio * 100)}%`}</strong>
                    <span>已服 {data.medication_adherence.taken} / 计划 {data.medication_adherence.planned}</span>
                    <em>查看 {data.medication_adherence.record_ids.length} 个来源标识<RightOutlined /></em>
                  </button>
                )}
              </section>
              <section className="weekly-section">
                <div className="weekly-section__heading"><h3>本周报告</h3><span>{data.reports.length} 份</span></div>
                {unavailable('reports') ? <EmptyState compact title="报告栏目未授权或不可用" /> : null}
                {!unavailable('reports') && data.reports.length === 0 ? <EmptyState compact title="本周暂无报告" /> : null}
                {!unavailable('reports') ? <div className="weekly-record-list">{data.reports.map((report) => <Link key={report.report_id} to={`/reports/${report.report_id}/interpretation`}><strong>{report.title}</strong><span>{formatDate(report.report_date)} · {report.status}</span><RightOutlined /></Link>)}</div> : null}
              </section>
              <section className="weekly-section">
                <div className="weekly-section__heading"><h3>随访与待办</h3><span>{data.todos.length} 项</span></div>
                {unavailable('follow_ups') ? <EmptyState compact title="随访栏目未授权或不可用" /> : null}
                {!unavailable('follow_ups') && data.follow_ups.length === 0 && data.todos.length === 0 ? <EmptyState compact title="本周暂无随访待办" /> : null}
                {!unavailable('follow_ups') ? <div className="weekly-record-list">{data.todos.map((task) => <Link key={task.id} to="/follow-ups/tasks"><strong>{task.title}</strong><span>{formatDateTime(task.due_at)} · {task.status}</span><RightOutlined /></Link>)}</div> : null}
              </section>
            </div>
          </>
        ) : null}
      </section>
      <Drawer
        title={selectedStatistic ? `${metricTypeLabels[selectedStatistic.type]} · 原始记录溯源` : '原始记录'}
        open={Boolean(selectedStatistic)}
        onClose={() => setSelectedStatistic(undefined)}
        width={720}
        className="record-source-drawer"
      >
        {selectedStatistic ? (
          <div className="record-source-content">
            <Alert type="info" showIcon message="统计由后端计算，以下按 record_ids 核对" description={`均值 ${selectedStatistic.mean} ${selectedStatistic.unit}；最高 ${selectedStatistic.highest}；最低 ${selectedStatistic.lowest}；异常 ${selectedStatistic.abnormal_count}。`} />
            <p className="record-id-list">record_ids：{selectedStatistic.record_ids.join('、') || '无'}</p>
            {recordsQuery.isLoading ? <PageLoading label="正在读取原始监测记录" /> : null}
            {recordsQuery.isError ? <QueryError error={recordsQuery.error} onRetry={() => void recordsQuery.refetch()} /> : null}
            {recordsQuery.isSuccess ? <MetricTable items={sourceRecords} /> : null}
            {missingRecordIds.length ? <Alert type="warning" showIcon message="部分标识不在最近 100 条记录中" description={`请前往分页记录继续核对：${missingRecordIds.join('、')}`} action={<Link className="text-action" to="/metrics">前往监测记录</Link>} /> : null}
          </div>
        ) : null}
      </Drawer>
      <Drawer title="用药依从性来源标识" open={adherenceOpen} onClose={() => setAdherenceOpen(false)}>
        <p>以下 record_ids 由后端周报返回；用药执行详情请前往用药打卡核对。</p>
        <p className="record-id-list">{data?.medication_adherence?.record_ids.join('、') || '无来源标识'}</p>
        <Link className="secondary-action" to="/medications/checkins">前往用药打卡</Link>
      </Drawer>
    </div>
  )
}
