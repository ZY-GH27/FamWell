import { Alert } from 'antd'

interface HumanReviewBannerProps {
  needHumanReview?: boolean
}

export function HumanReviewBanner({ needHumanReview = false }: HumanReviewBannerProps) {
  if (!needHumanReview) return null
  return (
    <Alert
      className="human-review-banner"
      type="warning"
      showIcon
      message="该结果需要医生或药师确认"
    />
  )
}
