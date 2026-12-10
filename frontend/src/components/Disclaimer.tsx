import { SafetyCertificateOutlined } from '@ant-design/icons'

export function Disclaimer() {
  return (
    <div
      className="disclaimer"
      role="note"
      aria-label="本系统为健康管理辅助工具，不能替代医生诊断和治疗。"
    >
      <SafetyCertificateOutlined aria-hidden="true" />
      <span>本系统为健康管理辅助工具，不能替代医生诊断和治疗。</span>
    </div>
  )
}
