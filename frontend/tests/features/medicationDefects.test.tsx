import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AxiosError } from 'axios'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { BusinessError } from '../../src/api/client'
import {
  createMedication,
  listMedications,
  updateMedicationDraft,
  type Medication,
  type MedicationScreening,
} from '../../src/api/medication'
import { MedicationInstructionPage } from '../../src/features/medications/MedicationInstructionPage'
import { MedicationListPage } from '../../src/features/medications/MedicationListPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/medication', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/api/medication')>()
  return {
    ...actual,
    createMedication: vi.fn(),
    listMedications: vi.fn(),
    updateMedicationDraft: vi.fn(),
    explainMedicationScreening: vi.fn(),
  }
})

function fixtureData<T>(name: string): T {
  return (JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as { data: T }).data
}

const baseOrder = fixtureData<{ items: Medication[] }>('list_medications.json').items[0]!
const baseScreening = fixtureData<MedicationScreening>('screen_medication_order.json')

function heldConfirmedOrder(): Medication {
  return {
    ...baseOrder,
    order_id: '00000000-0000-4000-8000-00000000d402',
    family_id: 'family-1',
    member_id: 'member-self',
    order_status: 'confirmed',
    need_human_review: true,
    screening: {
      ...structuredClone(baseScreening),
      risk_level: 'urgent',
      blocked: true,
      need_human_review: true,
      items: [{
        type: 'allergy',
        level: 'blocked',
        message: '合成档案新增过敏命中，后续计划和提醒已暂挂。',
        need_human_review: true,
        evidence: {
          source_id: '2a3dd075-0e43-5c59-95a0-3dc5d9a91ab4',
          title: '合成过敏登记依据',
          section: 'Allergy',
          excerpt: '仅供缺陷回归的合成依据。',
          url: null,
        },
      }],
    },
  }
}

function emptyDraft(orderId: string): Medication {
  return {
    ...baseOrder,
    medication_id: orderId,
    order_id: orderId,
    family_id: 'family-1',
    member_id: 'member-self',
    name: '尚未选择药品',
    dosage: null,
    order_status: 'draft',
    need_human_review: false,
    created_at: new Date().toISOString(),
    drug_id: null,
    source: 'manual',
    doctor: null,
    issued_on: null,
    dose_value: null,
    unit: null,
    frequency: null,
    route: null,
    course_start: null,
    course_end: null,
    daily_times: null,
    special_populations: [],
    has_photo: false,
    screening: null,
  }
}

function page<T>(items: T[]) {
  return { items, page: 1, page_size: 100, total: items.length }
}

function timeoutError() {
  return new AxiosError('timeout of 30000ms exceeded', 'ECONNABORTED')
}

function mockPersistedCreateTimeout(...drafts: Medication[]) {
  vi.mocked(createMedication).mockImplementationOnce(async () => {
    const createdAt = new Date().toISOString()
    for (const draft of drafts) draft.created_at = createdAt
    throw timeoutError()
  })
}

function renderWithProviders(node: React.ReactNode, route?: string) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={route ? [route] : undefined}>{node}</MemoryRouter>
    </QueryClientProvider>,
  )
}

function renderInstruction(orderId?: string) {
  return renderWithProviders(
    <MedicationInstructionPage />,
    orderId ? `/medications/instructions?order_id=${orderId}` : '/medications/instructions',
  )
}

async function entryForm() {
  return screen.findByRole('region', { name: '药品与医嘱录入表单' })
}

function saveButton() {
  return screen.getByRole('button', { name: '仅保存草稿', exact: true })
}

// 完整 AntD 表单在 jsdom 中多轮渲染较慢；仅本专项使用独立预算，不改全局默认值。
function defectCase(name: string, run: () => Promise<void>) {
  it(name, run, 15_000)
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  vi.mocked(getMemberAccess).mockResolvedValue({
    member_id: 'member-self',
    profile: true,
    reports: 'active',
    medications: 'active',
    metrics: 'active',
    follow_ups: 'active',
    notifications: 'active',
  } satisfies components['schemas']['MemberAccess'])
  vi.mocked(listMedications).mockResolvedValue(page([]))
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
  useSessionStore.getState().setCurrentUser({
    user_id: 'synthetic-self',
    username: 'synthetic-self',
    display_name: '合成本人',
    roles: ['self'],
  })
  useSessionStore.getState().setCurrentFamily('family-1', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
})

describe('D-04-02 已确认医嘱新增风险后的暂挂状态', () => {
  defectCase('医嘱详情保持已确认，隐藏计划正常成功和草稿误导文案', async () => {
    const order = heldConfirmedOrder()
    vi.mocked(listMedications).mockResolvedValue(page([order]))
    renderInstruction(order.order_id)

    expect(await screen.findByText('医嘱保持已确认，后续计划与提醒已暂挂')).toBeVisible()
    expect(screen.getAllByText('后续计划与提醒已暂挂').length).toBeGreaterThan(0)
    expect(screen.getAllByText('请联系医生或药师确认后再使用').length).toBeGreaterThan(0)
    expect(screen.getByText(/历史打卡记录保留/)).toBeVisible()
    expect(screen.queryByText('既有医嘱确认完成')).not.toBeInTheDocument()
    expect(screen.queryByText(/安全初筛与计划均已由后端保存/)).not.toBeInTheDocument()
    expect(screen.queryByText(/该记录保留为草稿/)).not.toBeInTheDocument()
    expect(screen.queryByText('计划无法生成')).not.toBeInTheDocument()
  })

  defectCase('清单安全初筛抽屉与已确认暂挂状态一致', async () => {
    const user = userEvent.setup()
    const order = heldConfirmedOrder()
    vi.mocked(listMedications).mockResolvedValue(page([order]))
    renderWithProviders(<MedicationListPage />)

    await user.click(await screen.findByRole('button', { name: '查看安全初筛' }))
    const drawer = await screen.findByRole('dialog')
    expect(within(drawer).getByText('后续计划与提醒已暂挂')).toBeVisible()
    expect(within(drawer).getByText(/历史打卡记录保留/)).toBeVisible()
    expect(within(drawer).queryByText(/该记录保留为草稿/)).not.toBeInTheDocument()
    expect(within(drawer).queryByText('计划无法生成')).not.toBeInTheDocument()
  })
})

describe('D-04-03 新建草稿超时回查与防重', () => {
  defectCase('已落库但响应超时，第二次保存只回查并恢复同一草稿', async () => {
    const saved = emptyDraft('00000000-0000-4000-8000-00000000d431')
    mockPersistedCreateTimeout(saved)
    vi.mocked(listMedications).mockResolvedValueOnce(page([saved]))
    renderInstruction()
    await entryForm()

    fireEvent.click(saveButton())
    expect(await screen.findByText('保存结果尚未确认，请先回查')).toBeVisible()
    expect(createMedication).toHaveBeenCalledTimes(1)
    expect(listMedications).not.toHaveBeenCalled()

    fireEvent.click(saveButton())
    expect(await screen.findByRole('heading', { name: '继续编辑医嘱草稿' })).toBeVisible()
    expect(listMedications).toHaveBeenCalledTimes(1)
    expect(createMedication).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: /新建另一条/ })).toBeVisible()
  })

  defectCase('刷新并重新登录同一成员后，再次保存仍只回查原提交', async () => {
    const saved = { ...emptyDraft('00000000-0000-4000-8000-00000000d437'), doctor: '合成医生' }
    mockPersistedCreateTimeout(saved)
    vi.mocked(listMedications).mockResolvedValueOnce(page([saved]))
    const firstRender = renderInstruction()
    await entryForm()
    fireEvent.change(screen.getByLabelText('开具医生'), { target: { value: '合成医生' } })
    fireEvent.click(saveButton())
    await screen.findByText('保存结果尚未确认，请先回查')
    expect(createMedication).toHaveBeenCalledWith(expect.objectContaining({ doctor: '合成医生' }))

    // 模拟刷新清空内存会话，但同一标签页的未完成提交快照仍在。
    firstRender.unmount()
    useSessionStore.getState().clearSession()
    useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
    useSessionStore.getState().setCurrentUser({
      user_id: 'synthetic-self', username: 'synthetic-self', display_name: '合成本人', roles: ['self'],
    })
    useSessionStore.getState().setCurrentFamily('family-1', '合成家庭')
    useSessionStore.getState().setCurrentMember('member-self', '合成成员')
    renderInstruction()
    await entryForm()
    expect(await screen.findByText(/当前标签页上一次保存结果尚未确认/)).toBeVisible()
    fireEvent.change(screen.getByLabelText('开具医生'), { target: { value: '合成医生' } })
    fireEvent.click(saveButton())

    expect(await screen.findByRole('heading', { name: '继续编辑医嘱草稿' })).toBeVisible()
    expect(screen.getByLabelText('开具医生')).toHaveValue('合成医生')
    expect(createMedication).toHaveBeenCalledTimes(1)
    expect(listMedications).toHaveBeenCalledTimes(1)
    expect(window.sessionStorage.length).toBe(0)
  })

  defectCase('尚未落库超时，回查无匹配后仍需用户再次明确保存', async () => {
    const saved = emptyDraft('00000000-0000-4000-8000-00000000d432')
    vi.mocked(createMedication)
      .mockRejectedValueOnce(timeoutError())
      .mockResolvedValueOnce(saved)
    vi.mocked(listMedications).mockResolvedValueOnce(page([]))
    renderInstruction()
    await entryForm()

    fireEvent.click(saveButton())
    await screen.findByText('保存结果尚未确认，请先回查')
    fireEvent.click(saveButton())

    expect(await screen.findByText(/本次回查未发现已保存的相同草稿/)).toBeVisible()
    expect(createMedication).toHaveBeenCalledTimes(1)
    expect(listMedications).toHaveBeenCalledTimes(1)

    fireEvent.click(saveButton())
    expect(await screen.findByRole('heading', { name: '继续编辑医嘱草稿' })).toBeVisible()
    expect(createMedication).toHaveBeenCalledTimes(2)
    expect(listMedications).toHaveBeenCalledTimes(1)
  })

  it('回查本身失败时保留待恢复快照，重试回查仍不创建', async () => {
    const saved = emptyDraft('00000000-0000-4000-8000-00000000d433')
    mockPersistedCreateTimeout(saved)
    vi.mocked(listMedications)
      .mockRejectedValueOnce(new BusinessError(10001, '回查暂不可用', 'req-recovery', {}, 503))
      .mockResolvedValueOnce(page([saved]))
    renderInstruction()
    await entryForm()

    fireEvent.click(saveButton())
    fireEvent.click(await screen.findByRole('button', { name: '查询已保存草稿' }))
    expect(await screen.findByText(/回查失败：回查暂不可用/)).toBeVisible()
    expect(createMedication).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '查询已保存草稿' }))
    expect(await screen.findByRole('heading', { name: '继续编辑医嘱草稿' }, { timeout: 3_000 })).toBeVisible()
    expect(listMedications).toHaveBeenCalledTimes(2)
    expect(createMedication).toHaveBeenCalledTimes(1)
  }, 25_000)

  defectCase('多条相同记录时不猜测，也不再次创建', async () => {
    const first = emptyDraft('00000000-0000-4000-8000-00000000d434')
    const second = emptyDraft('00000000-0000-4000-8000-00000000d435')
    mockPersistedCreateTimeout(first, second)
    vi.mocked(listMedications).mockResolvedValueOnce(page([first, second]))
    renderInstruction()
    await entryForm()

    fireEvent.click(saveButton())
    await screen.findByText('保存结果尚未确认，请先回查')
    fireEvent.click(saveButton())

    expect(await screen.findByText(/查询到多条与本次提交相同的草稿/)).toBeVisible()
    expect(screen.getByText('保存结果尚未确认，请先回查')).toBeVisible()
    expect(screen.queryByRole('heading', { name: '继续编辑医嘱草稿' })).not.toBeInTheDocument()
    expect(createMedication).toHaveBeenCalledTimes(1)
  })

  defectCase('已有草稿仍使用原 order_id 修改，不进入新建恢复分支', async () => {
    const draft = emptyDraft('00000000-0000-4000-8000-00000000d436')
    vi.mocked(listMedications).mockResolvedValue(page([draft]))
    vi.mocked(updateMedicationDraft).mockResolvedValue(draft)
    renderInstruction(draft.order_id)
    await entryForm()

    fireEvent.click(saveButton())
    await waitFor(() => expect(updateMedicationDraft).toHaveBeenCalledTimes(1))
    expect(updateMedicationDraft).toHaveBeenCalledWith(
      draft.order_id,
      expect.objectContaining({ drug_id: null, source: 'manual' }),
    )
    expect(createMedication).not.toHaveBeenCalled()
  })
})
