import { DownloadOutlined, FilePdfOutlined, SolutionOutlined } from '@ant-design/icons'
import { Button, DatePicker, Empty, Form } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { createVisitPackage, downloadVisitPackage } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { QueryError } from '@/features/shared/QueryError'
import { useCareScope } from '@/features/shared/useCareScope'
import { formatDate, formatDateTime } from '@/utils/time'
import type { components } from '@/types/api'

interface PackageForm {
  range: [Dayjs, Dayjs]
}

interface ScopedValue<T> {
  scopeKey: string
  value: T
}

interface CreateStatus {
  pending: boolean
  error?: unknown
}

function defaultPackageRange(): [Dayjs, Dayjs] {
  const to = dayjs()
  return [to.subtract(30, 'day'), to]
}

export function VisitPackagePage() {
  const { familyId, memberId, access, ...accessQuery } = useCareScope()
  const [form] = Form.useForm<PackageForm>()
  const scopeKey = `${familyId ?? ''}:${memberId ?? ''}`
  const scopeKeyRef = useRef(scopeKey)
  scopeKeyRef.current = scopeKey
  const createRequestRef = useRef(0)
  const pdfRequestRef = useRef(0)
  const pdfModeRef = useRef<'preview' | 'download'>('preview')
  const pdfUrlRef = useRef<string>()
  const [packageState, setPackageState] = useState<ScopedValue<components['schemas']['VisitPackage']>>()
  const [createState, setCreateState] = useState<ScopedValue<CreateStatus>>()
  const [pdfPreviewState, setPdfPreviewState] = useState<ScopedValue<string>>()
  const [pdfErrorState, setPdfErrorState] = useState<ScopedValue<unknown>>()
  const [pdfLoadingState, setPdfLoadingState] = useState<ScopedValue<'preview' | 'download'>>()

  const visitPackage = packageState?.scopeKey === scopeKey ? packageState.value : undefined
  const currentCreateState = createState?.scopeKey === scopeKey ? createState.value : undefined
  const createPending = currentCreateState?.pending ?? false
  const pdfUrl = pdfPreviewState?.scopeKey === scopeKey ? pdfPreviewState.value : undefined
  const pdfError = pdfErrorState?.scopeKey === scopeKey ? pdfErrorState.value : undefined
  const pdfLoading = pdfLoadingState?.scopeKey === scopeKey ? pdfLoadingState.value : undefined

  function revokePdfUrl() {
    if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
    pdfUrlRef.current = undefined
    setPdfPreviewState(undefined)
  }

  useEffect(() => {
    createRequestRef.current += 1
    pdfRequestRef.current += 1
    setPackageState(undefined)
    setCreateState(undefined)
    setPdfErrorState(undefined)
    setPdfLoadingState(undefined)
    revokePdfUrl()
    return () => {
      createRequestRef.current += 1
      pdfRequestRef.current += 1
      if (pdfUrlRef.current) URL.revokeObjectURL(pdfUrlRef.current)
      pdfUrlRef.current = undefined
    }
  }, [scopeKey])

  async function submit(values: PackageForm) {
    if (!familyId || !memberId) return
    const requestScope = scopeKey
    const requestId = ++createRequestRef.current
    setCreateState({ scopeKey: requestScope, value: { pending: true } })
    try {
      const data = await createVisitPackage({
        family_id: familyId,
        member_id: memberId,
        from: values.range[0].toISOString(),
        to: values.range[1].toISOString(),
      })
      if (scopeKeyRef.current !== requestScope || createRequestRef.current !== requestId) return
      pdfRequestRef.current += 1
      revokePdfUrl()
      setPdfErrorState(undefined)
      setPdfLoadingState(undefined)
      setPackageState({ scopeKey: requestScope, value: data })
      setCreateState({ scopeKey: requestScope, value: { pending: false } })
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || createRequestRef.current !== requestId) return
      setCreateState({ scopeKey: requestScope, value: { pending: false, error } })
    }
  }

  async function loadPdf(mode: 'preview' | 'download') {
    if (!visitPackage) return
    pdfModeRef.current = mode
    const requestScope = scopeKey
    const packageId = visitPackage.id
    const requestId = ++pdfRequestRef.current
    setPdfLoadingState({ scopeKey: requestScope, value: mode })
    setPdfErrorState(undefined)
    try {
      const blob = await downloadVisitPackage(packageId, mode === 'download')
      if (scopeKeyRef.current !== requestScope || pdfRequestRef.current !== requestId) return
      const url = URL.createObjectURL(blob)
      if (mode === 'preview') {
        revokePdfUrl()
        pdfUrlRef.current = url
        setPdfPreviewState({ scopeKey: requestScope, value: url })
      } else {
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `康护家-就诊资料包-${dayjs().format('YYYYMMDD-HHmm')}.pdf`
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    } catch (error) {
      if (scopeKeyRef.current !== requestScope || pdfRequestRef.current !== requestId) return
      setPdfErrorState({ scopeKey: requestScope, value: error })
    } finally {
      if (scopeKeyRef.current === requestScope && pdfRequestRef.current === requestId) {
        setPdfLoadingState(undefined)
      }
    }
  }

  const selfOnly = Boolean(access?.profile)

  return (
    <div className="business-page care-page">
      <header className="care-page-header care-page-header--package">
        <div className="care-page-header__copy">
          <span className="care-page-header__eyebrow"><SolutionOutlined />就诊准备 · 本人专用</span>
          <h2>就诊资料包</h2>
          <p>汇总近期报告、当前用药、近 30 天监测、过敏史和待咨询问题；PDF 由后端生成，前端只负责鉴权下载。</p>
        </div>
      </header>
      {!familyId || !memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
      {familyId && memberId && accessQuery.isLoading ? <PageLoading label="正在复核资料包权限" /> : null}
      {familyId && memberId && accessQuery.isError ? <QueryError error={accessQuery.error} permissionDescription="资料包授权复核未通过，已隐藏既有内容。" onRetry={() => void accessQuery.refetch()} /> : null}
      {familyId && memberId && accessQuery.isSuccess && !selfOnly ? <NoPermission description="就诊资料包仅成员本人可创建、预览与下载，照护者不可导出。" /> : null}
      {familyId && memberId && selfOnly ? (
        <>
          <section className="business-surface care-surface package-create">
            <div className="surface-heading"><div><h3>选择资料时间范围</h3><p>接口同步返回 completed 后直接展示，不创建轮询任务。</p></div></div>
            <Form<PackageForm>
              form={form}
              layout="vertical"
              initialValues={{ range: defaultPackageRange() }}
              onFinish={(values) => void submit(values)}
              disabled={createPending}
            >
              <Form.Item name="range" label="资料起止时间（终点不含）" rules={[{ required: true, message: '请选择资料时间范围' }]}>
                <DatePicker.RangePicker showTime={{ format: 'HH:mm' }} />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={createPending}>生成就诊资料包</Button>
            </Form>
            {currentCreateState?.error ? <QueryError error={currentCreateState.error} onRetry={() => void form.validateFields().then(submit)} /> : null}
          </section>
          {visitPackage ? (
            <section className="business-surface care-surface package-preview">
              <div className="package-preview__toolbar">
                <div><span>资料包已生成</span><h3>{formatDateTime(visitPackage.payload.from)} — {formatDateTime(visitPackage.payload.to)}</h3></div>
                <div><Button icon={<FilePdfOutlined />} loading={pdfLoading === 'preview'} onClick={() => void loadPdf('preview')}>预览 PDF</Button><Button type="primary" icon={<DownloadOutlined />} loading={pdfLoading === 'download'} onClick={() => void loadPdf('download')}>下载 PDF</Button></div>
              </div>
              {pdfError ? <QueryError error={pdfError} onRetry={() => void loadPdf(pdfModeRef.current)} /> : null}
              <div className="package-sections">
                <section><h4>近期报告摘要与确认指标</h4>{visitPackage.payload.report_summaries.length ? visitPackage.payload.report_summaries.map((report) => <article key={report.id}><strong>{report.title}</strong><span>{formatDate(report.report_date)}</span>{report.indicators?.length ? <ul>{report.indicators.map((indicator) => <li key={indicator.record_id}>{indicator.name}：{indicator.value} {indicator.unit}（{indicator.flag}）</li>)}</ul> : <p>暂无人工确认指标</p>}</article>) : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无近期报告" />}</section>
                <section><h4>当前用药</h4>{visitPackage.payload.current_medications.length ? <ul>{visitPackage.payload.current_medications.map((medication, index) => <li key={`${medication.name}-${index}`}><strong>{medication.name}</strong><span>{medication.dosage ?? '剂量未确认'} · {medication.order_status}</span></li>)}</ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无当前用药" />}</section>
                <section className="package-sections__wide"><h4>近 30 天监测</h4>{visitPackage.payload.monitoring_trend.length ? <div className="care-table-scroll"><table><thead><tr><th>时间</th><th>指标</th><th>原值</th><th>来源</th></tr></thead><tbody>{visitPackage.payload.monitoring_trend.map((metric) => <tr key={metric.metric_id}><td>{formatDateTime(metric.measured_at)}</td><td>{metric.metric_name}{metric.glucose_context ? `（${metric.glucose_context}）` : ''}</td><td><strong>{metric.value} {metric.unit}</strong></td><td>{metric.source === 'simulated_device' ? <SimulatedBadge /> : '手动录入'}</td></tr>)}</tbody></table></div> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无监测记录" />}</section>
                <section><h4>过敏史</h4>{visitPackage.payload.allergies.length ? <ul>{visitPackage.payload.allergies.map((allergy) => <li key={allergy}>{allergy}</li>)}</ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无已记录过敏史" />}</section>
                <section><h4>待咨询问题</h4>{visitPackage.payload.questions.length ? <ul>{visitPackage.payload.questions.map((question) => <li key={question}>{question}</li>)}</ul> : <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无待咨询问题" />}</section>
              </div>
              {pdfUrl ? <iframe className="package-pdf-preview" src={pdfUrl} title="就诊资料包 PDF 预览" /> : null}
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
