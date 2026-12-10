import {
  CalendarOutlined,
  CheckCircleFilled,
  ClockCircleOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  StopOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  App as AntdApp,
  Button,
  Checkbox,
  DatePicker,
  Form,
  Modal,
  Select,
  Tag,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useState } from 'react'
import {
  createGrant,
  getMemberAccess,
  listGrants,
  listMembers,
  revokeGrant,
} from '@/api/family'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'

type Grant = components['schemas']['Grant']
type Scope = Grant['scopes'][number]
type AccessState = components['schemas']['MemberAccess']['reports']

type GrantFields = {
  grantee_user_id: string
  scopes: Scope[]
  expires_at?: Dayjs
}

const scopeLabels: Record<Scope, string> = {
  reports: '报告',
  medications: '用药',
  metrics: '监测',
  follow_ups: '随访',
  notifications: '通知',
}

const scopeOrder: Scope[] = ['reports', 'medications', 'metrics', 'follow_ups', 'notifications']
const accessLabels: Record<AccessState, { label: string; color: string }> = {
  active: { label: '已开放', color: 'success' },
  unshared: { label: '未共享', color: 'default' },
  revoked: { label: '已撤销', color: 'warning' },
  expired: { label: '已到期', color: 'warning' },
}

function getGrantStatus(grant: Grant, now = dayjs()): 'active' | 'revoked' | 'expired' {
  if (grant.revoked_at) return 'revoked'
  if (grant.expires_at && !dayjs(grant.expires_at).isAfter(now)) return 'expired'
  return 'active'
}

export function SharedAuthorizationPage() {
  const [form] = Form.useForm<GrantFields>()
  const [createOpen, setCreateOpen] = useState(false)
  const [revokeTarget, setRevokeTarget] = useState<Grant | null>(null)
  const [mutationError, setMutationError] = useState<unknown>(null)
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const currentUser = useSessionStore((state) => state.currentUser)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)

  const membersQuery = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => listMembers(familyId!, { page: 1, page_size: 100 }),
    enabled: Boolean(familyId),
  })
  const grantsQuery = useQuery({
    queryKey: ['grants', memberId, currentUser?.user_id],
    queryFn: () => listGrants(memberId!, { page: 1, page_size: 100 }),
    enabled: Boolean(memberId),
  })
  const accessQuery = useQuery({
    queryKey: ['access', memberId, currentUser?.user_id],
    queryFn: () => getMemberAccess(memberId!),
    enabled: Boolean(memberId),
  })

  const members = membersQuery.data?.items ?? []
  const subject = members.find((member) => member.member_id === memberId)
  const canManage = Boolean(subject?.user_id && subject.user_id === currentUser?.user_id)
  const caregivers = members.filter(
    (member) =>
      member.access_role === 'caregiver' &&
      member.membership_status === 'active' &&
      Boolean(member.user_id) &&
      member.user_id !== subject?.user_id,
  )
  const mutationErrorView = mutationError ? toErrorViewModel(mutationError) : null

  const clearSensitiveData = () => {
    queryClient.removeQueries({ queryKey: ['health'] })
    queryClient.removeQueries({ queryKey: ['contract-page'] })
  }

  const createMutation = useMutation({
    mutationFn: (values: GrantFields) =>
      createGrant(memberId!, {
        grantee_user_id: values.grantee_user_id,
        scopes: values.scopes,
        ...(values.expires_at ? { expires_at: values.expires_at.toISOString() } : {}),
      }),
    onSuccess: async () => {
      clearSensitiveData()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['grants', memberId] }),
        queryClient.invalidateQueries({ queryKey: ['access'] }),
      ])
      setCreateOpen(false)
      setMutationError(null)
      form.resetFields()
      message.success('共享授权已保存')
    },
    onError: async (error) => {
      setMutationError(error)
      await queryClient.invalidateQueries({ queryKey: ['grants', memberId] })
    },
  })

  const revokeMutation = useMutation({
    mutationFn: (grant: Grant) => revokeGrant(grant.member_id, { grant_id: grant.grant_id }),
    onSuccess: async () => {
      clearSensitiveData()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['grants', memberId] }),
        queryClient.invalidateQueries({ queryKey: ['access'] }),
      ])
      setRevokeTarget(null)
      message.success('共享已撤销，原被授权人的受限缓存已清理')
    },
    onError: async (error) => {
      setMutationError(error)
      await queryClient.invalidateQueries({ queryKey: ['grants', memberId] })
    },
  })

  function granteeName(userId: string) {
    return members.find((member) => member.user_id === userId)?.name ?? '账号已不在当前花名册'
  }

  function openCreate() {
    setMutationError(null)
    form.setFieldsValue({
      grantee_user_id: caregivers[0]?.user_id ?? undefined,
      scopes: ['reports'],
      expires_at: undefined,
    })
    setCreateOpen(true)
  }

  return (
    <div className="business-page authorization-page">
      <section className="page-heading" aria-labelledby="authorization-title">
        <div className="page-heading__icon" aria-hidden="true">
          <SafetyCertificateOutlined />
        </div>
        <div className="page-heading__copy">
          <h2 id="authorization-title">角色与共享授权</h2>
          <p>按成员、按范围分享健康数据，到期时间和当前状态一目了然。</p>
        </div>
        <div className="page-heading__actions">
          {canManage ? (
            <Button
              type="primary"
              icon={<PlusOutlined />}
              disabled={caregivers.length === 0}
              onClick={openCreate}
            >
              新增共享授权
            </Button>
          ) : null}
        </div>
      </section>

      <Alert
        className="authorization-explainer"
        type="info"
        showIcon
        message="成员角色不等于数据授权"
        description="只有本人可以把自己的报告、用药、监测、随访和通知开放给已接受邀请的同家庭照护者。授权撤销或到期后，原会话也不能继续读取。"
      />

      <section className="business-surface authorization-subject" aria-labelledby="subject-title">
        <div className="surface-heading">
          <div>
            <h3 id="subject-title">选择资料主体</h3>
            <p>切换成员会重新读取访问状态，不保留上一成员的敏感记录。</p>
          </div>
          <Select
            aria-label="授权资料主体"
            value={memberId ?? undefined}
            placeholder="选择成员"
            options={members.map((member) => ({ value: member.member_id, label: `${member.name} · ${member.family_role}` }))}
            onChange={(value) => {
              clearSensitiveData()
              const selected = members.find((member) => member.member_id === value)
              setCurrentMember(value, selected?.name)
            }}
          />
        </div>
        {accessQuery.isLoading ? (
          <PageLoading label="正在核对访问状态" />
        ) : accessQuery.isError ? (
          toErrorViewModel(accessQuery.error).permission ? (
            <NoPermission />
          ) : (
            <ErrorState message={toErrorViewModel(accessQuery.error).message} requestId={toErrorViewModel(accessQuery.error).requestId} timeout={toErrorViewModel(accessQuery.error).timeout} onRetry={() => void accessQuery.refetch()} />
          )
        ) : accessQuery.data ? (
          <div className="access-matrix" aria-label="当前访问状态">
            <div className="access-matrix__profile">
              <UserOutlined aria-hidden="true" />
              <span>私有基础档案</span>
              <Tag color={accessQuery.data.profile ? 'success' : 'default'}>
                {accessQuery.data.profile ? '本人可管理' : '仅本人可见'}
              </Tag>
            </div>
            {scopeOrder.map((scope) => {
              const state = accessQuery.data![scope]
              return (
                <div key={scope}>
                  <span>{scopeLabels[scope]}</span>
                  <Tag color={accessLabels[state].color}>{accessLabels[state].label}</Tag>
                </div>
              )
            })}
          </div>
        ) : null}
      </section>

      <section className="business-surface" aria-labelledby="active-grants-title">
        <div className="surface-heading">
          <div>
            <h3 id="active-grants-title">当前共享明细</h3>
            <p>明确显示已授权给谁、开放哪些范围，以及何时到期。</p>
          </div>
          {subject ? <Tag color={canManage ? 'teal' : 'default'}>{canManage ? '本人可管理' : '仅本人可修改'}</Tag> : null}
        </div>
        {grantsQuery.isLoading ? (
          <PageLoading label="正在加载共享授权" />
        ) : grantsQuery.isError ? (
          toErrorViewModel(grantsQuery.error).permission ? (
            <NoPermission description="该成员未向你开放此项数据；共享授权只能由成员本人查看和管理。" />
          ) : (
            <ErrorState
              message={toErrorViewModel(grantsQuery.error).message}
              requestId={toErrorViewModel(grantsQuery.error).requestId}
              timeout={toErrorViewModel(grantsQuery.error).timeout}
              onRetry={() => void grantsQuery.refetch()}
            />
          )
        ) : grantsQuery.data?.items.length ? (
          <div className="grant-list">
            {grantsQuery.data.items.map((grant) => {
              const status = getGrantStatus(grant)
              return (
                <article className="grant-row" key={grant.grant_id} data-grant-id={grant.grant_id}>
                  <div className="grant-row__grantee">
                    <span className="member-avatar" aria-hidden="true">{granteeName(grant.grantee_user_id).slice(0, 1)}</span>
                    <div>
                      <span className="grant-row__label">当前已授权给</span>
                      <h4>{granteeName(grant.grantee_user_id)}</h4>
                    </div>
                    <Tag color={status === 'active' ? 'success' : 'warning'}>
                      {status === 'active' ? '生效中' : status === 'revoked' ? '已撤销' : '已到期'}
                    </Tag>
                  </div>
                  <div className="grant-row__scopes">
                    <span className="grant-row__label">开放范围</span>
                    <div>{grant.scopes.map((scope) => <Tag key={scope}>{scopeLabels[scope]}</Tag>)}</div>
                  </div>
                  <div className="grant-row__expiry">
                    <CalendarOutlined aria-hidden="true" />
                    <div>
                      <span className="grant-row__label">到期时间</span>
                      <strong>{grant.expires_at ? formatDateTime(grant.expires_at) : '长期有效'}</strong>
                      {grant.revoked_at ? <small>撤销于 {formatDateTime(grant.revoked_at)}</small> : null}
                    </div>
                  </div>
                  {canManage && status === 'active' ? (
                    <Button danger aria-label="撤销授权" icon={<StopOutlined />} onClick={() => setRevokeTarget(grant)}>
                      撤销授权
                    </Button>
                  ) : (
                    <span className="grant-row__sealed">
                      {status === 'active' ? <CheckCircleFilled /> : <ClockCircleOutlined />}
                      {status === 'active' ? '等待本人管理' : '访问已失效'}
                    </span>
                  )}
                </article>
              )
            })}
          </div>
        ) : (
          <EmptyState
            title="尚未配置共享授权"
            description={canManage ? '选择一位已加入的家庭照护者，按需开放数据范围。' : '当前成员尚未向你展示本人发出的授权明细。'}
            action={canManage && caregivers.length > 0 ? <Button type="primary" onClick={openCreate}>配置第一项授权</Button> : undefined}
          />
        )}
        {canManage && caregivers.length === 0 ? (
          <Alert type="warning" showIcon message="暂无可授权的照护者" description="请先在家庭成员页添加并邀请照护者，待对方接受邀请后再配置共享。" />
        ) : null}
      </section>

      <Modal
        title="新增共享授权"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        okText="确认开放授权"
        confirmLoading={createMutation.isPending}
        onOk={() => form.submit()}
        destroyOnHidden
      >
        <Form<GrantFields>
          form={form}
          layout="vertical"
          requiredMark={false}
          initialValues={{ scopes: ['reports'] }}
          onFinish={(values) => createMutation.mutate(values)}
        >
          <Form.Item name="grantee_user_id" label="授权给哪位家庭成员" rules={[{ required: true, message: '请选择被授权人' }]}>
            <Select
              aria-label="被授权家庭成员"
              options={caregivers.map((member) => ({ value: member.user_id!, label: `${member.name} · ${member.family_role}` }))}
            />
          </Form.Item>
          <Form.Item name="scopes" label="开放数据范围" rules={[{ required: true, message: '至少选择一个范围' }]}>
            <Checkbox.Group className="scope-checkboxes" options={scopeOrder.map((scope) => ({ value: scope, label: scopeLabels[scope] }))} />
          </Form.Item>
          <Form.Item
            name="expires_at"
            label="授权有效期（可选）"
            extra="不选择表示长期有效；到期后访问自动失效。"
            rules={[{
              validator: (_, value: Dayjs | undefined) =>
                !value || value.isAfter(dayjs())
                  ? Promise.resolve()
                  : Promise.reject(new Error('到期时间必须晚于当前时间')),
            }]}
          >
            <DatePicker
              showTime
              style={{ width: '100%' }}
              placeholder="选择到期日期和时间"
              disabledDate={(date) => date.isBefore(dayjs(), 'day')}
            />
          </Form.Item>
          {mutationErrorView ? <Alert type="error" showIcon message={mutationErrorView.message} description="如提示资源冲突，请关闭窗口并核对最新授权状态。" /> : null}
        </Form>
      </Modal>

      <Modal
        title="确认撤销共享授权？"
        open={Boolean(revokeTarget)}
        onCancel={() => setRevokeTarget(null)}
        okText="确认撤销"
        cancelText="保留授权"
        okButtonProps={{ danger: true, loading: revokeMutation.isPending }}
        onOk={() => revokeTarget && revokeMutation.mutate(revokeTarget)}
      >
        {revokeTarget ? (
          <div className="revoke-confirmation">
            <Alert type="warning" showIcon message="撤销后立即生效" description="被授权人的原 token 也不能继续读取这些范围，首页和档案中的相关缓存会被清理。" />
            <p>被授权人：<strong>{granteeName(revokeTarget.grantee_user_id)}</strong></p>
            <p>撤销范围：{revokeTarget.scopes.map((scope) => scopeLabels[scope]).join('、')}</p>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
