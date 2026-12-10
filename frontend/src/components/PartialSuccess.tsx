import { Alert } from 'antd'

interface PartialSuccessProps {
  missingItems?: string[]
  description?: string
}

export function PartialSuccess({ missingItems = [], description }: PartialSuccessProps) {
  const missing = missingItems.length > 0 ? `暂不可用：${missingItems.join('、')}。` : ''
  return (
    <Alert
      className="partial-success-notice"
      type="warning"
      showIcon
      message="部分内容暂不可用"
      description={description ?? `已加载的内容可正常查看。${missing}可稍后重试缺失部分。`}
    />
  )
}
