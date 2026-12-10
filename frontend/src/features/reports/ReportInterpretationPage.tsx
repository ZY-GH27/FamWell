import { ArrowLeftOutlined, ArrowRightOutlined, ReloadOutlined, WarningOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, Tag } from 'antd'
import { Link, useParams } from 'react-router-dom'
import { getReport, retryReport } from '@/api/report'
import { AgentResultCard } from '@/components/AgentResultCard'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import { useMemberAccess } from '../shared/useMemberAccess'
import { FollowUpPanel } from './FollowUpPanel'
import { ReportPageHeader } from './ReportPageHeader'
import { ReportTaskTracker } from './ReportTaskTracker'
import { ReportTrends } from './ReportTrendChart'
import { useAgentTask } from './useAgentTask'
import { VisitQuestionsPanel } from './VisitQuestionsPanel'

export function ReportInterpretationPage() {
  const params = useParams()
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const storedReportId = useSessionStore((state) => state.currentReportId)
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const reportId = params.report_id ?? storedReportId
  const { memberId, canWriteReports, canWriteFollowUps, canReadReports, ...accessQuery } = useMemberAccess()
  const reportQuery = useQuery({
    queryKey: ['report', 'detail', memberId, reportId],
    queryFn: () => getReport(reportId!),
    enabled: Boolean(reportId && memberId && canReadReports),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const report = reportQuery.data
  const { task, query: agentTaskQuery, error, stalled, retryStream } = useAgentTask(
    report?.task_id,
    Boolean(report && report.member_id === memberId && canReadReports),
  )
  const retryMutation = useMutation({
    mutationFn: () => retryReport(reportId!),
    onSuccess: async () => {
      message.success('已重新提交原报告任务')
      retryStream()
      await queryClient.invalidateQueries({ queryKey: ['report'] })
    },
  })

  if (!reportId || !familyId || !memberId) {
    return (
      <div className="business-page report-page">
        <ReportPageHeader eyebrow="结构化健康解读" title="报告解读" description="从报告列表选择一份已确认报告，查看摘要、依据、趋势和后续复查。" stage="interpretation" />
        <section className="business-surface"><EmptyState title="请选择需要解读的报告" description="完成 OCR 逐项确认后，系统会在原任务上继续生成解读。" action={<Link className="primary-action" to="/reports">查看报告列表<ArrowRightOutlined /></Link>} /></section>
      </div>
    )
  }
  if (accessQuery.isLoading || reportQuery.isLoading || reportQuery.isFetching) return <PageLoading label="正在读取报告与解读状态" />
  if (accessQuery.isError || reportQuery.isError) {
    const source = accessQuery.error ?? reportQuery.error
    const errorView = toErrorViewModel(source)
    return <div className="business-page">{errorView.permission ? <NoPermission /> : <ErrorState message={errorView.message} requestId={errorView.requestId} timeout={errorView.timeout} onRetry={() => void (accessQuery.isError ? accessQuery.refetch() : reportQuery.refetch())} />}</div>
  }
  if (!canReadReports) return <div className="business-page"><NoPermission /></div>
  if (!report) return <EmptyState title="暂无报告数据" />

  const canWrite = report.member_id === memberId && canWriteReports
  const taskStatus = task?.status ?? report.status
  const failure = task?.failure ?? report.failure
  const abnormalFields = report.fields.filter((field) => field.flag === 'high' || field.flag === 'low')

  return (
    <div className="business-page report-page report-interpretation-page">
      <ReportPageHeader
        eyebrow={`${report.title} · 结构化解读`}
        title="报告解读"
        description="把指标、历史趋势与可回查依据放在一起。异常仅描述相对原参考范围的高低，不把指标异常等同于疾病诊断。"
        stage={taskStatus === 'completed' ? 'follow-up' : 'interpretation'}
        actions={<Link className="report-back-link" to="/reports"><ArrowLeftOutlined />返回报告列表</Link>}
      />

      {report.status === 'need_confirmation' ? (
        <section className="business-surface"><EmptyState title="请先完成 OCR 人工确认" description="未确认的指标不会进入正式档案，也不会生成智能解读。" action={<Link className="primary-action" to={`/reports/${report.report_id}/confirm`}>前往逐项确认<ArrowRightOutlined /></Link>} /></section>
      ) : null}

      {['uploaded', 'processing'].includes(taskStatus) && report.task_id ? (
        <section className="business-surface interpretation-progress">
          <div className="surface-heading"><div><h3>{report.confirmed ? '指标已确认，正在生成解读' : '正在解析报告'}</h3><p>已确认与解读成功是两个独立状态，请等待原任务返回。</p></div><Tag color="processing">原任务持续追踪</Tag></div>
          <ReportTaskTracker reportTask={{ report_id: report.report_id, task_id: report.task_id, status: taskStatus }} canWrite={canWrite} />
          {stalled ? null : <p className="interpretation-progress__note">离开页面不会取消服务端任务，可稍后在报告列表继续查看。</p>}
        </section>
      ) : null}

      {taskStatus === 'failed' ? (
        <section className="business-surface interpretation-failure" aria-label="报告失败与降级">
          <Alert
            type="error"
            showIcon
            message={report.confirmed ? '智能解读暂不可用，已确认的指标已保存' : '报告解析失败'}
            description={failure?.code === 70003 ? '暂无可引用依据。系统不会隐藏该状态，也不会编造医学解释。' : failure?.message ?? '处理未完成，请查看公开失败原因。'}
          />
          {failure?.code === 70003 ? <Alert type="warning" showIcon message="暂无可引用依据" description="已保存的指标仍可查看；依据缺失时不展示伪造的摘要或建议。" /> : null}
          <div className="interpretation-failure__details">
            <span>失败码：{failure?.code ?? '未知'}</span>
            <span>{failure?.retryable ? '当前任务允许重试' : '当前任务不可直接重试'}</span>
          </div>
          {canWrite && failure?.retryable ? <Button type="primary" icon={<ReloadOutlined />} loading={retryMutation.isPending} onClick={() => retryMutation.mutate()}>重试智能解读</Button> : null}
          {report.confirmed ? <ReportTrends reportId={report.report_id} memberId={memberId} /> : null}
        </section>
      ) : null}

      {error ? <Alert type="error" showIcon message={toErrorViewModel(error).message} /> : null}
      {retryMutation.error ? <Alert type="error" showIcon message={toErrorViewModel(retryMutation.error).message} /> : null}

      {taskStatus === 'completed' && task?.result ? (
        <>
          <Alert type="success" showIcon message="报告解读已完成" description="以下内容来自结构化任务结果；建议不会自动执行，复查任务与就诊问题均需你显式确认。" />
          {abnormalFields.length ? (
            <section className="business-surface abnormal-fields" aria-label="异常指标">
              <div className="surface-heading"><div><h3><WarningOutlined /> 异常指标</h3><p>按已确认字段的后端标记客观展示，不扩展为疾病结论。</p></div></div>
              <div className="abnormal-field-grid">
                {abnormalFields.map((field) => (
                  <article key={field.field_id}>
                    <span>{field.name}</span>
                    <strong>{field.value ?? '未知'} <small>{field.unit ?? '单位未知'}</small></strong>
                    <p>{field.flag === 'high' ? '该指标高于参考范围' : '该指标低于参考范围'}</p>
                    <small>原参考区间：{field.reference_range ?? '未知'}</small>
                  </article>
                ))}
              </div>
            </section>
          ) : null}
          <section className="business-surface report-agent-result">
            <AgentResultCard result={task.result} evidenceEmptyText="暂无可引用依据" />
          </section>
          {task.result.risk_level !== 'emergency' ? (
            <>
              <section className="business-surface report-trends-surface">
                <ReportTrends reportId={report.report_id} memberId={memberId} />
              </section>
              <div className="report-followup-grid">
                <section className="business-surface">
                  <FollowUpPanel familyId={familyId} memberId={memberId} reportId={report.report_id} canWrite={canWriteFollowUps && report.member_id === memberId} />
                </section>
                <section className="business-surface">
                  <VisitQuestionsPanel reportId={report.report_id} memberId={memberId} canWrite={canWrite} />
                </section>
              </div>
            </>
          ) : null}
        </>
      ) : null}

      {taskStatus === 'completed' && !task?.result && !agentTaskQuery.isPending ? (
        <EmptyState title="暂无解读结果" description="任务已结束但服务端未返回结构化结果，系统不会编造摘要或建议。" />
      ) : null}
    </div>
  )
}
