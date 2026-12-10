import { CheckCircleOutlined, ClockCircleOutlined, StopOutlined } from '@ant-design/icons'
import { Alert, Button, DatePicker, Modal, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import type { CheckinRequest, MedicationPlan } from './checkinTypes'
import { ErrorState } from '@/components/ErrorState'
import { DISPLAY_TIMEZONE, formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { PLAN_STATUS } from './medicationUtils'

export function CheckinPlanCard({
  plan,
  canWrite,
  submitting = false,
  onCheckin,
  onRefresh,
}: {
  plan: MedicationPlan
  canWrite: boolean
  submitting?: boolean
  onCheckin: (plan: MedicationPlan, status: CheckinRequest['status'], actualAt?: string) => Promise<void>
  onRefresh: () => Promise<unknown> | void
}) {
  const [mode, setMode] = useState<CheckinRequest['status'] | null>(null)
  const [actualAt, setActualAt] = useState<Dayjs | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [validationError, setValidationError] = useState('')
  const status = plan.status ?? 'pending'
  const statusMeta = PLAN_STATUS[status]
  const actionable = canWrite && Boolean(plan.can_checkin) && (status === 'pending' || status === 'missed')

  useEffect(() => {
    setMode(null)
    setActualAt(null)
    setError(null)
    setValidationError('')
  }, [plan.plan_id, plan.status, plan.actual_at])

  async function submit() {
    if (!mode) return
    // 输入框展示的是上海墙钟时间，不能按浏览器所在时区解释。
    const actualAtShanghai = actualAt
      ? dayjs.tz(actualAt.format('YYYY-MM-DD HH:mm:ss'), DISPLAY_TIMEZONE)
      : null
    if (mode === 'taken') {
      if (!actualAtShanghai) {
        setValidationError('补记或打卡已服时，必须填写实际服药时间。')
        return
      }
      if (actualAtShanghai.isBefore(dayjs(plan.scheduled_at)) || actualAtShanghai.isAfter(dayjs())) {
        setValidationError('实际服药时间不能早于计划时间，也不能晚于当前时间。')
        return
      }
    }
    setError(null)
    setValidationError('')
    try {
      await onCheckin(plan, mode, mode === 'taken' ? actualAtShanghai!.toISOString() : undefined)
      setMode(null)
      setActualAt(null)
    } catch (reason: unknown) {
      setError(reason)
    }
  }

  return (
    <article className={`checkin-plan checkin-plan--${status}`} data-testid={`checkin-plan-${plan.plan_id}`}>
      <div className="checkin-plan__time">
        <strong>{dayjs(plan.scheduled_at).tz('Asia/Shanghai').format('HH:mm')}</strong>
        <span>{formatDateTime(plan.scheduled_at).slice(0, 10)}</span>
      </div>
      <div className="checkin-plan__content">
        <div className="checkin-plan__heading">
          <div><h4>{plan.medication_name}</h4><p>医嘱剂量：{plan.dosage}</p></div>
          <Tag color={statusMeta.color}>{statusMeta.label}</Tag>
        </div>
        <dl className="checkin-plan__facts">
          <div><dt>实际服药</dt><dd>{formatDateTime(plan.actual_at)}</dd></div>
          <div><dt>补记截止</dt><dd>{formatDateTime(plan.checkin_deadline)}</dd></div>
          <div><dt>医嘱状态</dt><dd>{plan.order_status === 'ended' ? '疗程结束' : '已确认'}</dd></div>
        </dl>
        {status === 'missed' ? (
          <Alert
            type="warning"
            showIcon
            message={actionable ? '已漏服，可在后端允许的时限内补记实际服药事实' : '已记录漏服'}
            description="这里只记录执行事实，不提供补服、改药或剂量建议。"
          />
        ) : null}
        {actionable ? (
          <div className="checkin-plan__actions">
            <Button type="primary" icon={<CheckCircleOutlined />} onClick={() => { setMode('taken'); setError(null) }}>
              {status === 'missed' ? '补记已服' : '记录已服'}
            </Button>
            <Button icon={<StopOutlined />} onClick={() => { setMode('skipped'); setError(null) }}>记录本次跳过</Button>
          </div>
        ) : canWrite && (status === 'pending' || status === 'missed') ? (
          <p className="checkin-plan__rule"><ClockCircleOutlined />当前不可打卡，以后端 can_checkin=false 和补记时限为准。</p>
        ) : null}
        {!canWrite ? <span className="checkin-plan__readonly">照护者只读，仅成员本人可打卡</span> : null}
      </div>

      <Modal
        title={mode === 'taken' ? '核对实际服药事实' : '确认记录本次跳过'}
        open={Boolean(mode)}
        onCancel={() => { if (!submitting) setMode(null) }}
        onOk={() => void submit()}
        confirmLoading={submitting}
        okText={mode === 'taken' ? '确认已服' : '确认跳过'}
        cancelText="返回"
        destroyOnHidden={false}
      >
        {mode === 'taken' ? (
          <div className="checkin-modal-content">
            <p>计划时间：{formatDateTime(plan.scheduled_at)}（上海时区）</p>
            <label>
              实际服药时间（上海时区，必填）
              <DatePicker
                aria-label="实际服药时间"
                showTime={{ format: 'HH:mm' }}
                format="YYYY-MM-DD HH:mm"
                value={actualAt}
                onChange={setActualAt}
                placeholder="按实际事实选择，不预填"
              />
            </label>
            <p className="field-help">漏服后补记只用于记录已发生的服药事实，不代表建议补服。</p>
          </div>
        ) : (
          <p>仅将这一次计划标记为“已跳过”，不会改变后续医嘱或生成任何用药建议。</p>
        )}
        {validationError ? <Alert type="warning" showIcon message={validationError} /> : null}
        {error ? (
          <ErrorState
            message={toErrorViewModel(error).message}
            requestId={toErrorViewModel(error).requestId}
            timeout={toErrorViewModel(error).timeout}
            onRetry={() => void onRefresh()}
          />
        ) : null}
      </Modal>
    </article>
  )
}
