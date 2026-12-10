import { ArrowLeftOutlined, ArrowRightOutlined, CheckOutlined, LockOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, DatePicker, Modal } from 'antd'
import dayjs from 'dayjs'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { BusinessError } from '@/api/client'
import { confirmReport, getReport } from '@/api/report'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { TaskStatus } from '@/components/TaskStatus'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import { useMemberAccess } from '../shared/useMemberAccess'
import { OcrFieldTable } from './OcrFieldTable'
import {
  buildReportCorrections,
  countModifiedFields,
  createOcrDrafts,
  getConfirmationReviewFieldIds,
  type OcrFieldDraft,
} from './ocrFieldUtils'
import { ReportPageHeader } from './ReportPageHeader'
import { ReportPreview } from './ReportPreview'
import { ReportTaskTracker } from './ReportTaskTracker'

export function OcrConfirmationPage() {
  const params = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const storedReportId = useSessionStore((state) => state.currentReportId)
  const reportId = params.report_id ?? storedReportId
  const { memberId, canWriteReports, canReadReports, ...accessQuery } = useMemberAccess()
  const [fields, setFields] = useState<OcrFieldDraft[]>([])
  const [reportDate, setReportDate] = useState<string | null>(null)
  const [activeFieldId, setActiveFieldId] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [submissionReviewFieldIds, setSubmissionReviewFieldIds] = useState<string[]>([])
  const reportQuery = useQuery({
    queryKey: ['report', 'detail', memberId, reportId],
    queryFn: () => getReport(reportId!),
    enabled: Boolean(reportId && memberId && canReadReports),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const report = reportQuery.data

  function focusField(fieldId: string) {
    const field = fields.find((item) => item.field_id === fieldId)
    if (!field) return
    setActiveFieldId(fieldId)
    setPage(field.source_position?.page ?? field.page ?? 1)
    window.setTimeout(() => {
      const row = document.getElementById(`ocr-row-${fieldId}`)
      row?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      row?.querySelector<HTMLElement>('input:not([disabled]), button:not([disabled])')?.focus()
    }, 0)
  }

  useEffect(() => {
    if (!report) return
    setFields(createOcrDrafts(report.fields))
    setReportDate(report.report_date)
    setActiveFieldId(report.fields[0]?.field_id ?? null)
    setPage(report.fields[0]?.source_position?.page ?? report.fields[0]?.page ?? 1)
    setSubmissionReviewFieldIds([])
  }, [report])

  const confirmMutation = useMutation({
    mutationFn: () => confirmReport(reportId!, {
      report_date: reportDate!,
      fields: buildReportCorrections(fields),
    }),
    onMutate: () => setSubmissionReviewFieldIds([]),
    onError: (error) => {
      if (!(error instanceof BusinessError) || error.code !== 30004) return
      const reviewIds = getConfirmationReviewFieldIds(fields)
      setSubmissionReviewFieldIds(reviewIds)
      setReviewOpen(false)
      if (reviewIds[0]) focusField(reviewIds[0])
    },
    onSuccess: async () => {
      setReviewOpen(false)
      message.success('指标确认成功，已继续生成报告解读')
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['report'] }),
        queryClient.invalidateQueries({ queryKey: ['reports'] }),
        queryClient.invalidateQueries({ queryKey: ['health'] }),
      ])
      void navigate(`/reports/${reportId}/interpretation`)
    },
  })

  const activeField = useMemo(
    () => fields.find((field) => field.field_id === activeFieldId) ?? fields[0],
    [activeFieldId, fields],
  )
  const modifiedCount = countModifiedFields(fields)
  const confirmedCount = fields.filter((field) => field.confirmed).length
  const canEdit = Boolean(report && report.member_id === memberId && canWriteReports && report.status === 'need_confirmation' && !report.confirmed)
  const allConfirmed = fields.length > 0 && fields.every((field) => field.confirmed)
  const canSubmit = canEdit && allConfirmed && Boolean(reportDate) && !confirmMutation.isPending
  const confirmationReviewError = confirmMutation.error instanceof BusinessError && confirmMutation.error.code === 30004
    ? confirmMutation.error
    : null
  const submissionReviewNames = fields
    .filter((field) => submissionReviewFieldIds.includes(field.field_id))
    .map((field) => field.raw_name)

  if (!reportId) {
    return (
      <div className="business-page report-page">
        <ReportPageHeader eyebrow="OCR 人工复核" title="OCR 结果确认" description="从报告列表选择一份待确认报告，再逐项核对原文与结构化指标。" stage="confirm" />
        <section className="business-surface"><EmptyState title="请选择需要确认的报告" description="进入报告列表后，点击“核对 OCR 结果”即可打开对应原始文件。" action={<Link className="primary-action" to="/reports">查看报告列表<ArrowRightOutlined /></Link>} /></section>
      </div>
    )
  }
  if (accessQuery.isLoading) return <PageLoading label="正在核对报告确认权限" />
  if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    return <div className="business-page">{error.permission ? <NoPermission description="当前成员授权不可用，已停止加载报告、预览与确认操作。" /> : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />}</div>
  }
  if (!canReadReports) {
    return <div className="business-page"><NoPermission description="当前成员未开放报告访问，已停止加载报告、预览与确认操作。" /></div>
  }
  if (reportQuery.isLoading || reportQuery.isFetching) return <PageLoading label="正在读取报告与 OCR 字段" />
  if (reportQuery.isError) {
    const error = toErrorViewModel(reportQuery.error)
    return <div className="business-page">{error.permission ? <NoPermission /> : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void reportQuery.refetch()} />}</div>
  }
  if (!report) return <EmptyState title="暂无报告数据" />

  return (
    <div className="business-page report-page ocr-confirmation-page">
      <ReportPageHeader
        eyebrow={`${report.title} · OCR 人工复核`}
        title="OCR 结果确认"
        description="逐行对照原始报告，核对指标、数值、单位和参考区间。只有全部明确确认或排除后，才能提交进入正式健康档案。"
        stage="confirm"
        actions={<Link className="report-back-link" to="/reports"><ArrowLeftOutlined />返回报告列表</Link>}
      />

      {['uploaded', 'processing'].includes(report.status) && report.task_id ? (
        <section className="business-surface">
          <div className="surface-heading"><div><h3>正在解析原始报告</h3><p>页面会追踪原任务，不会重复上传或创建新任务。</p></div><TaskStatus status={report.status} progress={report.progress} /></div>
          <ReportTaskTracker reportTask={{ report_id: report.report_id, task_id: report.task_id, status: report.status }} canWrite={canEdit} />
        </section>
      ) : null}

      {report.status === 'failed' ? (
        <section className="business-surface">
          {report.task_id ? <ReportTaskTracker reportTask={{ report_id: report.report_id, task_id: report.task_id, status: report.status }} canWrite={report.member_id === memberId && canWriteReports} confirmed={report.confirmed} /> : <Alert type="error" showIcon message="报告处理失败" description={report.failure?.message} />}
          {report.confirmed ? <Link className="primary-action" to={`/reports/${report.report_id}/interpretation`}>查看已保存指标与降级状态<ArrowRightOutlined /></Link> : null}
        </section>
      ) : null}

      {report.status === 'need_confirmation' || report.confirmed || report.status === 'completed' ? (
        <>
          {!canEdit && !report.confirmed ? (
            <Alert type="info" showIcon icon={<LockOutlined />} message="当前为只读核对视图" description="共享照护者可以查看原文和字段；逐项确认与提交仅成员本人可操作。" />
          ) : null}
          {report.confirmed ? (
            <Alert type="success" showIcon message="指标已确认并保存" description="如需查看解读或任务失败状态，请前往报告解读页。已提交内容不能在此重复确认。" action={<Link className="text-action" to={`/reports/${report.report_id}/interpretation`}>前往报告解读<ArrowRightOutlined /></Link>} />
          ) : null}
          <section className="business-surface ocr-review-meta">
            <div>
              <span className="ocr-review-meta__label">报告日期 <b aria-label="必填">*</b></span>
              <DatePicker
                aria-label="报告日期"
                value={reportDate ? dayjs(reportDate) : null}
                disabled={!canEdit}
                placeholder="请选择报告日期"
                onChange={(value) => setReportDate(value ? value.format('YYYY-MM-DD') : null)}
              />
              {!reportDate ? <small>OCR 未识别到可靠日期，请按原报告填写。</small> : <small>将随全部字段一并提交。</small>}
            </div>
            <dl>
              <div><dt>指标行</dt><dd>{fields.length}</dd></div>
              <div><dt>需重点核对</dt><dd>{fields.filter((field) => field.needs_review).length}</dd></div>
              <div><dt>报告页数</dt><dd>{report.page_count}</dd></div>
            </dl>
            <TaskStatus status={report.status} progress={report.progress} />
          </section>

          {fields.length ? (
            <div className="ocr-review-layout">
              <ReportPreview
                reportId={report.report_id}
                pageCount={Math.max(1, report.page_count)}
                page={Math.min(page, Math.max(1, report.page_count))}
                activeField={activeField}
                onPageChange={setPage}
              />
              <section className="business-surface ocr-fields-surface" aria-label="结构化指标">
                <div className="surface-heading">
                  <div><h3>结构化指标</h3><p>琥珀色行包含低置信度或其他质量问题；请逐项确认，不推断缺失内容。</p></div>
                  {canEdit ? <span className="ocr-confirm-count">已确认 {confirmedCount} / {fields.length}</span> : null}
                </div>
                {confirmationReviewError ? (
                  <Alert
                    className="ocr-submit-error"
                    type="error"
                    showIcon
                    message={submissionReviewNames.length ? '提交未通过，请返回核对标记行' : '提交未通过，请逐行返回核对'}
                    description={(
                      <div>
                        <p>服务端返回：{confirmationReviewError.message}（30004）。后端未提供具体字段明细。</p>
                        {submissionReviewNames.length ? (
                          <p>已根据尚未消除的 OCR 质量提示优先标记：{submissionReviewNames.join('、')}。此定位来自当前页面，不是后端字段级错误明细。</p>
                        ) : <p>当前没有可用于定位的既有质量标记，请对照原件逐行复核。</p>}
                        <p>请按原件修正，或选择“无法辨认，排除此行”，重新确认后再提交。请求 ID：{confirmationReviewError.requestId}</p>
                      </div>
                    )}
                  />
                ) : null}
                <OcrFieldTable
                  fields={fields}
                  activeFieldId={activeField?.field_id}
                  readOnly={!canEdit}
                  submissionReviewIds={submissionReviewFieldIds}
                  onChange={(id, patch) => {
                    if (['name', 'value', 'unit', 'reference_range', 'exclude'].some((key) => key in patch)) {
                      setSubmissionReviewFieldIds((current) => current.filter((fieldId) => fieldId !== id))
                    }
                    setFields((current) => current.map((field) => field.field_id === id ? { ...field, ...patch } : field))
                  }}
                  onLocate={(field) => focusField(field.field_id)}
                />
                {canEdit ? (
                  <div className="ocr-submit-bar">
                    <div>
                      <strong>{allConfirmed ? '全部指标已完成逐项确认' : `还有 ${fields.length - confirmedCount} 行待确认`}</strong>
                      <span>当前修改 {modifiedCount} 项；提交时将包含全部字段及明确排除项。</span>
                    </div>
                    <Button type="primary" size="large" icon={<CheckOutlined />} disabled={!canSubmit} onClick={() => setReviewOpen(true)}>
                      提交确认结果
                    </Button>
                  </div>
                ) : null}
              </section>
            </div>
          ) : <EmptyState title="暂无可确认的 OCR 字段" description="服务端未返回指标字段，请查看任务状态或重试解析，前端不会补造指标。" />}
        </>
      ) : null}

      {confirmMutation.error && !confirmationReviewError ? <Alert type="error" showIcon message={toErrorViewModel(confirmMutation.error).message} description={toErrorViewModel(confirmMutation.error).requestId} /> : null}

      <Modal
        title="提交前最后核对"
        open={reviewOpen}
        okText="确认并提交"
        cancelText="返回检查"
        confirmLoading={confirmMutation.isPending}
        focusTriggerAfterClose={!confirmationReviewError}
        onCancel={() => setReviewOpen(false)}
        onOk={() => confirmMutation.mutate()}
      >
        <div className="ocr-submit-summary">
          <CheckOutlined />
          <p>报告日期：<strong>{reportDate}</strong></p>
          <p>你修改了 <strong>{modifiedCount}</strong> 项，明确排除 <strong>{fields.filter((field) => field.exclude).length}</strong> 项。</p>
          <p>提交后，未排除的确认指标将写入正式健康档案，并继续生成报告解读。</p>
        </div>
      </Modal>
    </div>
  )
}
