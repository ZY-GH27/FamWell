import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons'
import { Button } from 'antd'
import { Link } from 'react-router-dom'
import type { components } from '@/types/api'

interface FailureContent {
  title: string
  message: string
  detail: string
}

function failureContent(failure: components['schemas']['PublicFailure'] | null): FailureContent {
  if (failure?.code === 70002) {
    return {
      title: '任务超时',
      message: '任务处理超时，你的数据未受影响。',
      detail: '可重试查询原任务状态，不会重复创建任务；也可以返回入口重新选择资料。',
    }
  }
  if (failure?.code === 70003) {
    return {
      title: '暂无足够依据',
      message: '知识库暂无可用结果。',
      detail: '本次不生成缺乏依据的推断性结论，可稍后重试或咨询专业人员。',
    }
  }
  if (failure?.code === 70004) {
    return {
      title: '结果未通过安全校验',
      message: '智能分析返回内容不符合结构契约，已阻止展示。',
      detail: '你的原始数据未受影响，请重新查询或联系管理员核对任务。',
    }
  }
  return {
    title: '智能分析暂不可用',
    message: '智能分析暂不可用，请稍后重试，你的数据未受影响',
    detail: failure?.message && failure.code !== 70001
      ? failure.message
      : '未生成替代性医学结论。可重新查询原任务，或返回任务入口。',
  }
}

export function AgentTaskFailure({
  taskId,
  failure,
  onRetry,
  retrying = false,
}: {
  taskId: string
  failure: components['schemas']['PublicFailure'] | null
  onRetry: () => void
  retrying?: boolean
}) {
  const content = failureContent(failure)
  return (
    <section className={`agent-failure${failure?.code === 70002 ? ' agent-failure--timeout' : ''}`} role="alert">
      <span className="agent-failure__code">{failure?.code ?? 70001}</span>
      <h3>{content.title}</h3>
      <strong>{content.message}</strong>
      <p>{content.detail}</p>
      <p className="agent-failure__task">任务 ID：<code>{taskId}</code></p>
      <div className="agent-failure__actions">
        <Button icon={<ReloadOutlined />} loading={retrying} onClick={onRetry}>重试查询原任务</Button>
        <Link className="secondary-action" to="/agent"><ArrowLeftOutlined />返回任务入口</Link>
      </div>
    </section>
  )
}
