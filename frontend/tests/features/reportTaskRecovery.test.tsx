import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAgentTask, streamAgentEvents } from '../../src/api/agent'
import { BusinessError } from '../../src/api/client'
import { retryReport } from '../../src/api/report'
import { ReportTaskTracker } from '../../src/features/reports/ReportTaskTracker'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/agent', () => ({
  getAgentTask: vi.fn(),
  streamAgentEvents: vi.fn(),
}))
vi.mock('../../src/api/report', () => ({ retryReport: vi.fn() }))

type AgentTask = components['schemas']['AgentTask']
type AsyncStatus = components['schemas']['AsyncStatus']

const reportTask: components['schemas']['ReportTask'] = {
  report_id: '00000000-0000-4000-8000-000000000431',
  task_id: '00000000-0000-4000-8000-000000000432',
  status: 'processing',
}

function makeTask(status: AsyncStatus): AgentTask {
  return {
    task_id: reportTask.task_id,
    member_id: 'member-synthetic',
    workflow: 'report_to_followup',
    status,
    trace_id: '00000000-0000-4000-8000-000000000433',
    result: null,
    failure:
      status === 'failed'
        ? { code: 70001, message: '智能服务暂不可用', retryable: true }
        : null,
    created_at: '2026-11-27T08:00:00+08:00',
    progress: status === 'processing' ? 40 : 100,
  }
}

function renderTracker(status: AsyncStatus = 'processing') {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ReportTaskTracker reportTask={{ ...reportTask, status }} canWrite confirmed />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

function pendingStream() {
  return (_taskId: string, { signal }: { signal?: AbortSignal }) =>
    new Promise<void>((_, reject) => {
      signal?.addEventListener(
        'abort',
        () => reject(new DOMException('Aborted', 'AbortError')),
        { once: true },
      )
    })
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(retryReport).mockResolvedValue({ ...reportTask, status: 'processing' })
})

describe('D-03-03 报告任务断流恢复', () => {
  it('心跳后正常 EOF 也查询同一任务，并恢复核对 OCR 结果入口', async () => {
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('processing'))
      .mockResolvedValueOnce(makeTask('need_confirmation'))
    vi.mocked(streamAgentEvents).mockResolvedValue()
    renderTracker()

    expect(
      await screen.findByRole('link', { name: /核对 OCR 结果/ }, { timeout: 1_000 }),
    ).toBeVisible()
    expect(getAgentTask).toHaveBeenCalledTimes(2)
    expect(getAgentTask).toHaveBeenLastCalledWith(reportTask.task_id)
    expect(streamAgentEvents).toHaveBeenCalledTimes(1)
  })

  it('仍在处理时才重连，并携带最后事件标识', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('processing'))
    vi.mocked(streamAgentEvents).mockImplementation(async (_taskId, { onEvent }) => {
      await onEvent({
        event: 'progress',
        id: 'event-synthetic-1',
        data: { task_id: reportTask.task_id, status: 'processing', progress: 45 },
      })
    })
    renderTracker()

    await vi.waitFor(() => expect(streamAgentEvents).toHaveBeenCalledTimes(2), {
      timeout: 4_000,
    })
    expect(getAgentTask).toHaveBeenCalledTimes(3)
    expect(vi.mocked(streamAgentEvents).mock.calls[1]?.[0]).toBe(reportTask.task_id)
    expect(vi.mocked(streamAgentEvents).mock.calls[1]?.[1]).toMatchObject({
      lastEventId: 'event-synthetic-1',
    })
  })

  it('正常终态事件保持原有查询刷新，不额外重连', async () => {
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('processing'))
      .mockResolvedValueOnce(makeTask('need_confirmation'))
    vi.mocked(streamAgentEvents).mockImplementation(async (_taskId, { onEvent }) => {
      await onEvent({
        event: 'progress',
        id: 'event-synthetic-terminal',
        data: { task_id: reportTask.task_id, status: 'need_confirmation', progress: 100 },
      })
    })
    renderTracker()

    expect(await screen.findByRole('link', { name: /核对 OCR 结果/ })).toBeVisible()
    expect(getAgentTask).toHaveBeenCalledTimes(2)
    expect(streamAgentEvents).toHaveBeenCalledTimes(1)
  })

  it('主动卸载会取消事件流，不再查询或重连', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('processing'))
    let streamSignal: AbortSignal | undefined
    vi.mocked(streamAgentEvents).mockImplementation((taskId, options) => {
      streamSignal = options.signal
      return pendingStream()(taskId, options)
    })
    const view = renderTracker()
    await vi.waitFor(() => expect(streamAgentEvents).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(getAgentTask).toHaveBeenCalledTimes(1))

    await act(async () => {
      view.unmount()
      await Promise.resolve()
    })
    expect(streamSignal?.aborted).toBe(true)
    expect(getAgentTask).toHaveBeenCalledTimes(1)
    expect(streamAgentEvents).toHaveBeenCalledTimes(1)
  })

  it('权限失败明确展示并停止重连', async () => {
    const denied = new BusinessError(20002, '暂无访问权限', 'request-synthetic', {}, 403)
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('processing'))
      .mockRejectedValueOnce(denied)
    vi.mocked(streamAgentEvents).mockRejectedValue(denied)
    renderTracker()

    expect((await screen.findAllByText('暂无访问权限')).length).toBeGreaterThan(0)
    await vi.waitFor(() => expect(getAgentTask).toHaveBeenCalledTimes(2))
    expect(streamAgentEvents).toHaveBeenCalledTimes(1)
  })

  it('失败重试仍追踪原任务，断流后可恢复到确认入口', async () => {
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('failed'))
      .mockResolvedValueOnce(makeTask('need_confirmation'))
    vi.mocked(streamAgentEvents)
      .mockImplementationOnce(pendingStream())
      .mockResolvedValueOnce()
    const user = userEvent.setup()
    renderTracker('failed')

    await user.click(await screen.findByRole('button', { name: /重试当前任务/ }))
    expect(await screen.findByRole('link', { name: /核对 OCR 结果/ })).toBeVisible()
    expect(retryReport).toHaveBeenCalledTimes(1)
    expect(retryReport).toHaveBeenCalledWith(reportTask.report_id)
    expect(streamAgentEvents).toHaveBeenCalledTimes(2)
    for (const call of vi.mocked(streamAgentEvents).mock.calls) {
      expect(call[0]).toBe(reportTask.task_id)
    }
  })
})
