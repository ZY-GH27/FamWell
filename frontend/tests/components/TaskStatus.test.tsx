import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TaskStatus } from '../../src/components/TaskStatus'
import type { AsyncTaskStatus } from '../../src/types/views'

const labels: Array<[AsyncTaskStatus, string]> = [
  ['uploaded', '已上传'],
  ['processing', '处理中'],
  ['need_confirmation', '待确认'],
  ['completed', '已完成'],
  ['failed', '处理失败'],
]

describe('TaskStatus', () => {
  it.each(labels)('覆盖 %s 状态', (status, label) => {
    render(<TaskStatus status={status} />)
    expect(screen.getByText(label)).toBeVisible()
  })

  it('处理中显示受限进度', () => {
    render(<TaskStatus status="processing" progress={140} />)
    expect(screen.getByRole('progressbar', { name: '任务进度' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    )
  })

  it('失败时显示公开原因并支持重试', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <TaskStatus
        status="failed"
        failure={{ code: 70001, message: 'Agent 服务不可用', retryable: true }}
        onRetry={onRetry}
      />,
    )
    expect(screen.getByText('Agent 服务不可用')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '重试' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})
