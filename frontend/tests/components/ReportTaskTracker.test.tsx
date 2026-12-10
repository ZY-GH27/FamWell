import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { retryReport } from '../../src/api/report'
import { ReportTaskTracker } from '../../src/features/reports/ReportTaskTracker'
import { useAgentTask } from '../../src/features/reports/useAgentTask'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/report', () => ({ retryReport: vi.fn() }))
vi.mock('../../src/features/reports/useAgentTask', () => ({ useAgentTask: vi.fn() }))

const reportTask: components['schemas']['ReportTask'] = {
  report_id: '00000000-0000-4000-8000-000000000421',
  task_id: '00000000-0000-4000-8000-000000000422',
  status: 'failed',
}

function mockFailure(code: number, retryable = true) {
  const retryStream = vi.fn()
  vi.mocked(useAgentTask).mockReturnValue({
    task: {
      task_id: reportTask.task_id,
      member_id: 'member-synthetic',
      workflow: 'report_to_followup',
      status: 'failed',
      trace_id: '00000000-0000-4000-8000-000000000423',
      result: null,
      failure: { code, message: code === 70003 ? '知识库暂无可引用结果' : '智能服务暂不可用', retryable },
      created_at: '2026-11-27T08:00:00+08:00',
      progress: 60,
    },
    query: { isPending: false },
    error: null,
    streamError: null,
    connected: false,
    stalled: false,
    retryStream,
  } as unknown as ReturnType<typeof useAgentTask>)
  return retryStream
}

function renderTracker(confirmed = true) {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { retry: false } } })}>
      <MemoryRouter><ReportTaskTracker reportTask={reportTask} canWrite confirmed={confirmed} /></MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(retryReport).mockResolvedValue({ ...reportTask, status: 'processing' })
})

describe('报告失败与降级', () => {
  it('Agent 失败明确保留已确认指标，并允许重试原报告任务', async () => {
    const user = userEvent.setup()
    const retryStream = mockFailure(70004)
    renderTracker()
    expect(screen.getByText('智能解读暂不可用，已确认的指标已保存')).toBeVisible()
    expect(screen.getAllByText('智能服务暂不可用')).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: /重试当前任务/ }))
    expect(retryReport).toHaveBeenCalledWith(reportTask.report_id)
    expect(retryStream).toHaveBeenCalledTimes(1)
  })

  it('知识库无结果不隐藏状态；解析未确认时不误称指标已保存', () => {
    mockFailure(70003, false)
    renderTracker(false)
    expect(screen.getByText('报告处理失败')).toBeVisible()
    expect(screen.getByText('暂无可引用依据')).toBeVisible()
    expect(screen.queryByText(/已确认的指标已保存/)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /重试当前任务/ })).not.toBeInTheDocument()
  })
})
