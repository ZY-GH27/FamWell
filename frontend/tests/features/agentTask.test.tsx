import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAgentTask, getAgentTaskTrace, streamAgentEvents } from '../../src/api/agent'
import { BusinessError } from '../../src/api/client'
import { AgentTaskFailure } from '../../src/features/agent/AgentTaskFailure'
import { AgentTaskPage } from '../../src/features/agent/AgentTaskPage'
import { TechViewPage } from '../../src/features/agent/TechViewPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/agent', () => ({
  getAgentTask: vi.fn(),
  getAgentTaskTrace: vi.fn(),
  streamAgentEvents: vi.fn(),
}))

type AgentTask = components['schemas']['AgentTask']
type Trace = components['schemas']['Trace']
const taskId = '00000000-0000-4000-8000-000000006013'
const memberId = '00000000-0000-4000-8000-000000006002'
const result: components['schemas']['AgentResult'] = {
  summary: '合成报告解读已完成。',
  findings: ['ALT 高于本报告参考范围。'],
  actions: ['复查时向医生咨询'],
  uncertainties: ['未提供近期用药变化'],
  evidence: [{
    source_id: '00000000-0000-4000-8000-000000006101',
    title: '合成检验参考资料',
    section: '肝功能',
    excerpt: '合成摘录，仅用于界面测试。',
    url: null,
  }],
  risk_level: 'attention',
  need_human_review: true,
  trace_id: '00000000-0000-4000-8000-000000006014',
}

function makeTask(status: AgentTask['status'] = 'processing', patch: Partial<AgentTask> = {}): AgentTask {
  return {
    task_id: taskId,
    member_id: memberId,
    workflow: 'report_to_followup',
    status,
    trace_id: result.trace_id,
    result: status === 'completed' ? result : null,
    failure: null,
    created_at: '2026-11-30T08:00:00+08:00',
    progress: status === 'processing' ? 30 : 100,
    ...patch,
  }
}

const trace: Trace = {
  trace_id: result.trace_id,
  task_id: taskId,
  events: [{
    step: 'tool',
    status: 'started',
    duration_ms: null,
    at: '2026-11-30T08:00:02+08:00',
    agent_name: 'medication_agent',
    tool_name: 'medication_screening',
    knowledge_ids: ['00000000-0000-4000-8000-000000006101'],
    tokens: null,
    error_code: null,
    attempt: null,
    request_id: '00000000-0000-4000-8000-000000006017',
  }],
}

function pendingStream() {
  return (_id: string, { signal }: { signal?: AbortSignal }) => new Promise<void>((_, reject) => {
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })
  })
}

function renderRoute(element: React.ReactNode, path: string, route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={route} element={element} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-synthetic', username: 'synthetic', display_name: '合成用户', roles: ['caregiver'],
  })
  useSessionStore.getState().setCurrentMember(memberId, '合成成员')
  vi.mocked(getAgentTaskTrace).mockResolvedValue(structuredClone(trace))
  vi.mocked(streamAgentEvents).mockImplementation(pendingStream())
})

describe('FE-06 Agent 进度、结果与降级', () => {
  it('显示 SSE 百分比和 Trace 发布的步骤级进度', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask())
    vi.mocked(streamAgentEvents).mockImplementation(async (_id, { onEvent, signal }) => {
      await onEvent({
        event: 'progress', id: 'event-1',
        data: { task_id: taskId, status: 'processing', progress: 55 },
      })
      return pendingStream()(_id, { signal })
    })
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect((await screen.findAllByText('正在调用用药初筛工具')).length).toBeGreaterThan(0)
    expect(await screen.findByText('55%')).toBeVisible()
    expect(await screen.findByText('SSE 实时连接')).toBeVisible()
    expect(streamAgentEvents).toHaveBeenCalledWith(taskId, expect.objectContaining({ signal: expect.any(AbortSignal) }))
  })

  it('SSE 不可用时补查同一任务并明确进入轮询', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask())
    vi.mocked(streamAgentEvents).mockRejectedValue(
      new BusinessError(10007, '事件流未启用', 'request-synthetic', {}, 501),
    )
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect(await screen.findByText('实时连接暂不可用，已切换为自动轮询')).toBeVisible()
    expect(await screen.findByText('自动轮询中')).toBeVisible()
    await vi.waitFor(() => expect(getAgentTask).toHaveBeenCalledTimes(2))
    expect(vi.mocked(getAgentTask).mock.calls.every((call) => call[0] === taskId)).toBe(true)
  })

  it('终态补查询恢复 completion 与 subtasks，并分别列出成败', async () => {
    const partial = makeTask('completed', {
      completion: 'partial',
      subtasks: [
        { name: 'report_agent', status: 'completed', error_code: null },
        { name: 'chronic_agent', status: 'failed', error_code: 70002 },
      ],
      result: { ...result, summary: '体检解读已完成。' },
    })
    vi.mocked(getAgentTask).mockResolvedValue(partial)
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect(await screen.findByText('部分工具或专科任务未完成')).toBeVisible()
    expect(screen.getByText('体检解读 Agent')).toBeVisible()
    expect(screen.getByText('慢病管理 Agent')).toBeVisible()
    expect(screen.getByText(/错误码 70002/)).toBeVisible()
    expect(screen.getByText('体检解读已完成。')).toBeVisible()
  })

  it('模型失败与超时展示不同文案，并保留原任务重查', async () => {
    const user = userEvent.setup()
    const retry = vi.fn()
    const view = render(<MemoryRouter><AgentTaskFailure taskId={taskId} failure={{ code: 70001, message: 'Agent 服务不可用', retryable: false }} onRetry={retry} /></MemoryRouter>)
    expect(screen.getByText('智能分析暂不可用，请稍后重试，你的数据未受影响')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /重试查询原任务/ }))
    expect(retry).toHaveBeenCalledOnce()
    view.unmount()

    render(<MemoryRouter><AgentTaskFailure taskId={taskId} failure={{ code: 70002, message: 'Agent 任务超时', retryable: true }} onRetry={retry} /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: '任务超时' })).toBeVisible()
    expect(screen.getByRole('link', { name: /返回任务入口/ })).toHaveAttribute('href', '/agent')
  })

  it.each([
    [70003, '暂无足够依据'],
    [70004, '结果未通过安全校验'],
  ])('失败码 %i 有独立降级说明', (code, title) => {
    render(<MemoryRouter><AgentTaskFailure taskId={taskId} failure={{ code, message: '公开失败', retryable: true }} onRetry={() => undefined} /></MemoryRouter>)
    expect(screen.getByRole('heading', { name: title })).toBeVisible()
    expect(screen.getByText(taskId)).toBeVisible()
  })

  it('跨成员任务响应按无权限处理，不展示旧结果', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('completed', { member_id: 'another-member' }))
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect(await screen.findByText('暂无访问权限')).toBeVisible()
    expect(screen.queryByText(result.summary)).not.toBeInTheDocument()
    expect(screen.queryByText('查看来源')).not.toBeInTheDocument()
  })

  it('急症终态直接弹出 120 提示', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('completed', {
      completion: 'emergency',
      result: { ...result, summary: '立即拨打 120 或前往急诊', risk_level: 'emergency', need_human_review: true },
    }))
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect(await screen.findByRole('alertdialog')).toBeVisible()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute('href', 'tel:120')
  })
})

describe('FE-06 脱敏技术视图', () => {
  it('渲染实际拓扑、执行元数据与知识 ID，不渲染额外敏感载荷', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('completed'))
    vi.mocked(getAgentTaskTrace).mockResolvedValue({
      ...trace,
      events: [{ ...trace.events[0], status: 'completed', duration_ms: 28, tokens: null }],
    } as Trace & { raw_reasoning: string })
    const sensitiveTrace = {
      ...trace,
      raw_reasoning: 'SECRET-RAW-REASONING',
      events: [{ ...trace.events[0], status: 'completed' as const, duration_ms: 28, tool_payload: 'SECRET-TOOL-PAYLOAD' }],
    }
    vi.mocked(getAgentTaskTrace).mockResolvedValue(sensitiveTrace as Trace)
    renderRoute(<TechViewPage />, `/tech-view?task_id=${taskId}`, '/tech-view')

    expect(await screen.findByText('健康总控 Agent')).toBeVisible()
    expect(screen.getAllByText('体检解读 Agent · 慢病管理 Agent').length).toBeGreaterThan(0)
    expect(screen.getByText('00000000-0000-4000-8000-000000006101')).toBeVisible()
    expect(screen.getByText('28 ms')).toBeVisible()
    expect(screen.getAllByText('未知').length).toBeGreaterThan(0)
    expect(screen.queryByText('SECRET-RAW-REASONING')).not.toBeInTheDocument()
    expect(screen.queryByText('SECRET-TOOL-PAYLOAD')).not.toBeInTheDocument()
    expect(screen.queryByText(/原始思维链内容/)).not.toBeInTheDocument()
  })

  it('Trace 403 时拒绝展示旧事件，并在离开后清理非活动缓存', async () => {
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('completed'))
    vi.mocked(getAgentTaskTrace).mockRejectedValue(
      new BusinessError(20403, '无权访问该 Trace', 'request-forbidden', {}, 403),
    )
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const view = render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[`/tech-view?task_id=${taskId}`]}>
          <Routes><Route path="/tech-view" element={<TechViewPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('暂无访问权限')).toBeVisible()
    expect(screen.queryByText('medication_screening')).not.toBeInTheDocument()
    expect(screen.queryByText(result.trace_id)).not.toBeInTheDocument()
    view.unmount()
    expect(client.getQueryCache().findAll({ queryKey: ['agent-trace'], type: 'inactive' })).toHaveLength(0)
    expect(client.getQueryCache().findAll({ queryKey: ['agent-trace-task'], type: 'inactive' })).toHaveLength(0)
  })
})

describe('D-06-02 常驻页面撤权与恢复复核', () => {
  it('已完成结果在 5 秒内发现撤权，展开证据与任务引用一并清除', async () => {
    const denied = new BusinessError(20002, '授权已撤销', 'request-revoked', {}, 403)
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('completed'))
      .mockRejectedValue(denied)
    const user = userEvent.setup()
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')

    expect(await screen.findByText(result.summary)).toBeVisible()
    await user.click(screen.getByText('合成检验参考资料'))
    expect(screen.getByText(result.evidence[0]!.excerpt)).toBeVisible()
    await vi.waitFor(() => expect(screen.getByText('暂无访问权限')).toBeVisible(), { timeout: 5_500 })
    expect(screen.queryByText(result.summary)).not.toBeInTheDocument()
    expect(screen.queryByText(result.evidence[0]!.excerpt)).not.toBeInTheDocument()
    expect(useSessionStore.getState().currentAgentTaskId).toBeNull()
    expect(streamAgentEvents).not.toHaveBeenCalled()
  }, 10_000)

  it('常驻技术视图持续复核 Trace，失权后隐藏步骤和来源 ID', async () => {
    const denied = new BusinessError(20002, '授权已撤销', 'request-trace-revoked', {}, 403)
    vi.mocked(getAgentTask).mockResolvedValue(makeTask('completed'))
    vi.mocked(getAgentTaskTrace)
      .mockResolvedValueOnce(structuredClone(trace))
      .mockRejectedValue(denied)
    renderRoute(<TechViewPage />, `/tech-view?task_id=${taskId}`, '/tech-view')

    expect(await screen.findByText('medication_screening')).toBeVisible()
    await vi.waitFor(() => expect(screen.getByText('暂无访问权限')).toBeVisible(), { timeout: 5_500 })
    expect(screen.queryByText('medication_screening')).not.toBeInTheDocument()
    expect(screen.queryByText('00000000-0000-4000-8000-000000006101')).not.toBeInTheDocument()
    expect(useSessionStore.getState().currentAgentTaskId).toBeNull()
  }, 10_000)

  it('重新聚焦先隐藏旧结果，正常授权复核完成后恢复展示', async () => {
    let resolveRefetch: ((value: AgentTask) => void) | undefined
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('completed'))
      .mockImplementationOnce(() => new Promise((resolve) => { resolveRefetch = resolve }))
      .mockResolvedValue(makeTask('completed'))
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')
    expect(await screen.findByText(result.summary)).toBeVisible()

    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(screen.queryByText(result.summary)).not.toBeInTheDocument()
    expect(screen.getByText('页面已恢复，正在重新核验任务权限')).toBeVisible()
    await act(async () => {
      resolveRefetch!(makeTask('completed'))
      await Promise.resolve()
    })
    expect(await screen.findByText(result.summary)).toBeVisible()
  })

  it('复核网络失败隐藏旧结果，恢复后可重新加载', async () => {
    vi.mocked(getAgentTask)
      .mockResolvedValueOnce(makeTask('completed'))
      .mockRejectedValueOnce(new Error('synthetic offline'))
      .mockResolvedValue(makeTask('completed'))
    const user = userEvent.setup()
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')
    expect(await screen.findByText(result.summary)).toBeVisible()

    act(() => { window.dispatchEvent(new Event('focus')) })
    expect(await screen.findByText(/暂时无法确认任务权限，旧内容已隐藏/)).toBeVisible()
    expect(screen.queryByText(result.summary)).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: '重新加载' }))
    expect(await screen.findByText(result.summary)).toBeVisible()
  })
})

describe('D-06-04 任务级撤权锁与新任务重查', () => {
  const taskBId = '00000000-0000-4000-8000-000000006023'
  const denied = new BusinessError(20002, '任务 A 无权访问', 'request-task-a', {}, 403)
  const resultB = { ...result, summary: '有权任务 B 已完成' }
  const taskB = makeTask('completed', { task_id: taskBId, result: resultB })

  it('结果页 A→403→B→200，回到 A 仍保持拒绝', async () => {
    vi.mocked(getAgentTask).mockImplementation((id) =>
      id === taskBId ? Promise.resolve(taskB) : Promise.reject(denied),
    )
    const user = userEvent.setup()
    renderRoute(<AgentTaskPage />, `/agent/tasks/${taskId}`, '/agent/tasks/:task_id')
    expect(await screen.findByText('暂无访问权限')).toBeVisible()

    const lookup = screen.getByLabelText('使用任务 ID 重查')
    await user.clear(lookup)
    await user.type(lookup, taskBId)
    await user.click(screen.getByRole('button', { name: /查询原任务/ }))
    expect(await screen.findByText(resultB.summary)).toBeVisible()
    expect(vi.mocked(getAgentTask).mock.calls.some(([id]) => id === taskBId)).toBe(true)

    await user.clear(screen.getByLabelText('使用任务 ID 重查'))
    await user.type(screen.getByLabelText('使用任务 ID 重查'), taskId)
    await user.click(screen.getByRole('button', { name: /查询原任务/ }))
    expect(await screen.findByText('暂无访问权限')).toBeVisible()
    expect(screen.queryByText(resultB.summary)).not.toBeInTheDocument()
  })

  it('技术视图 A→403→B→200，只渲染 B 的 Trace', async () => {
    vi.mocked(getAgentTask).mockImplementation((id) =>
      id === taskBId ? Promise.resolve(taskB) : Promise.reject(denied),
    )
    vi.mocked(getAgentTaskTrace).mockImplementation((id) =>
      id === taskBId
        ? Promise.resolve({
            ...trace,
            task_id: taskBId,
            events: [{ ...trace.events[0]!, knowledge_ids: ['source-b-authorized'] }],
          })
        : Promise.reject(denied),
    )
    const user = userEvent.setup()
    renderRoute(<TechViewPage />, `/tech-view?task_id=${taskId}`, '/tech-view')
    expect(await screen.findByText('暂无访问权限')).toBeVisible()

    await user.clear(screen.getByLabelText('任务 ID'))
    await user.type(screen.getByLabelText('任务 ID'), taskBId)
    await user.click(screen.getByRole('button', { name: '加载 Trace' }))
    expect(await screen.findByText('source-b-authorized')).toBeVisible()
    expect(screen.getByText('medication_screening')).toBeVisible()

    await user.clear(screen.getByLabelText('任务 ID'))
    await user.type(screen.getByLabelText('任务 ID'), taskId)
    await user.click(screen.getByRole('button', { name: '加载 Trace' }))
    expect(await screen.findByText('暂无访问权限')).toBeVisible()
    expect(screen.queryByText('source-b-authorized')).not.toBeInTheDocument()
  })
})
