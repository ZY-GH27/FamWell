import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentTask, getAgentPreferences } from '../../src/api/agent'
import { listMembers } from '../../src/api/family'
import { listMedications } from '../../src/api/medication'
import { listMetrics } from '../../src/api/metric'
import { getReport, listReports } from '../../src/api/report'
import { AgentPage } from '../../src/features/agent/AgentPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/agent', () => ({
  createAgentTask: vi.fn(),
  getAgentPreferences: vi.fn(),
  putAgentPreferences: vi.fn(),
}))
vi.mock('../../src/api/family', () => ({ listMembers: vi.fn() }))
vi.mock('../../src/api/medication', () => ({ listMedications: vi.fn() }))
vi.mock('../../src/api/metric', () => ({ listMetrics: vi.fn() }))
vi.mock('../../src/api/report', () => ({ listReports: vi.fn(), getReport: vi.fn() }))

const familyId = '00000000-0000-4000-8000-000000006001'
const memberId = '00000000-0000-4000-8000-000000006002'
const reportId = '00000000-0000-4000-8000-000000006004'
const orderId = '00000000-0000-4000-8000-000000006006'
const metricId = '00000000-0000-4000-8000-000000006009'
const taskId = '00000000-0000-4000-8000-000000006013'

const members: components['schemas']['MemberPage'] = {
  items: [
    {
      member_id: memberId, family_id: familyId, created_at: '2026-11-30T08:00:00+08:00',
      name: '张建国', family_role: '父亲', birth_date: null, history_labels: [], user_id: null,
      access_role: 'self', membership_status: 'active',
    },
    {
      member_id: '00000000-0000-4000-8000-000000006003', family_id: familyId,
      created_at: '2026-11-30T08:00:00+08:00', name: '张建国母亲', family_role: '母亲',
      birth_date: null, history_labels: [], user_id: null, access_role: 'caregiver', membership_status: 'active',
    },
  ], page: 1, page_size: 100, total: 2,
}

function renderComposer() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/agent']}>
        <Routes>
          <Route path="/agent" element={<AgentPage />} />
          <Route path="/agent/tasks/:task_id" element={<div>任务详情已打开</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function choose(label: string, option: string | RegExp) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('combobox', { name: label }))
  await user.click(await screen.findByText(option))
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-synthetic', username: 'synthetic', display_name: '合成用户', roles: ['caregiver'],
  })
  useSessionStore.getState().setCurrentFamily(familyId, '合成家庭')
  useSessionStore.getState().setCurrentMember(memberId, '张建国')
  vi.mocked(listMembers).mockResolvedValue(structuredClone(members))
  vi.mocked(getAgentPreferences).mockResolvedValue({ reminder_time: null, address_style: null })
  vi.mocked(listReports).mockResolvedValue({
    items: [{
      report_id: reportId, member_id: memberId, title: '合成体检报告', status: 'completed',
      report_date: '2026-11-20', created_at: '2026-11-30T08:00:00+08:00',
    }], page: 1, page_size: 100, total: 1,
  })
  vi.mocked(getReport).mockResolvedValue({
    report_id: reportId, member_id: memberId, title: '合成体检报告', status: 'completed',
    report_date: '2026-11-20', created_at: '2026-11-30T08:00:00+08:00', fields: [], failure: null,
    task_id: taskId, page_count: 1, confirmed: true, progress: 100,
  })
  vi.mocked(listMedications).mockResolvedValue({
    items: [{
      family_id: familyId, member_id: memberId, drug_id: null, source: 'manual', medication_id: orderId,
      order_id: orderId, name: '合成医嘱', dosage: '2.5 mg', order_status: 'confirmed',
      need_human_review: false, created_at: '2026-11-30T08:00:00+08:00', has_photo: false, screening: null,
    }], page: 1, page_size: 100, total: 1,
  })
  vi.mocked(listMetrics).mockResolvedValue({
    items: [{
      metric_id: metricId, family_id: familyId, member_id: memberId, metric_name: '静息心率',
      type: 'heart_rate', value: 72, unit: '次/分钟', measured_at: '2026-11-30T08:00:00+08:00',
      source: 'manual', risk_level: 'info', need_human_review: false,
    }], page: 1, page_size: 100, total: 1,
  })
  vi.mocked(createAgentTask).mockImplementation(async (body) => ({
    task_id: taskId, member_id: body.member_id, session_id: '00000000-0000-4000-8000-000000006018',
    workflow: body.workflow, status: 'processing', trace_id: '00000000-0000-4000-8000-000000006014',
    result: null, failure: null, created_at: '2026-11-30T08:00:00+08:00', progress: 0,
  }))
})

describe('FE-06 统一 Agent 任务入口', { timeout: 20_000 }, () => {
  it('报告流程只选择已确认报告，成员固定在输入上方并提交契约字段', async () => {
    const user = userEvent.setup()
    renderComposer()
    await choose('选择已确认报告', /合成体检报告/)
    expect(screen.getByTestId('agent-current-member')).toHaveTextContent('张建国')
    expect(screen.getByText(/不支持自由问题字段/)).toBeVisible()
    await user.type(screen.getByRole('textbox', { name: '当前症状' }), '头晕')
    await user.click(screen.getByRole('button', { name: /启动智能分析/ }))

    expect(await screen.findByText('任务详情已打开')).toBeVisible()
    expect(createAgentTask).toHaveBeenCalledWith({
      family_id: familyId, member_id: memberId, workflow: 'report_to_followup',
      input: { report_id: reportId }, symptom_text: '头晕',
    })
    expect(getReport).toHaveBeenCalledWith(reportId)
  })

  it('用药流程提交 order_id，不提供调整剂量入口', async () => {
    const user = userEvent.setup()
    renderComposer()
    await user.click(screen.getByRole('radio', { name: /用药安全说明/ }))
    await choose('选择已有医嘱', /合成医嘱/)
    await user.click(screen.getByRole('button', { name: /启动智能分析/ }))

    expect(await screen.findByText('任务详情已打开')).toBeVisible()
    expect(createAgentTask).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'instruction_to_medication', input: { order_id: orderId },
    }))
    expect(screen.queryByText(/调整剂量/)).not.toBeInTheDocument()
  })

  it('监测流程提交 metric_id', async () => {
    const user = userEvent.setup()
    renderComposer()
    await user.click(screen.getByRole('radio', { name: /监测分析与就诊准备/ }))
    await choose('选择监测记录', /静息心率/)
    await user.click(screen.getByRole('button', { name: /启动智能分析/ }))

    expect(await screen.findByText('任务详情已打开')).toBeVisible()
    expect(createAgentTask).toHaveBeenCalledWith(expect.objectContaining({
      workflow: 'metric_to_visit_prep', input: { metric_id: metricId },
    }))
  })

  it('未确认报告不会成为可提交引用', async () => {
    vi.mocked(getReport).mockResolvedValue({ ...await getReport(reportId), confirmed: false })
    renderComposer()
    expect((await screen.findAllByText('当前成员暂无已确认报告，请先完成 OCR 核对。')).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /启动智能分析/ })).toBeDisabled()
  })

  it('切换成员清空引用、症状与任务缓存上下文', async () => {
    const user = userEvent.setup()
    renderComposer()
    await choose('选择已确认报告', /合成体检报告/)
    await user.type(screen.getByRole('textbox', { name: '当前症状' }), '头晕')
    await choose('Agent 任务成员', /张建国母亲/)

    expect(screen.getByRole('textbox', { name: '当前症状' })).toHaveValue('')
    expect(screen.getByTestId('agent-current-member')).toHaveTextContent('张建国母亲')
    expect(useSessionStore.getState().currentAgentTaskId).toBeNull()
    expect(useSessionStore.getState().currentReportId).toBeNull()
    expect(createAgentTask).not.toHaveBeenCalled()
  })
})
