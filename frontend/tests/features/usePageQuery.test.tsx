import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderHook, waitFor } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { ReactNode } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { BusinessError } from '../../src/api/client'
import { listReports } from '../../src/api/report'
import { usePageQuery } from '../../src/features/shared/usePageQuery'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/report', () => ({ listReports: vi.fn(), getReport: vi.fn() }))

function reportsFixture() {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock/list_reports.json'), 'utf8'),
  ) as components['schemas']['ReportSummaryPageResponse']
}

afterEach(() => {
  useSessionStore.getState().clearSession()
})

describe('共享资源查询安全策略', () => {
  it('立即重进仍复核权限，403 清理非活动缓存并在离开后清除当前旧数据', async () => {
    const reports = reportsFixture().data
    let rejectSecond: ((error: BusinessError) => void) | undefined
    vi.mocked(listReports)
      .mockResolvedValueOnce(reports)
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectSecond = reject
          }),
      )
    useSessionStore.getState().setCurrentFamily('family-synthetic', '合成家庭')
    useSessionStore.getState().setCurrentMember('member-synthetic', '合成成员')
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    })
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>{children}</MemoryRouter>
      </QueryClientProvider>
    )

    const first = renderHook(() => usePageQuery('reports'), { wrapper })
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true))
    expect(first.result.current.data).toEqual(reports)
    first.unmount()

    queryClient.setQueryData(
      ['contract-page', 'report', 'family-synthetic', 'member-synthetic', 'report-old'],
      { title: '撤销前的合成报告详情' },
    )
    queryClient.setQueryData(['health', 'member', 'member-synthetic', 'reports'], reports)

    const second = renderHook(() => usePageQuery('reports'), { wrapper })
    await waitFor(() => expect(listReports).toHaveBeenCalledTimes(2))
    expect(second.result.current.isFetching).toBe(true)
    rejectSecond!(new BusinessError(20002, '没有操作权限', 'req-cache-denied', {}, 403))
    await waitFor(() => expect(second.result.current.isError).toBe(true))

    expect(
      queryClient.getQueryData(['health', 'member', 'member-synthetic', 'reports']),
    ).toBeUndefined()
    expect(
      queryClient.getQueryData([
        'contract-page',
        'report',
        'family-synthetic',
        'member-synthetic',
        'report-old',
      ]),
    ).toBeUndefined()

    second.unmount()
    await waitFor(() => {
      expect(
        queryClient.getQueryCache().find({ queryKey: ['contract-page', 'reports'] }),
      ).toBeUndefined()
    })
    queryClient.clear()
  })
})
