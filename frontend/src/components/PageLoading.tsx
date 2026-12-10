import { Spin } from 'antd'

export function PageLoading({ label = '正在加载，请稍候' }: { label?: string }) {
  return (
    <div className="state-panel" role="status" aria-live="polite">
      <Spin size="large" />
      <p className="state-panel__loading-label">{label}</p>
    </div>
  )
}
