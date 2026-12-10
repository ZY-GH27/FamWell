import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { BusinessError } from '../../src/api/client'
import {
  explainMedicationScreening,
  listMedications,
  type DrugCandidate,
  type Medication,
  type MedicationAdherence,
  type MedicationPlan,
  type MedicationScreening,
} from '../../src/api/medication'
import { CheckinPlanCard } from '../../src/features/medications/CheckinPlanCard'
import { DrugCandidatePicker } from '../../src/features/medications/DrugCandidatePicker'
import { MedicationListPage } from '../../src/features/medications/MedicationListPage'
import { SafetyScreeningCard } from '../../src/features/medications/SafetyScreeningCard'
import {
  buildAdherenceSummary,
  calendarDays,
  formatMissingFields,
  formatRatio,
  getBlockedScreening,
  getMissingFields,
  planBelongsToShanghaiDay,
  startOfShanghaiDay,
  toHalfOpenIsoRange,
} from '../../src/features/medications/medicationUtils'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/medication', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/api/medication')>()
  return {
    ...actual,
    explainMedicationScreening: vi.fn(),
    listMedications: vi.fn(),
  }
})

function fixtureData<T>(name: string): T {
  return (JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as { data: T }).data
}

const candidateItems = fixtureData<{ items: DrugCandidate[] }>('normalize_medication_drug.json').items
const baseScreening = fixtureData<MedicationScreening>('screen_medication_order.json')
const baseOrder = fixtureData<{ items: Medication[] }>('list_medications.json').items[0]!
const agentFixture = fixtureData<components['schemas']['AgentResult']>('explain_medication_screening.json')

function makeScreening(level: 'notice' | 'consult' | 'blocked'): MedicationScreening {
  if (level === 'notice') return structuredClone(baseScreening)
  const blocked = level === 'blocked'
  return {
    ...structuredClone(baseScreening),
    risk_level: blocked ? 'urgent' : 'attention',
    blocked,
    need_human_review: true,
    items: [{
      type: blocked ? 'interaction' : 'special_population',
      level,
      message: blocked ? '合成严重相互作用，阻断后续计划。' : '合成特殊人群事项，需人工复核。',
      need_human_review: true,
      evidence: {
        source_id: '2a3dd075-0e43-5c59-95a0-3dc5d9a91ab4',
        title: '合成药品说明书依据',
        section: 'Interactions',
        excerpt: '仅供前端合成测试的依据摘录。',
        url: null,
      },
    }],
  }
}

function makePlan(overrides: Partial<MedicationPlan> = {}): MedicationPlan {
  return {
    plan_id: '00000000-0000-4000-8000-000000002201',
    member_id: '00000000-0000-4000-8000-000000000002',
    order_id: '00000000-0000-4000-8000-000000000006',
    medication_name: '氨氯地平 2.5 mg',
    dosage: '2.5 mg',
    scheduled_at: '2026-11-27T08:00:00+08:00',
    actual_at: null,
    status: 'missed',
    order_status: 'confirmed',
    can_checkin: true,
    checkin_deadline: '2026-11-28T08:00:00+08:00',
    ...overrides,
  }
}

function activeAccess(medications: components['schemas']['MemberAccess']['medications'] = 'active') {
  return {
    member_id: 'member-self',
    profile: false,
    reports: 'active',
    medications,
    metrics: 'active',
    follow_ups: 'active',
    notifications: 'active',
  } satisfies components['schemas']['MemberAccess']
}

function renderList(queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MedicationListPage />
        </MemoryRouter>
      </QueryClientProvider>,
    ),
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(explainMedicationScreening).mockResolvedValue(structuredClone(agentFixture))
  vi.mocked(listMedications).mockResolvedValue({ items: [], page: 1, page_size: 100, total: 0 })
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-caregiver',
    username: 'synthetic-caregiver',
    display_name: '合成照护者',
    roles: ['caregiver'],
  })
  useSessionStore.getState().setCurrentFamily('family-1', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
})

describe('FE-04 药品候选与缺失字段', () => {
  it('同名不同规格均不自动选定，点击后只回传所选 drug_id', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    const { rerender } = render(
      <DrugCandidatePicker
        query="氨氯地平"
        onQueryChange={vi.fn()}
        onSearch={vi.fn()}
        candidates={candidateItems}
        selectedDrugId={null}
        onSelect={onSelect}
        searched
      />,
    )
    const options = screen.getAllByRole('button', { name: /^选择 氨氯地平/ })
    expect(options).toHaveLength(2)
    expect(options.every((option) => option.getAttribute('aria-pressed') === 'false')).toBe(true)
    expect(onSelect).not.toHaveBeenCalled()
    expect(screen.getAllByText(/NORVASC US prescribing information/).length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: '选择 氨氯地平 5 mg，商品名 NORVASC' }))
    expect(onSelect).toHaveBeenCalledWith(candidateItems[1])
    expect(onSelect.mock.calls[0]![0].drug_id).toBe('00000000-0000-4000-8000-000000002102')

    rerender(
      <DrugCandidatePicker
        query="氨氯地平"
        onQueryChange={vi.fn()}
        onSearch={vi.fn()}
        candidates={candidateItems}
        selectedDrugId={candidateItems[1]!.drug_id}
        onSelect={onSelect}
        searched
      />,
    )
    expect(screen.getByRole('button', { name: '选择 氨氯地平 5 mg，商品名 NORVASC' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: '选择 氨氯地平 2.5 mg，商品名 NORVASC' })).toHaveAttribute('aria-pressed', 'false')
  })

  it('只有一个候选时仍必须手动点击选择', async () => {
    const user = userEvent.setup()
    const onSelect = vi.fn()
    render(
      <DrugCandidatePicker
        query="氨氯地平"
        onQueryChange={vi.fn()}
        onSearch={vi.fn()}
        candidates={[candidateItems[0]!]}
        selectedDrugId={null}
        onSelect={onSelect}
        searched
      />,
    )
    const option = screen.getByRole('button', { name: '选择 氨氯地平 2.5 mg，商品名 NORVASC' })
    expect(option).toHaveAttribute('aria-pressed', 'false')
    expect(onSelect).not.toHaveBeenCalled()
    await user.click(option)
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it('只采用 40001 details.missing_fields，并保留未知字段供后端核对', () => {
    const error = new BusinessError(40001, '医嘱字段尚未完整', 'req-missing', {
      missing_fields: ['dose_value', 'unit', 'course_start', 'backend_new_field'],
    }, 409)
    const fields = getMissingFields(error)
    expect(fields).toEqual(['dose_value', 'unit', 'course_start', 'backend_new_field'])
    expect(formatMissingFields(fields)).toBe('剂量数值、剂量原单位、疗程开始日期、backend_new_field')
    expect(getMissingFields(new BusinessError(40003, '阻断'))).toEqual([])
  })
})

describe('FE-04 安全初筛与固定回复', () => {
  it('普通注意、需咨询、高风险阻断三档展示类型和依据', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<SafetyScreeningCard screening={makeScreening('notice')} orderId="order-1" orderStatus="draft" />)
    expect(screen.getByRole('heading', { name: '普通注意' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /继续确认|绕过/ })).not.toBeInTheDocument()

    rerender(<SafetyScreeningCard screening={makeScreening('consult')} orderId="order-1" orderStatus="draft" />)
    expect(screen.getByRole('heading', { name: '需咨询' })).toBeVisible()
    expect(screen.getByText('特殊人群')).toBeVisible()
    expect(screen.getByText('需要人工复核')).toBeVisible()

    rerender(<SafetyScreeningCard screening={makeScreening('blocked')} orderId="order-1" orderStatus="draft" />)
    expect(screen.getByRole('heading', { name: '高风险阻断' })).toBeVisible()
    expect(screen.getAllByText('请联系医生或药师确认后再使用').length).toBeGreaterThan(0)
    expect(screen.getByText('计划无法生成')).toBeVisible()
    expect(screen.getByText('相互作用')).toBeVisible()
    await user.click(screen.getByText('合成药品说明书依据'))
    expect(screen.getByText('仅供前端合成测试的依据摘录。')).toBeVisible()
    expect(screen.queryByRole('button', { name: /继续确认|绕过|调整剂量|停药|换药|加量|续方/ })).not.toBeInTheDocument()
  })

  it('40003 中 urgent 只解析为安全阻断，不映射为急症', () => {
    const blocked = makeScreening('blocked')
    const error = new BusinessError(40003, '请联系医生或药师确认后再使用', 'req-blocked', { screening: blocked }, 409)
    expect(getBlockedScreening(error)).toEqual(blocked)
    expect(getBlockedScreening(error)?.risk_level).toBe('urgent')
    expect(getBlockedScreening(new BusinessError(40001, '缺字段'))).toBeNull()
  })

  it('Agent 对医学决策问题返回的固定文案原样展示', async () => {
    const user = userEvent.setup()
    const fixedReply = '涉及加量、停药、换药或其他用药决定，请联系医生或药师确认后再使用。'
    vi.mocked(explainMedicationScreening).mockResolvedValue({
      ...structuredClone(agentFixture),
      summary: fixedReply,
      risk_level: 'urgent',
      need_human_review: true,
    })
    render(<SafetyScreeningCard screening={makeScreening('consult')} orderId="order-1" orderStatus="draft" />)
    await user.type(screen.getByLabelText('用药咨询问题'), '这个既有医嘱问题如何处理？')
    await user.click(screen.getByRole('button', { name: '提交咨询问题' }))

    expect(await screen.findByText(fixedReply)).toBeVisible()
    expect(explainMedicationScreening).toHaveBeenCalledWith('order-1', '这个既有医嘱问题如何处理？')
    expect(screen.getByText('Agent 回复（原样展示）')).toBeVisible()
  })

  it('70001 显示 Agent 服务不可用并保留原初筛', async () => {
    const user = userEvent.setup()
    vi.mocked(explainMedicationScreening).mockRejectedValue(
      new BusinessError(70001, 'Agent 服务不可用', 'req-agent-down', {}, 503),
    )
    render(<SafetyScreeningCard screening={makeScreening('blocked')} orderId="order-1" orderStatus="draft" />)
    await user.click(screen.getByRole('button', { name: '解释初筛结果与依据' }))

    expect(await screen.findByText('Agent 服务不可用')).toBeVisible()
    expect(screen.getByTestId('medication-screening')).toBeVisible()
    expect(screen.getByRole('heading', { name: '高风险阻断' })).toBeVisible()
    expect(screen.getByText('合成严重相互作用，阻断后续计划。')).toBeVisible()
  })
})

describe('FE-04 打卡状态与上海时区', () => {
  it('漏服补记必须填写实际时间，成功后按上海时区提交并更新为已服', async () => {
    const user = userEvent.setup()
    const onCheckin = vi.fn().mockResolvedValue(undefined)
    const plan = makePlan()
    const { rerender } = render(
      <CheckinPlanCard plan={plan} canWrite onCheckin={onCheckin} onRefresh={vi.fn()} />,
    )
    expect(screen.getByText('漏服')).toBeVisible()
    await user.click(screen.getByRole('button', { name: /补记已服/ }))
    await user.click(screen.getByRole('button', { name: '确认已服' }))
    expect(await screen.findByText('补记或打卡已服时，必须填写实际服药时间。')).toBeVisible()
    expect(onCheckin).not.toHaveBeenCalled()

    const actualInput = screen.getByLabelText('实际服药时间', { exact: true })
    await user.click(actualInput)
    await user.type(actualInput, '2026-11-27 08:05')
    await user.keyboard('{Enter}')
    await user.click(screen.getByRole('button', { name: '确认已服' }))
    await waitFor(() => expect(onCheckin).toHaveBeenCalledOnce())
    expect(onCheckin).toHaveBeenCalledWith(plan, 'taken', '2026-11-27T00:05:00.000Z')

    rerender(
      <CheckinPlanCard
        plan={{ ...plan, status: 'taken', actual_at: '2026-11-27T00:05:00.000Z', can_checkin: false }}
        canWrite
        onCheckin={onCheckin}
        onRefresh={vi.fn()}
      />,
    )
    expect(screen.getByText('已服')).toBeVisible()
    expect(screen.queryByRole('button', { name: /补记已服/ })).not.toBeInTheDocument()
  }, 15_000)

  it('跳过只提交 skipped，不携带实际服药时间', async () => {
    const user = userEvent.setup()
    const onCheckin = vi.fn().mockResolvedValue(undefined)
    const plan = makePlan({ status: 'pending' })
    render(<CheckinPlanCard plan={plan} canWrite onCheckin={onCheckin} onRefresh={vi.fn()} />)
    await user.click(screen.getByRole('button', { name: /记录本次跳过/ }))
    await user.click(screen.getByRole('button', { name: '确认跳过' }))
    await waitFor(() => expect(onCheckin).toHaveBeenCalledWith(plan, 'skipped', undefined))
  })

  it('照护者和后端 can_checkin=false 均不出现打卡写按钮', () => {
    const { rerender } = render(
      <CheckinPlanCard plan={makePlan()} canWrite={false} onCheckin={vi.fn()} onRefresh={vi.fn()} />,
    )
    expect(screen.getByText('照护者只读，仅成员本人可打卡')).toBeVisible()
    expect(screen.queryByRole('button', { name: /补记已服/ })).not.toBeInTheDocument()
    rerender(
      <CheckinPlanCard plan={makePlan({ can_checkin: false })} canWrite onCheckin={vi.fn()} onRefresh={vi.fn()} />,
    )
    expect(screen.getByText(/当前不可打卡/)).toBeVisible()
    expect(screen.queryByRole('button', { name: /补记已服/ })).not.toBeInTheDocument()
  })
})

describe('FE-04 日历与依从性计算边界', () => {
  it('周日历从周一开始，查询范围为上海时区半开区间', () => {
    const days = calendarDays(startOfShanghaiDay('2026-11-29'), 'week')
    expect(days).toHaveLength(7)
    expect(days[0]!.format('YYYY-MM-DD')).toBe('2026-11-23')
    expect(days[0]!.day()).toBe(1)
    const range = toHalfOpenIsoRange(days[0]!, days.at(-1)!.add(1, 'day'))
    expect(range).toEqual({ from: '2026-11-22T16:00:00.000Z', to: '2026-11-29T16:00:00.000Z' })
    expect(planBelongsToShanghaiDay(makePlan({ scheduled_at: '2026-11-26T16:30:00Z' }), startOfShanghaiDay('2026-11-27'))).toBe(true)
  })

  it('ratio=null 显示未知而不是 0%，文字摘要可复算真实次数', () => {
    const empty: MedicationAdherence = {
      member_id: 'member-self',
      from: '2026-11-23T00:00:00+08:00',
      to: '2026-11-30T00:00:00+08:00',
      group_by: 'day',
      planned: 0,
      taken: 0,
      ratio: null,
      items: [],
    }
    expect(formatRatio(null)).toBe('—')
    expect(buildAdherenceSummary(empty)).toContain('依从性比例保持为空')
    expect(buildAdherenceSummary(empty)).not.toContain('0%')
    const actual = fixtureData<MedicationAdherence>('get_medication_adherence.json')
    expect(buildAdherenceSummary(actual)).toContain('应服 1 次，已服 1 次，依从性为 100%')
  })
})

describe('FE-04 照护者授权', () => {
  it('未授权时显示 NoPermission，不请求或展示旧用药记录', async () => {
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('unshared'))
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    queryClient.setQueryData(['medications', 'list', 'member-self'], {
      items: [{ ...baseOrder, name: '不应展示的旧药品' }],
      page: 1,
      page_size: 100,
      total: 1,
    })
    renderList(queryClient)

    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(screen.getByText('该成员未向你开放用药数据，可联系成员本人调整共享范围。')).toBeVisible()
    expect(screen.queryByText('不应展示的旧药品')).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /录入既有医嘱/ })).not.toBeInTheDocument()
    expect(listMedications).not.toHaveBeenCalled()
  })

  it('已授权照护者只读，可查看记录但没有草稿修改和新建入口', async () => {
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('active'))
    vi.mocked(listMedications).mockResolvedValue({ items: [baseOrder], page: 1, page_size: 100, total: 1 })
    renderList()

    expect(await screen.findByText(baseOrder.name)).toBeVisible()
    expect(screen.getAllByText(/照护者只读/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('link', { name: /录入既有医嘱/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: '继续核对草稿' })).not.toBeInTheDocument()
  })

  it('清单请求返回 403 后保持无权限页，不反复请求或展示旧记录', async () => {
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('active'))
    vi.mocked(listMedications).mockRejectedValue(
      new BusinessError(20002, '没有访问该成员用药的权限', 'req-medication-denied', {}, 403),
    )
    const { queryClient } = renderList()

    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(screen.getByText('授权已变化，药品清单和选中记录已清理。')).toBeVisible()
    await waitFor(() => expect(listMedications).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(listMedications).toHaveBeenCalledTimes(1)
    expect(queryClient.getQueryData(['medications', 'list', 'member-self'])).toBeUndefined()
  })

  it('刷新返回 403 时关闭已打开的旧初筛详情', async () => {
    const user = userEvent.setup()
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('active'))
    vi.mocked(listMedications).mockResolvedValueOnce({
      items: [{ ...baseOrder, screening: baseScreening }],
      page: 1,
      page_size: 100,
      total: 1,
    })
    renderList()
    await user.click(await screen.findByRole('button', { name: '查看安全初筛' }))
    expect(await screen.findByRole('dialog')).toBeVisible()
    expect(screen.getByRole('dialog')).toHaveTextContent(baseOrder.name)

    vi.mocked(listMedications).mockRejectedValue(
      new BusinessError(20002, '授权已撤销', 'req-detail-denied', {}, 403),
    )
    await user.click(screen.getByRole('button', { name: /刷新/ }))

    expect(await screen.findByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.queryByText(baseOrder.name)).not.toBeInTheDocument()
  })

  it('授权撤销或过期给出明确原因', async () => {
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('revoked'))
    const { unmount } = renderList()
    expect(await screen.findByText(/共享已被撤销/)).toBeVisible()
    unmount()
    vi.mocked(getMemberAccess).mockResolvedValue(activeAccess('expired'))
    renderList()
    expect(await screen.findByText(/共享授权已过期/)).toBeVisible()
  })
})
