import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getMemberAccess } from '../../src/api/family'
import { createVisitPackage, downloadVisitPackage } from '../../src/api/followup'
import { VisitPackagePage } from '../../src/features/monitoring/VisitPackagePage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({ getMemberAccess: vi.fn() }))
vi.mock('../../src/api/followup', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/followup')>()),
  createVisitPackage: vi.fn(),
  downloadVisitPackage: vi.fn(),
}))

const visitPackage = (JSON.parse(
  readFileSync(resolve(process.cwd(), '../docs/api/mock/create_visit_package.json'), 'utf8'),
) as { data: components['schemas']['VisitPackage'] }).data

function deferred<T>() {
  let resolvePromise!: (value: T) => void
  const promise = new Promise<T>((resolvePromiseValue) => {
    resolvePromise = resolvePromiseValue
  })
  return { promise, resolve: resolvePromise }
}

async function switchToOtherFamily() {
  await act(async () => {
    useSessionStore.getState().setCurrentFamily('family-other', '另一合成家庭')
    useSessionStore.getState().setCurrentMember('member-other', '另一合成成员')
  })
  return screen.findByRole('button', { name: '生成就诊资料包' })
}

beforeEach(() => {
  vi.clearAllMocks()
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setCurrentFamily('family-self', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '合成成员')
  vi.mocked(getMemberAccess).mockImplementation(async (memberId) => ({
    member_id: memberId,
    profile: true,
    reports: 'active',
    medications: 'active',
    metrics: 'active',
    follow_ups: 'active',
    notifications: 'active',
  }))
  vi.mocked(createVisitPackage).mockResolvedValue(structuredClone(visitPackage))
  vi.mocked(downloadVisitPackage).mockResolvedValue(new Blob(['%PDF-synthetic'], { type: 'application/pdf' }))
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:synthetic-visit-package') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
})

describe('FE-05 就诊资料包 PDF', () => {
  it('同步生成后以 Blob 预览和下载，离页撤销预览 URL', async () => {
    const user = userEvent.setup()
    const view = render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
        <MemoryRouter><VisitPackagePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('button', { name: '生成就诊资料包' }))
    expect(await screen.findByText('资料包已生成')).toBeInTheDocument()
    expect(createVisitPackage).toHaveBeenCalledTimes(1)
    const { from, to } = vi.mocked(createVisitPackage).mock.calls[0]![0]
    expect(Date.parse(to) - Date.parse(from)).toBe(30 * 24 * 60 * 60 * 1000)

    await user.click(screen.getByRole('button', { name: /预览 PDF/ }))
    expect(await screen.findByTitle('就诊资料包 PDF 预览')).toHaveAttribute('src', 'blob:synthetic-visit-package')
    expect(downloadVisitPackage).toHaveBeenLastCalledWith(visitPackage.id, false)
    expect(URL.createObjectURL).toHaveBeenCalledWith(expect.any(Blob))

    await user.click(screen.getByRole('button', { name: /下载 PDF/ }))
    await waitFor(() => expect(downloadVisitPackage).toHaveBeenLastCalledWith(visitPackage.id, true))
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalled()
    expect(screen.queryByText(/Bearer/i)).not.toBeInTheDocument()

    view.unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:synthetic-visit-package')
  })

  it('非本人授权时不创建或下载资料包', async () => {
    vi.mocked(getMemberAccess).mockResolvedValue({
      member_id: 'member-self',
      profile: false,
      reports: 'active',
      medications: 'active',
      metrics: 'active',
      follow_ups: 'active',
      notifications: 'active',
    })
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><VisitPackagePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(await screen.findByText(/就诊资料包仅成员本人可创建/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: '生成就诊资料包' })).not.toBeInTheDocument()
    expect(createVisitPackage).not.toHaveBeenCalled()
    expect(downloadVisitPackage).not.toHaveBeenCalled()
  })

  it('生成在途时切换家庭，放行旧响应后不展示原成员资料', async () => {
    const pending = deferred<components['schemas']['VisitPackage']>()
    vi.mocked(createVisitPackage).mockReturnValue(pending.promise)
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><VisitPackagePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('button', { name: '生成就诊资料包' }))
    expect(createVisitPackage).toHaveBeenCalledWith(expect.objectContaining({ family_id: 'family-self', member_id: 'member-self' }))

    const generate = await switchToOtherFamily()
    expect(screen.queryByText('资料包已生成')).not.toBeInTheDocument()
    await act(async () => {
      pending.resolve(structuredClone(visitPackage))
      await pending.promise
    })

    expect(screen.queryByText('资料包已生成')).not.toBeInTheDocument()
    expect(document.querySelector('.package-preview')).not.toBeInTheDocument()
    for (const allergy of visitPackage.payload.allergies) {
      expect(screen.queryByText(allergy)).not.toBeInTheDocument()
    }
    expect(screen.queryByRole('button', { name: /预览 PDF/ })).not.toBeInTheDocument()
    expect(generate).toBeEnabled()
    expect(generate).not.toHaveClass(/ant-btn-loading/)
  })

  it('预览在途时切换家庭，旧 Blob 不创建 URL 也不显示 iframe', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><VisitPackagePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('button', { name: '生成就诊资料包' }))
    await screen.findByText('资料包已生成')
    const pending = deferred<Blob>()
    vi.mocked(downloadVisitPackage).mockReturnValue(pending.promise)
    await user.click(screen.getByRole('button', { name: /预览 PDF/ }))
    expect(downloadVisitPackage).toHaveBeenCalledWith(visitPackage.id, false)

    await switchToOtherFamily()
    await act(async () => {
      pending.resolve(new Blob(['%PDF-old-member'], { type: 'application/pdf' }))
      await pending.promise
    })

    expect(screen.queryByTitle('就诊资料包 PDF 预览')).not.toBeInTheDocument()
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it('下载在途时切换家庭，旧 Blob 不创建 URL 也不触发下载', async () => {
    const user = userEvent.setup()
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter><VisitPackagePage /></MemoryRouter>
      </QueryClientProvider>,
    )
    await user.click(await screen.findByRole('button', { name: '生成就诊资料包' }))
    await screen.findByText('资料包已生成')
    const pending = deferred<Blob>()
    vi.mocked(downloadVisitPackage).mockReturnValue(pending.promise)
    await user.click(screen.getByRole('button', { name: /下载 PDF/ }))
    expect(downloadVisitPackage).toHaveBeenCalledWith(visitPackage.id, true)

    await switchToOtherFamily()
    await act(async () => {
      pending.resolve(new Blob(['%PDF-old-member'], { type: 'application/pdf' }))
      await pending.promise
    })

    expect(URL.createObjectURL).not.toHaveBeenCalled()
    expect(HTMLAnchorElement.prototype.click).not.toHaveBeenCalled()
  })
})
