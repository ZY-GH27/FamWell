import {
  CheckCircleOutlined,
  ExclamationCircleOutlined,
  StopOutlined,
} from '@ant-design/icons'
import { Alert, Button, Input, Space, Tag } from 'antd'
import { useEffect, useState } from 'react'
import { AgentResultCard } from '@/components/AgentResultCard'
import { EvidenceList } from '@/components/EvidenceList'
import { ErrorState } from '@/components/ErrorState'
import type { MedicationScreening } from '@/api/medication'
import { explainMedicationScreening } from '@/api/medication'
import type { components } from '@/types/api'
import { formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { MEDICATION_FINDING_TYPES } from './medicationUtils'

const levelLabels = {
  notice: '普通注意',
  consult: '需咨询',
  blocked: '高风险阻断',
} as const

export function SafetyScreeningCard({
  screening,
  orderId,
  orderStatus,
}: {
  screening: MedicationScreening
  orderId: string
  orderStatus: components['schemas']['Medication']['order_status']
}) {
  const [question, setQuestion] = useState('')
  const [explanation, setExplanation] = useState<components['schemas']['AgentResult'] | null>(null)
  const [explaining, setExplaining] = useState(false)
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    setQuestion('')
    setExplanation(null)
    setError(null)
  }, [orderId, screening.screening_id])

  const blocked = screening.blocked || screening.risk_level === 'urgent'
  const confirmedHold = blocked && orderStatus === 'confirmed'
  const consult = !blocked && (screening.need_human_review || screening.items.some((item) => item.level === 'consult'))

  async function explain(withQuestion: boolean) {
    setExplaining(true)
    setError(null)
    try {
      const result = await explainMedicationScreening(
        orderId,
        withQuestion ? question : undefined,
      )
      setExplanation(result)
    } catch (reason: unknown) {
      setError(reason)
    } finally {
      setExplaining(false)
    }
  }

  return (
    <section
      className={`screening-card screening-card--${blocked ? 'blocked' : consult ? 'consult' : 'notice'}`}
      aria-label="用药安全初筛结果"
      data-testid="medication-screening"
    >
      <div className="screening-card__summary">
        <span className="screening-card__symbol" aria-hidden="true">
          {blocked ? <StopOutlined /> : consult ? <ExclamationCircleOutlined /> : <CheckCircleOutlined />}
        </span>
        <div>
          <span className="screening-card__kicker">规则版本 {screening.rule_version}</span>
          <h3>{blocked ? '高风险阻断' : consult ? '需咨询' : '普通注意'}</h3>
          <p>
            {blocked
              ? '请联系医生或药师确认后再使用'
              : consult
                ? '以下事项需要医生或药师确认，系统不会自行改变医嘱。'
                : '请留意以下初筛信息；初筛不替代医生或药师判断。'}
          </p>
        </div>
        <Tag color={blocked ? 'error' : consult ? 'warning' : 'info'}>
          {confirmedHold ? '后续计划与提醒已暂挂' : blocked ? '计划无法生成' : consult ? '需要人工复核' : '已完成初筛'}
        </Tag>
      </div>

      <div className="screening-card__meta">
        <span>初筛时间：{formatDateTime(screening.checked_at)}（上海时区）</span>
        <span>需人工复核：{screening.need_human_review ? '是' : '否'}</span>
      </div>

      {screening.items.length > 0 ? (
        <div className="screening-findings">
          {screening.items.map((item, index) => (
            <article className={`screening-finding screening-finding--${item.level}`} key={`${item.type}-${index}`}>
              <div className="screening-finding__heading">
                <Tag color={item.level === 'blocked' ? 'error' : item.level === 'consult' ? 'warning' : 'info'}>
                  {levelLabels[item.level]}
                </Tag>
                <strong>{MEDICATION_FINDING_TYPES[item.type] ?? item.type}</strong>
                {item.need_human_review ? <span>需医生或药师确认</span> : null}
              </div>
              <p>{item.message}</p>
              <EvidenceList items={[item.evidence]} emptyText="依据来源未知" />
            </article>
          ))}
        </div>
      ) : (
        <p className="screening-card__empty">本次规则初筛未返回风险条目，请继续以既有医嘱为准。</p>
      )}

      {screening.uncertainties.length > 0 ? (
        <div className="screening-uncertainties">
          <strong>初筛边界</strong>
          <ul>{screening.uncertainties.map((item) => <li key={item}>{item}</li>)}</ul>
        </div>
      ) : null}

      <div className="screening-explanation">
        <div className="screening-explanation__actions">
          <Button onClick={() => void explain(false)} loading={explaining && !question.trim()}>
            解释初筛结果与依据
          </Button>
        </div>
        <label className="screening-question">
          <span>需要向医生或药师咨询的问题（选填）</span>
          <Input.TextArea
            aria-label="用药咨询问题"
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            maxLength={1000}
            rows={3}
            placeholder="记录要咨询的原问题；医学决策将转交医生或药师"
          />
        </label>
        <Button
          disabled={!question.trim()}
          loading={explaining && Boolean(question.trim())}
          onClick={() => void explain(true)}
        >
          提交咨询问题
        </Button>
        {error ? (
          <ErrorState
            message={toErrorViewModel(error).message}
            requestId={toErrorViewModel(error).requestId}
            timeout={toErrorViewModel(error).timeout}
            onRetry={() => void explain(Boolean(question.trim()))}
          />
        ) : null}
        {explanation ? (
          <div className="screening-explanation__result">
            <Space direction="vertical" size={12}>
              <span>Agent 回复（原样展示）</span>
              <AgentResultCard result={explanation} />
            </Space>
          </div>
        ) : null}
      </div>
      {blocked ? (
        <Alert
          type="error"
          showIcon
          message="请联系医生或药师确认后再使用"
          description={confirmedHold
            ? '医嘱仍保持已确认，后续计划与提醒已暂挂，历史打卡记录保留。本页没有绕过安全初筛的入口。'
            : orderStatus === 'ended'
              ? '该医嘱疗程已结束，保留原始医嘱与历史打卡，不提供续方或修改入口。'
              : '该记录保留为草稿，不会生成服药计划。本页没有绕过安全初筛的入口。'}
        />
      ) : null}
    </section>
  )
}
