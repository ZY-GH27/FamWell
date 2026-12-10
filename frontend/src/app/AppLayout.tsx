import {
  HeartFilled,
  InfoCircleOutlined,
  MenuOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button, Drawer, Dropdown, Modal, Select, Switch } from 'antd'
import { Suspense, useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { listFamilies, listMembers } from '@/api/family'
import { Disclaimer } from '@/components/Disclaimer'
import { PageLoading } from '@/components/PageLoading'
import { USE_MOCK } from '@/config/api'
import { DemoGuide } from '@/features/shared/DemoGuide'
import { usePreferencesStore } from '@/stores/preferences'
import { useSessionStore } from '@/stores/session'
import { primaryNavigation, secondaryNavigation, type NavigationItem } from './navigation'
import { resolvePageDefinition, utilityPageTitles } from './pageDefinitions'

function Brand() {
  return (
    <NavLink to="/" className="brand" aria-label="康护家 FamWell 首页">
      <span className="brand__mark" aria-hidden="true">
        <HeartFilled />
      </span>
      <span>
        <strong>康护家</strong>
        <small>FamWell</small>
      </span>
    </NavLink>
  )
}

function NavigationGroup({
  title,
  items,
  onNavigate,
}: {
  title: string
  items: NavigationItem[]
  onNavigate?: () => void
}) {
  return (
    <div className="navigation-group">
      <p className="navigation-group__title">{title}</p>
      {items.map(({ path, label, icon: Icon }) => (
        <NavLink
          key={path}
          to={path}
          end={path === '/'}
          onClick={onNavigate}
          className={({ isActive }) =>
            `navigation-link${isActive ? ' navigation-link--active' : ''}`
          }
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </div>
  )
}

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav className="navigation" aria-label="主导航">
      <NavigationGroup title="家庭健康" items={primaryNavigation} onNavigate={onNavigate} />
      <NavigationGroup title="协同与洞察" items={secondaryNavigation} onNavigate={onNavigate} />
    </nav>
  )
}

export function AppLayout() {
  const [navigationOpen, setNavigationOpen] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const elderMode = usePreferencesStore((state) => state.elderMode)
  const setElderMode = usePreferencesStore((state) => state.setElderMode)
  const accessToken = useSessionStore((state) => state.accessToken)
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const familyName = useSessionStore((state) => state.currentFamilyName)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const currentUser = useSessionStore((state) => state.currentUser)
  const setCurrentFamily = useSessionStore((state) => state.setCurrentFamily)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)
  const clearSession = useSessionStore((state) => state.clearSession)
  const familiesQuery = useQuery({
    queryKey: ['families', currentUser?.user_id],
    queryFn: () => listFamilies({ page: 1, page_size: 100 }),
    enabled: Boolean(accessToken),
  })
  const membersQuery = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => listMembers(familyId!, { page: 1, page_size: 100 }),
    enabled: Boolean(familyId && accessToken),
  })
  const currentPage =
    resolvePageDefinition(pathname)?.title ?? utilityPageTitles[pathname] ?? '页面不存在'
  const families = useMemo(() => familiesQuery.data?.items ?? [], [familiesQuery.data])
  const members = useMemo(() => membersQuery.data?.items ?? [], [membersQuery.data])
  const familyOptions = families.length
    ? families.map((family) => ({ value: family.family_id, label: family.name }))
    : familyId
      ? [{ value: familyId, label: familyName ?? '当前家庭' }]
      : []
  const memberOptions = members.length
    ? members.map((member) => ({ value: member.member_id, label: member.name }))
    : memberId
      ? [{ value: memberId, label: memberName ?? '当前成员' }]
      : []

  useEffect(() => {
    document.documentElement.classList.toggle('elder-mode', elderMode)
    document.documentElement.dataset.elderMode = String(elderMode)
  }, [elderMode])

  useEffect(() => {
    setNavigationOpen(false)
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname])

  useEffect(() => {
    if (!familyId && families[0]) {
      setCurrentFamily(families[0].family_id, families[0].name)
    }
  }, [families, familyId, setCurrentFamily])

  useEffect(() => {
    if (!familyId || members.length === 0) return
    if (!memberId || !members.some((member) => member.member_id === memberId)) {
      const member = members.find((item) => item.access_role === 'self') ?? members[0]
      if (member) setCurrentMember(member.member_id, member.name)
    }
  }, [familyId, memberId, members, setCurrentMember])

  useEffect(() => {
    const handleExpired = () => {
      queryClient.clear()
      void navigate('/login', { replace: true })
    }
    window.addEventListener('famwell:auth-expired', handleExpired)
    return () => window.removeEventListener('famwell:auth-expired', handleExpired)
  }, [navigate, queryClient])

  function clearSensitiveQueries() {
    const sensitiveKeys = [
      'health',
      'contract-page',
      'report',
      'reports',
      'followUps',
      'medications',
      'medicationPlans',
      'medicationAdherence',
      'medicationNotifications',
      'metrics',
      'trends',
      'weekly',
      'visitPackage',
      'chronicPlans',
      'monitoringCalendar',
      'caregiverNotifications',
      'agent-references',
      'agent-preferences',
      'agent-trace',
      'agent-trace-task',
    ]
    sensitiveKeys.forEach((key) => queryClient.removeQueries({ queryKey: [key] }))
  }

  function changeFamily(value: string) {
    clearSensitiveQueries()
    const selected = families.find((family) => family.family_id === value)
    setCurrentFamily(value, selected?.name ?? '当前家庭')
  }

  function changeMember(value: string) {
    clearSensitiveQueries()
    const selected = members.find((member) => member.member_id === value)
    setCurrentMember(value, selected?.name ?? memberName)
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <aside className="sidebar">
        <Brand />
        <Navigation />
        <div className="sidebar__note">
          <InfoCircleOutlined aria-hidden="true" />
          <span>健康管理辅助工具，不提供自动诊疗。</span>
        </div>
      </aside>

      <Drawer
        className="mobile-navigation"
        placement="left"
        width={288}
        open={navigationOpen}
        onClose={() => setNavigationOpen(false)}
        title={<Brand />}
      >
        <Navigation onNavigate={() => setNavigationOpen(false)} />
      </Drawer>

      <div className="app-workspace">
        <header className="topbar">
          <div className="topbar__left">
            <Button
              className="mobile-menu-button"
              type="text"
              icon={<MenuOutlined />}
              aria-label="打开导航"
              onClick={() => setNavigationOpen(true)}
            />
            <div>
              <span className="topbar__context">家庭全周期健康管理</span>
              <h1>{currentPage}</h1>
            </div>
          </div>
          <div className="topbar__actions">
            <span
              className="prototype-badge"
              title={USE_MOCK ? '当前使用合成 Mock 数据' : '当前使用真实后端接口'}
            >
              {USE_MOCK ? 'Mock 合成数据' : '真实接口'}
            </span>
            <Button
              className="about-button"
              type="text"
              icon={<InfoCircleOutlined />}
              onClick={() => setAboutOpen(true)}
            >
              安全说明
            </Button>
            <label className="elder-switch">
              <span>老人模式</span>
              <Switch aria-label="老人模式" checked={elderMode} onChange={setElderMode} />
            </label>
            <Dropdown
              trigger={['click']}
              menu={{
                items: currentUser
                  ? [
                      {
                        key: 'account',
                        label: `${currentUser.display_name} · ${currentUser.roles.join('/')}`,
                        disabled: true,
                      },
                      { key: 'logout', label: '退出当前会话' },
                    ]
                  : [{ key: 'login', label: '前往登录' }],
                onClick: ({ key }) => {
                  if (key === 'logout') {
                    clearSession()
                    queryClient.clear()
                    void navigate('/login')
                  }
                  if (key === 'login') void navigate('/login')
                },
              }}
            >
              <Button
                type="text"
                className="user-chip"
                aria-label={`用户菜单 ${currentUser?.display_name ?? '未登录'}`}
              >
                <UserOutlined aria-hidden="true" />
                <span>{currentUser?.display_name ?? '未登录'}</span>
              </Button>
            </Dropdown>
          </div>
        </header>

        <div className="scope-bar" aria-label="当前数据范围">
          <div className="scope-bar__selects">
            <Select
              aria-label="当前家庭"
              className="scope-select"
              value={familyId ?? undefined}
              placeholder="选择家庭"
              loading={familiesQuery.isLoading}
              options={familyOptions}
              onChange={changeFamily}
            />
            <Select
              aria-label="当前成员"
              className="scope-select"
              value={memberId ?? undefined}
              placeholder="选择成员"
              loading={membersQuery.isLoading}
              options={memberOptions}
              onChange={changeMember}
            />
          </div>
          <span className="scope-bar__note">
            {memberName
              ? `正在查看 ${memberName} 的已授权数据；切换成员会清理原成员缓存。`
              : '选择家庭与成员后加载已授权数据。'}
          </span>
        </div>

        <div className="app-main">
          <main id="main-content" className="app-content" tabIndex={-1}>
            <Suspense fallback={<PageLoading label="正在加载页面" />}>
              <Outlet />
            </Suspense>
          </main>
          <footer className="app-footer">
            <Disclaimer />
          </footer>
        </div>
      </div>

      <Modal
        title="数据与安全说明"
        open={aboutOpen}
        onCancel={() => setAboutOpen(false)}
        footer={
          <Button type="primary" onClick={() => setAboutOpen(false)}>
            知道了
          </Button>
        }
      >
        <div className="prototype-explanation">
          <p>健康数据按账号、家庭、成员和共享范围读取，不使用 Mock 掩盖真实接口失败。</p>
          <p>私有档案仅成员本人可管理；撤销共享后，原会话也不能继续读取受限数据。</p>
          <p>本系统不提供自动诊断、开药、调整剂量或续方。紧急情况直接提示拨打 120。</p>
        </div>
      </Modal>
      <DemoGuide />
    </div>
  )
}
