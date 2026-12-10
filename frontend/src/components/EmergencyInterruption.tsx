import { useEffect, useState } from 'react'
import { EmergencyAlert } from './EmergencyAlert'
import { HumanReviewBanner } from './HumanReviewBanner'
import { RiskTag } from './RiskTag'

interface EmergencyInterruptionProps {
  emergencyKey: string
  needHumanReview?: boolean
  /** 复核期间隐藏风险内容，但不卸载组件，避免同一记录再次弹窗。 */
  suspended?: boolean
}

/** 同一紧急记录重取保持关闭，新紧急记录到达时重新中断并自动提示。 */
export function EmergencyInterruption({
  emergencyKey,
  needHumanReview = false,
  suspended = false,
}: EmergencyInterruptionProps) {
  const [emergencyOpen, setEmergencyOpen] = useState(true)

  useEffect(() => {
    setEmergencyOpen(true)
  }, [emergencyKey])

  if (suspended) return null

  return (
    <>
      <section className="emergency-interruption" aria-label="紧急状态">
        <RiskTag level="emergency" />
        <p>紧急流程已中断普通操作，请优先采取紧急行动。</p>
        <HumanReviewBanner needHumanReview={needHumanReview} />
      </section>
      <EmergencyAlert open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
    </>
  )
}
