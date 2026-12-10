import { ArrowRightOutlined } from '@ant-design/icons'
import { Alert, Descriptions, List, Tag, Timeline } from 'antd'
import { ReactECharts } from '@/components/Chart'
import { Link } from 'react-router-dom'
import { AgentResultCard } from '@/components/AgentResultCard'
import { EmptyState } from '@/components/EmptyState'
import { HumanReviewBanner } from '@/components/HumanReviewBanner'
import { RiskTag } from '@/components/RiskTag'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { TaskStatus } from '@/components/TaskStatus'
import { UnitValue } from '@/components/UnitValue'
import type { PageQueryKey } from '@/app/pageDefinitions'
import type { components } from '@/types/api'
import { formatDate, formatDateTime } from '@/utils/time'
import type { PageData } from './usePageQuery'

interface ContractDataViewProps {
  query: PageQueryKey
  data: PageData
  onRetry: () => void
}

export function DashboardView({ data }: { data: components['schemas']['Dashboard'] }) {
  const latestMetric = data.latest_metrics[0]
  return (
    <div className="dashboard-view">
      <div className="dashboard-view__summary">
        <div>
          <span>家庭整体风险</span>
          <RiskTag level={data.risk_level} />
        </div>
        <span>授权成员 {data.members.length} 人</span>
        <span>待复查 {data.follow_ups.length} 项</span>
      </div>
      <HumanReviewBanner needHumanReview={data.need_human_review} />
      <div className="dashboard-grid">
        <section>
          <h3>今日用药</h3>
          {data.medication_plans.length > 0 ? (
            <List
              dataSource={data.medication_plans}
              renderItem={(plan) => (
                <List.Item>
                  <List.Item.Meta
                    title={plan.medication_name}
                    description={`${plan.dosage} · ${formatDateTime(plan.scheduled_at)}`}
                  />
                </List.Item>
              )}
            />
          ) : (
            <p className="inline-empty">暂无已确认的今日用药计划</p>
          )}
        </section>
        <section>
          <h3>最近监测</h3>
          {latestMetric ? (
            <div className="metric-highlight">
              <strong>{latestMetric.metric_name}</strong>
              <UnitValue value={latestMetric.value} unit={latestMetric.unit} />
              <span>{formatDateTime(latestMetric.measured_at)}</span>
              {latestMetric.source === 'simulated_device' ? <SimulatedBadge /> : null}
              <RiskTag level={latestMetric.risk_level} />
            </div>
          ) : (
            <p className="inline-empty">暂无监测记录</p>
          )}
        </section>
        <section>
          <h3>最近报告</h3>
          {data.latest_reports.length > 0 ? (
            <List
              dataSource={data.latest_reports}
              renderItem={(report) => (
                <List.Item>
                  <List.Item.Meta
                    title={report.title}
                    description={formatDate(report.report_date)}
                  />
                  <TaskStatus status={report.status} />
                </List.Item>
              )}
            />
          ) : (
            <p className="inline-empty">暂无最近报告</p>
          )}
        </section>
        <section>
          <h3>待复查</h3>
          {data.follow_ups.length > 0 ? (
            <List
              dataSource={data.follow_ups}
              renderItem={(followUp) => (
                <List.Item>
                  <List.Item.Meta
                    title={followUp.title}
                    description={formatDateTime(followUp.due_at)}
                  />
                  <Tag>{followUp.status}</Tag>
                </List.Item>
              )}
            />
          ) : (
            <p className="inline-empty">暂无待复查事项</p>
          )}
        </section>
      </div>
    </div>
  )
}

export function ContractDataView({ query, data, onRetry }: ContractDataViewProps) {
  if (query === 'dashboard') {
    return <DashboardView data={data as components['schemas']['Dashboard']} />
  }

  if (query === 'family') {
    const family = data as components['schemas']['Family']
    return (
      <Descriptions bordered column={1} title={family.name}>
        <Descriptions.Item label="家庭 ID">{family.family_id}</Descriptions.Item>
        <Descriptions.Item label="创建时间">
          {formatDateTime(family.created_at)}
        </Descriptions.Item>
      </Descriptions>
    )
  }

  if (query === 'members') {
    const page = data as components['schemas']['MemberPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无成员档案" />
    return (
      <List
        className="contract-list"
        dataSource={page.items}
        renderItem={(member) => (
          <List.Item>
            <List.Item.Meta
              title={`${member.name} · ${member.family_role}`}
              description={
                <>
                  <span>既往史标签：{member.history_labels.join('、') || '未知'}</span>
                  <br />
                  <span>出生日期：{formatDate(member.birth_date)}</span>
                </>
              }
            />
            <Link to="/profile">
              查看档案 <ArrowRightOutlined aria-hidden="true" />
            </Link>
          </List.Item>
        )}
      />
    )
  }

  if (query === 'reports') {
    const page = data as components['schemas']['ReportSummaryPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无报告记录" />
    return (
      <List
        className="contract-list"
        dataSource={page.items}
        renderItem={(report) => (
          <List.Item>
            <List.Item.Meta
              title={report.title}
              description={formatDate(report.report_date)}
            />
            <TaskStatus status={report.status} />
            <Link className="record-link" to="/reports/confirm">
              查看详情
            </Link>
          </List.Item>
        )}
      />
    )
  }

  if (query === 'report') {
    const report = data as components['schemas']['Report']
    return (
      <div className="report-detail">
        <div className="record-heading">
          <div>
            <h3>{report.title}</h3>
            <p>报告日期：{formatDate(report.report_date)}</p>
          </div>
          <TaskStatus
            status={report.status}
            failure={report.failure}
            onRetry={report.status === 'failed' ? onRetry : undefined}
          />
        </div>
        {report.fields.length === 0 ? <EmptyState compact title="暂无 OCR 字段" /> : null}
        <List
          className="contract-list"
          dataSource={report.fields}
          renderItem={(field) => (
            <List.Item>
              <List.Item.Meta
                title={field.name}
                description={
                  <>
                    参考区间：{field.reference_range ?? '未知'} · 置信度：
                    {field.confidence === null
                      ? '未知'
                      : `${Math.round(field.confidence * 100)}%`}
                    · 原文位置：
                    {field.source_position
                      ? `第 ${field.source_position.page} 页`
                      : '未知'}
                  </>
                }
              />
              <UnitValue value={field.value} unit={field.unit} />
            </List.Item>
          )}
        />
      </div>
    )
  }

  if (query === 'medications') {
    const page = data as components['schemas']['MedicationPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无药品或医嘱" />
    return (
      <>
        <HumanReviewBanner
          needHumanReview={page.items.some((item) => item.need_human_review)}
        />
        <List
          className="contract-list"
          dataSource={page.items}
          renderItem={(medication) => (
            <List.Item>
              <List.Item.Meta
                title={medication.name}
                description={medication.dosage ?? '剂量待确认，不进行推断'}
              />
              <Tag
                color={medication.order_status === 'confirmed' ? 'success' : 'warning'}
              >
                {medication.order_status === 'confirmed' ? '已确认' : '待确认'}
              </Tag>
            </List.Item>
          )}
        />
      </>
    )
  }

  if (query === 'medicationPlans') {
    const page = data as components['schemas']['MedicationPlanPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无服药计划" />
    return (
      <List
        className="contract-list"
        dataSource={page.items}
        renderItem={(plan) => (
          <List.Item>
            <List.Item.Meta title={plan.medication_name} description={plan.dosage} />
            <span>{formatDateTime(plan.scheduled_at)}</span>
          </List.Item>
        )}
      />
    )
  }

  if (query === 'adherence') {
    const adherence = data as components['schemas']['Adherence']
    return (
      <Descriptions bordered column={1} title="依从性统计">
        <Descriptions.Item label="应执行次数">{adherence.planned}</Descriptions.Item>
        <Descriptions.Item label="已服次数">{adherence.taken}</Descriptions.Item>
        <Descriptions.Item label="依从率">
          {adherence.ratio === null
            ? '暂无计划'
            : `${Math.round(adherence.ratio * 100)}%`}
        </Descriptions.Item>
        <Descriptions.Item label="统计窗口">
          {formatDateTime(adherence.from)} 至 {formatDateTime(adherence.to)}
        </Descriptions.Item>
      </Descriptions>
    )
  }

  if (query === 'metrics') {
    const page = data as components['schemas']['MetricPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无监测记录" />
    return (
      <List
        className="contract-list"
        dataSource={page.items}
        renderItem={(metric) => (
          <List.Item>
            <List.Item.Meta
              title={metric.metric_name}
              description={
                <>
                  {formatDateTime(metric.measured_at)} · 来源：
                  {metric.source === 'simulated_device' ? '模拟设备' : '手工录入'}
                </>
              }
            />
            <div className="record-values">
              <UnitValue value={metric.value} unit={metric.unit} />
              {metric.source === 'simulated_device' ? <SimulatedBadge /> : null}
              <RiskTag level={metric.risk_level} />
            </div>
          </List.Item>
        )}
      />
    )
  }

  if (query === 'trends') {
    const trend = data as components['schemas']['MetricTrend']
    if (trend.points.length === 0) return <EmptyState compact title="暂无历史趋势" />
    const units = [...new Set(trend.points.map((point) => point.unit))]
    if (units.length !== 1) {
      return <Alert type="error" showIcon message="监测单位不一致，无法合并趋势" />
    }
    return (
      <div className="trend-chart" role="img" aria-label={`监测趋势，单位 ${units[0]}`}>
        <ReactECharts
          notMerge
          lazyUpdate
          style={{ height: 320, width: '100%' }}
          option={{
            animation: false,
            grid: { left: 56, right: 24, top: 32, bottom: 56 },
            tooltip: { trigger: 'axis' },
            xAxis: { type: 'time', name: '测量时间' },
            yAxis: { type: 'value', name: units[0], scale: true },
            series: [
              {
                name: '测量值',
                type: 'line',
                showSymbol: true,
                data: trend.points.map((point) => [point.measured_at, point.value]),
              },
            ],
          }}
        />
        <p className="chart-caption">趋势仅连接同一单位的原始测量点，不做医学诊断。</p>
      </div>
    )
  }

  if (query === 'followUps') {
    const page = data as components['schemas']['FollowUpPage']
    if (page.items.length === 0) return <EmptyState compact title="暂无随访任务" />
    return (
      <List
        className="contract-list"
        dataSource={page.items}
        renderItem={(followUp) => (
          <List.Item>
            <List.Item.Meta
              title={followUp.title}
              description={formatDateTime(followUp.due_at)}
            />
            <Tag>{followUp.status}</Tag>
          </List.Item>
        )}
      />
    )
  }

  if (query === 'weekly') {
    const weekly = data as components['schemas']['WeeklyReport']
    return (
      <div className="weekly-view">
        <div className="record-heading">
          <div>
            <h3>{weekly.summary}</h3>
            <p>上海时区周一：{weekly.week}</p>
          </div>
          <RiskTag level={weekly.risk_level} />
        </div>
        <HumanReviewBanner needHumanReview={weekly.need_human_review} />
        <Descriptions bordered column={1}>
          <Descriptions.Item label="监测趋势来源">
            {weekly.metrics.length} 组
          </Descriptions.Item>
          <Descriptions.Item label="随访任务来源">
            {weekly.follow_ups.length} 项
          </Descriptions.Item>
        </Descriptions>
      </div>
    )
  }

  if (query === 'visitPackage') {
    const visitPackage = data as components['schemas']['VisitPackage']
    return (
      <div className="visit-package-view">
        <TaskStatus
          status={visitPackage.status}
          failure={visitPackage.failure}
          onRetry={onRetry}
        />
        <Descriptions bordered column={1}>
          <Descriptions.Item label="报告来源">
            {visitPackage.report_ids.length} 份
          </Descriptions.Item>
          <Descriptions.Item label="待咨询问题">
            {visitPackage.questions.length > 0 ? (
              <ul>
                {visitPackage.questions.map((question) => (
                  <li key={question}>{question}</li>
                ))}
              </ul>
            ) : (
              '暂无'
            )}
          </Descriptions.Item>
        </Descriptions>
      </div>
    )
  }

  if (query === 'agentTask') {
    const task = data as components['schemas']['AgentTask']
    return (
      <div className="agent-task-view">
        <TaskStatus
          status={task.status}
          failure={task.failure}
          onRetry={
            task.status === 'failed' && task.failure?.retryable ? onRetry : undefined
          }
        />
        {task.result ? (
          <AgentResultCard result={task.result} />
        ) : (
          <EmptyState
            compact
            title={task.status === 'failed' ? '任务未产生结果' : '任务尚未完成'}
            description={
              task.failure?.message ?? '可稍后查询原任务状态，不重复创建任务。'
            }
          />
        )}
      </div>
    )
  }

  const trace = data as components['schemas']['Trace']
  return (
    <div className="trace-view">
      <p>
        trace_id：<code>{trace.trace_id}</code>
      </p>
      {trace.events.length === 0 ? (
        <EmptyState compact title="暂无脱敏事件" />
      ) : (
        <Timeline
          items={trace.events.map((event) => ({
            key: `${event.step}-${event.at}`,
            children: (
              <>
                <strong>{event.step}</strong> · {event.status}
                <br />
                <span>
                  {formatDateTime(event.at)} · 耗时：
                  {event.duration_ms === null ? '未知' : `${event.duration_ms} ms`}
                </span>
              </>
            ),
          }))}
        />
      )}
    </div>
  )
}
