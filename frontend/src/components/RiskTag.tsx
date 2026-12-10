import {
  AlertFilled,
  ExclamationCircleFilled,
  InfoCircleFilled,
  WarningFilled,
} from '@ant-design/icons'
import type { RiskLevel } from '../types/views'

const riskConfig = {
  info: { label: '一般信息', icon: InfoCircleFilled },
  attention: { label: '建议关注，可咨询医生', icon: ExclamationCircleFilled },
  urgent: { label: '建议尽快就医', icon: WarningFilled },
  emergency: {
    label: '紧急：请立即拨打 120 或前往急诊',
    icon: AlertFilled,
  },
} satisfies Record<RiskLevel, { label: string; icon: typeof InfoCircleFilled }>

export function RiskTag({ level }: { level: RiskLevel }) {
  const { label, icon: Icon } = riskConfig[level]
  return (
    <span className={`risk-tag risk-tag--${level}`} data-risk-level={level}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}
