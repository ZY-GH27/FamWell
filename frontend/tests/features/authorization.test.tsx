import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntdApp } from 'antd'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createGrant,
  getMemberAccess,
  listGrants,
  listMembers,
  revokeGrant,
} from '../../src/api/family'
import { SharedAuthorizationPage } from '../../src/features/family/SharedAuthorizationPage'
import { useSessionStore } from '../../src/stores/session'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/family', () => ({
  listMembers: vi.fn(),
  listGrants: vi.fn(),
  getMemberAccess: vi.fn(),
  createGrant: vi.fn(),
  revokeGrant: vi.fn(),
}))

type Member = components['schemas']['Member']
type Grant = components['schemas']['Grant']

const members: Member[] = [
  {
    member_id: 'member-self',
    family_id: 'family-1',
    name: '张建国',
    family_role: '父亲',
    birth_date: null,
    history_labels: [],
    created_at: '2026-11-27T00:00:00Z',
    user_id: 'user-self',
    access_role: 'self',
    membership_status: 'active',
  },
  {
    member_id: 'member-caregiver',
    family_id: 'family-1',
    name: '张明',
    family_role: '儿子',
    birth_date: null,
    history_labels: [],
    created_at: '2026-11-27T00:00:00Z',
    user_id: 'user-caregiver',
    access_role: 'caregiver',
    membership_status: 'active',
  },
]

let grants: Grant[]

function renderPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <QueryClientProvider client={queryClient}>
      <AntdApp>
        <SharedAuthorizationPage />
      </AntdApp>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  grants = []
  useSessionStore.getState().clearSession()
  useSessionStore.getState().setTokens('synthetic-access', 'synthetic-refresh')
  useSessionStore.getState().setCurrentUser({
    user_id: 'user-self',
    username: 'synthetic-self',
    display_name: '张建国',
    roles: ['self'],
  })
  useSessionStore.getState().setCurrentFamily('family-1', '合成家庭')
  useSessionStore.getState().setCurrentMember('member-self', '张建国')
  vi.mocked(listMembers).mockResolvedValue({ items: members, page: 1, page_size: 100, total: 2 })
  vi.mocked(listGrants).mockImplementation(async () => ({
    items: grants,
    page: 1,
    page_size: 100,
    total: grants.length,
  }))
  vi.mocked(getMemberAccess).mockResolvedValue({
    member_id: 'member-self',
    profile: true,
    reports: 'active',
    medications: 'active',
    metrics: 'active',
    follow_ups: 'active',
    notifications: 'active',
  })
})

describe('共享授权配置与撤销', { timeout: 20_000 }, () => {
  it('按家庭成员配置报告与监测范围并展示授权明细', async () => {
    const user = userEvent.setup()
    vi.mocked(createGrant).mockImplementation(async (memberId, body) => {
      const grant: Grant = {
        grant_id: 'grant-created',
        member_id: memberId,
        grantee_user_id: body.grantee_user_id,
        scopes: body.scopes,
        expires_at: body.expires_at ?? null,
        created_at: '2026-11-27T01:00:00Z',
        revoked_at: null,
      }
      grants = [grant]
      return grant
    })
    renderPage()

    await user.click(await screen.findByRole('button', { name: /新增共享授权/ }))
    await user.click(screen.getByRole('checkbox', { name: '监测' }))
    await user.click(screen.getByRole('button', { name: '确认开放授权' }))

    await waitFor(() => {
      expect(createGrant).toHaveBeenCalledWith('member-self', {
        grantee_user_id: 'user-caregiver',
        scopes: ['reports', 'metrics'],
      })
    })
    expect(await screen.findByText('长期有效')).toBeVisible()
    expect(screen.getByText('当前已授权给')).toBeVisible()
    expect(screen.getByRole('button', { name: /撤销授权/ })).toBeVisible()
  })

  it('撤销前二次确认，确认后调用契约并更新为已撤销', async () => {
    const user = userEvent.setup()
    grants = [
      {
        grant_id: 'grant-existing',
        member_id: 'member-self',
        grantee_user_id: 'user-caregiver',
        scopes: ['reports', 'medications'],
        expires_at: null,
        created_at: '2026-11-27T00:00:00Z',
        revoked_at: null,
      },
    ]
    vi.mocked(revokeGrant).mockImplementation(async (_, { grant_id }) => {
      const revokedAt = '2026-11-27T02:00:00Z'
      grants = grants.map((grant) =>
        grant.grant_id === grant_id ? { ...grant, revoked_at: revokedAt } : grant,
      )
      return { grant_id: grant_id!, revoked_at: revokedAt }
    })
    renderPage()

    await user.click(await screen.findByRole('button', { name: /撤销授权/ }))
    expect(screen.getByRole('dialog', { name: '确认撤销共享授权？' })).toBeInTheDocument()
    expect(revokeGrant).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '确认撤销' }))

    await waitFor(() => {
      expect(revokeGrant).toHaveBeenCalledWith('member-self', { grant_id: 'grant-existing' })
    })
    expect(await screen.findByText('已撤销')).toBeVisible()
    expect(screen.queryByRole('button', { name: '撤销授权' })).not.toBeInTheDocument()
  })
})
