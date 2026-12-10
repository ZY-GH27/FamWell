import {
  ArrowRightOutlined,
  CalendarOutlined,
  FileSearchOutlined,
  FundOutlined,
  HeartOutlined,
  MedicineBoxOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  WarningOutlined,
} from '@ant-design/icons'
import { Alert, Button, Skeleton, Tag } from 'antd'
import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { HumanReviewBanner } from '@/components/HumanReviewBanner'
import { NoPermission } from '@/components/NoPermission'
import { RiskTag } from '@/components/RiskTag'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { TaskStatus } from '@/components/TaskStatus'
import { UnitValue } from '@/components/UnitValue'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { formatDate, formatDateTime } from '@/utils/time'
import { getEmergencyInterruption } from '../shared/emergency'
import { usePageQuery } from '../shared/usePageQuery'

type Dashboard = components['schemas']['Dashboard']
type DashboardSectionKey = keyof Pick<
  Dashboard,
  'medication_plans' | 'latest_metrics' | 'follow_ups' | 'risk_alerts' | 'latest_reports'
>

interface DashboardSectionProps {
  title: string
  icon: ReactNode
  count?: number
  loading: boolean
  error: unknown
  unavailable: boolean
  isEmpty: boolean
  emptyTitle: string
  emptyDescription: string
  emptyAction?: ReactNode
  onRetry: () => void
  children: ReactNode
}

function DashboardSection({
  title,
  icon,
  count,
  loading,
  error,
  unavailable,
  isEmpty,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onRetry,
  children,
}: DashboardSectionProps) {
  const errorView = error ? toErrorViewModel(error) : null
  return (
    <section className="dashboard-card" aria-labelledby={`dashboard-${title}`}>
      <div className="dashboard-card__heading">
        <span className="dashboard-card__icon" aria-hidden="true">{icon}</span>
        <div>
          <h3 id={`dashboard-${title}`}>{title}</h3>
          <p>{unavailable ? '仅显示当前可用记录' : '来自家庭健康聚合'}</p>
        </div>
        {typeof count === 'number' && !loading && !error ? <span className="dashboard-card__count">{count}</span> : null}
      </div>
      <div className="dashboard-card__body">
        {loading ? (
          <Skeleton active paragraph={{ rows: 3 }} title={false} />
        ) : error ? (
          <ErrorState
            message={errorView?.message}
            requestId={errorView?.requestId}
            timeout={errorView?.timeout}
            onRetry={onRetry}
          />
        ) : unavailable && isEmpty ? (
          <NoPermission description="该成员未向你开放此项数据，或当前栏目来源暂不可用。" />
        ) : (
          <>
            {unavailable ? (
              <Alert type="warning" showIcon message="部分记录不可用" description="已保留有权查看的记录；未共享或来源异常的内容不在此展示。" />
            ) : null}
            {isEmpty ? (
              <EmptyState compact title={emptyTitle} description={emptyDescription} action={emptyAction} />
            ) : (
              children
            )}
          </>
        )}
      </div>
    </section>
  )
}

export function HomePage() {
  const query = usePageQuery('dashboard')
  const error = toErrorViewModel(query.error)
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const familyName = useSessionStore((state) => state.currentFamilyName)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)
  // 未复核的数据不进入普通首页；既有急症中断在重取期间保持挂载。
  const dashboard =
    !query.isError && !query.isFetching && query.data && 'members' in query.data
      ? query.data
      : undefined
  const emergencySource =
    query.data && 'members' in query.data ? query.data : undefined
  const emergency = emergencySource
    ? getEmergencyInterruption('dashboard', emergencySource)
    : null

  if (query.isError && error.permission) {
    return (
      <div className="home-page">
        <section className="business-surface">
          <NoPermission />
        </section>
      </div>
    )
  }

  if (emergency) {
    return (
      <div className="home-page">
        <EmergencyInterruption emergencyKey={emergency.emergencyKey} needHumanReview={emergency.needHumanReview} />
      </div>
    )
  }

  if (!familyId) {
    return (
      <div className="home-page">
        <section className="business-surface">
          <EmptyState
            title="先建立一个家庭健康空间"
            description="创建家庭或接受邀请后，即可在授权范围内查看今日照护安排。"
            action={<Link className="primary-action" to="/family">创建或加入家庭</Link>}
          />
        </section>
      </div>
    )
  }

  const memberName = (memberId: string) =>
    dashboard?.members.find((member) => member.member_id === memberId)?.name ?? '家庭成员'
  const openMember = (memberId: string) => setCurrentMember(memberId, memberName(memberId))
  const common = {
    loading: query.isLoading || query.isFetching,
    error: query.isError ? query.error : null,
    onRetry: () => void query.refetch(),
  }
  const unavailable = (key: DashboardSectionKey) =>
    dashboard?.unavailable_sections.includes(key) ?? false

  return (
    <div className="home-page home-page--live">
      <section className="home-hero" aria-labelledby="home-hero-title">
        <div className="home-hero__copy">
          <span className="home-hero__eyebrow"><HeartOutlined aria-hidden="true" />{familyName ?? '我的家庭'} · 今日照护总览</span>
          <h2 id="home-hero-title">让每一份健康记录，都接续到下一步照护</h2>
          <p>今天需要关注的用药、监测、复查与风险，都按家庭成员的共享范围清晰汇集。</p>
          <Link className="primary-action" to="/profile">查看当前成员档案<ArrowRightOutlined aria-hidden="true" /></Link>
        </div>
        <div className="home-hero__status">
          <span>家庭整体风险</span>
          {dashboard ? <RiskTag level={dashboard.risk_level} /> : <Skeleton.Button active size="small" />}
          <dl>
            <div><dt>已授权成员</dt><dd>{dashboard?.members.length ?? '—'} 人</dd></div>
            <div><dt>今日用药</dt><dd>{dashboard?.medication_plans.length ?? '—'} 项</dd></div>
            <div><dt>待复查</dt><dd>{dashboard?.follow_ups.length ?? '—'} 项</dd></div>
          </dl>
          <small>数据按 Asia/Shanghai 展示，风险等级由后端规则与证据确定。</small>
        </div>
      </section>

      <div className="dashboard-toolbar">
        <div>
          <h2>今日家庭动态</h2>
          <p>五个区块统一来自 GET /families/{'{family_id}'}/dashboard。</p>
        </div>
        <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => void query.refetch()}>
          刷新首页
        </Button>
      </div>

      {dashboard ? <HumanReviewBanner needHumanReview={dashboard.need_human_review} /> : null}

      <div className="dashboard-live-grid">
        <DashboardSection
          {...common}
          title="今日用药"
          icon={<MedicineBoxOutlined />}
          count={dashboard?.medication_plans.length}
          unavailable={unavailable('medication_plans')}
          isEmpty={!dashboard?.medication_plans.length}
          emptyTitle="今日暂无用药计划"
          emptyDescription="有权限且已确认的今日计划会显示在这里。"
          emptyAction={<Link className="text-action" to="/medications/instructions">核对既有医嘱</Link>}
        >
          <div className="dashboard-records">
            {dashboard?.medication_plans.map((plan) => (
              <article className="dashboard-record" key={plan.plan_id}>
                <div><strong>{plan.medication_name}</strong><Tag>{memberName(plan.member_id)}</Tag></div>
                <p>{plan.dosage}</p>
                <span><CalendarOutlined /> {formatDateTime(plan.scheduled_at)}</span>
              </article>
            ))}
          </div>
        </DashboardSection>

        <DashboardSection
          {...common}
          title="今日监测"
          icon={<FundOutlined />}
          count={dashboard?.latest_metrics.length}
          unavailable={unavailable('latest_metrics')}
          isEmpty={!dashboard?.latest_metrics.length}
          emptyTitle="今日暂无监测记录"
          emptyDescription="可录入带原始单位的健康指标，系统不会静默补单位。"
          emptyAction={<Link className="text-action" to="/metrics/entry">前往监测录入</Link>}
        >
          <div className="dashboard-records">
            {dashboard?.latest_metrics.map((metric) => (
              <article className="dashboard-record" key={metric.metric_id}>
                <div><strong>{metric.metric_name}</strong><Tag>{memberName(metric.member_id)}</Tag></div>
                <div className="dashboard-record__metric"><UnitValue value={metric.value} unit={metric.unit} /><RiskTag level={metric.risk_level} /></div>
                <span>{formatDateTime(metric.measured_at)} · {metric.source === 'manual' ? '手工录入' : '设备来源'} {metric.source === 'simulated_device' ? <SimulatedBadge /> : null}</span>
              </article>
            ))}
          </div>
        </DashboardSection>

        <DashboardSection
          {...common}
          title="待复查"
          icon={<CalendarOutlined />}
          count={dashboard?.follow_ups.length}
          unavailable={unavailable('follow_ups')}
          isEmpty={!dashboard?.follow_ups.length}
          emptyTitle="暂无待复查事项"
          emptyDescription="用户确认的复查与随访任务会在这里提醒。"
          emptyAction={<Link className="text-action" to="/follow-ups/tasks">查看复查任务</Link>}
        >
          <div className="dashboard-records">
            {dashboard?.follow_ups.map((followUp) => (
              <article className="dashboard-record" key={followUp.id}>
                <div><strong>{followUp.title}</strong><Tag>{memberName(followUp.member_id)}</Tag></div>
                <span>计划时间：{formatDateTime(followUp.due_at)}</span>
                <Tag color="processing">{followUp.status === 'pending' ? '待处理' : followUp.status}</Tag>
              </article>
            ))}
          </div>
        </DashboardSection>

        <DashboardSection
          {...common}
          title="风险提醒"
          icon={<WarningOutlined />}
          count={dashboard?.risk_alerts.length}
          unavailable={unavailable('risk_alerts')}
          isEmpty={!dashboard?.risk_alerts.length}
          emptyTitle="当前无风险提醒"
          emptyDescription="这里仅呈现后端规则返回的可见风险，不由前端自行推断。"
        >
          <div className="dashboard-records risk-records">
            {dashboard?.risk_alerts.map((alert) => (
              <article className="dashboard-record" key={alert.alert_id}>
                <div><RiskTag level={alert.risk_level} /><Tag>{memberName(alert.member_id)}</Tag></div>
                <p>{alert.message}</p>
                <span>{formatDateTime(alert.created_at)}{alert.need_human_review ? ' · 需医生或药师确认' : ''}</span>
              </article>
            ))}
          </div>
        </DashboardSection>

        <DashboardSection
          {...common}
          title="最近报告"
          icon={<FileSearchOutlined />}
          count={dashboard?.latest_reports.length}
          unavailable={unavailable('latest_reports')}
          isEmpty={!dashboard?.latest_reports.length}
          emptyTitle="暂无最近报告"
          emptyDescription="上传合成或严格脱敏报告后，最新记录会显示在这里。"
          emptyAction={<Link className="text-action" to="/reports/upload">了解报告上传</Link>}
        >
          <div className="dashboard-records">
            {dashboard?.latest_reports.map((report) => (
              <article className="dashboard-record" key={report.report_id}>
                <div><strong>{report.title}</strong><TaskStatus status={report.status} /></div>
                <span>{memberName(report.member_id)} · 报告日期 {formatDate(report.report_date)}</span>
                <Link className="text-action" to="/profile" onClick={() => openMember(report.member_id)}>查看成员档案<ArrowRightOutlined /></Link>
              </article>
            ))}
          </div>
        </DashboardSection>
      </div>

      <section className="safety-promise" aria-label="产品安全定位">
        <SafetyCertificateOutlined aria-hidden="true" />
        <div><strong>辅助管理，不替代诊疗</strong><p>客观呈现指标与依据；高风险结果转医生或药师，紧急情况直接提示拨打 120。</p></div>
      </section>
    </div>
  )
}
