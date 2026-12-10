import { Alert } from 'antd'

export type SafetyNoticeKind = 'urgent' | 'high_risk_medication' | 'model_failure'

const messages: Record<SafetyNoticeKind, string> = {
  urgent: '建议尽快就医',
  high_risk_medication: '该问题需要医生或药师确认，系统不会自动调整用药。',
  model_failure: '暂时无法生成可靠结果，请稍后重试或咨询医生/药师。',
}

/** FE-01 场景级补充文案，不改写全局 RiskTag 的安全底线文案。 */
export function SafetyNotice({ kind }: { kind: SafetyNoticeKind }) {
  return (
    <Alert
      className={`safety-notice safety-notice--${kind}`}
      type={kind === 'model_failure' ? 'info' : 'warning'}
      showIcon
      message={messages[kind]}
    />
  )
}
