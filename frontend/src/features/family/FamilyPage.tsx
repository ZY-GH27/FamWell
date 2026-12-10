import {
  CheckOutlined,
  DeleteOutlined,
  EditOutlined,
  MailOutlined,
  PlusOutlined,
  TeamOutlined,
  UserAddOutlined,
} from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  App as AntdApp,
  Button,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
  Switch,
  Tag,
} from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import {
  acceptMember,
  createFamily,
  createMember,
  getFamily,
  listFamilyInvitations,
  listMembers,
  removeMember,
  updateMember,
} from '@/api/family'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'

type Member = components['schemas']['Member']
type MemberFields = {
  name: string
  family_role: string
  access_role: 'self' | 'caregiver'
  invite: boolean
  user_id?: string
}

const membershipLabels = {
  active: { label: '已加入', color: 'success' },
  pending: { label: '待接受邀请', color: 'processing' },
  unlinked: { label: '未关联账号', color: 'default' },
} as const

export function FamilyPage() {
  const [memberForm] = Form.useForm<MemberFields>()
  const [familyForm] = Form.useForm<{ name: string }>()
  const [memberModalOpen, setMemberModalOpen] = useState(false)
  const [familyModalOpen, setFamilyModalOpen] = useState(false)
  const [editingMember, setEditingMember] = useState<Member | null>(null)
  const [formError, setFormError] = useState<unknown>(null)
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const currentUser = useSessionStore((state) => state.currentUser)
  const accessToken = useSessionStore((state) => state.accessToken)
  const setCurrentFamily = useSessionStore((state) => state.setCurrentFamily)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)

  const familyQuery = useQuery({
    queryKey: ['family', familyId],
    queryFn: () => getFamily(familyId!),
    enabled: Boolean(familyId),
  })
  const membersQuery = useQuery({
    queryKey: ['members', familyId],
    queryFn: () => listMembers(familyId!, { page: 1, page_size: 100 }),
    enabled: Boolean(familyId),
  })
  const invitationsQuery = useQuery({
    queryKey: ['invitations', currentUser?.user_id],
    queryFn: () => listFamilyInvitations({ page: 1, page_size: 100 }),
    enabled: Boolean(accessToken),
  })

  const family = familyQuery.data
  const isOwner = Boolean(family && currentUser && family.created_by === currentUser.user_id)
  const formErrorView = formError ? toErrorViewModel(formError) : null

  const refreshFamilies = async () => {
    await queryClient.invalidateQueries({ queryKey: ['families'] })
  }

  const createFamilyMutation = useMutation({
    mutationFn: (name: string) => createFamily({ name }),
    onSuccess: async (created) => {
      setCurrentFamily(created.family_id, created.name)
      setCurrentMember(null)
      await refreshFamilies()
      setFamilyModalOpen(false)
      familyForm.resetFields()
      message.success('家庭已创建，可以继续添加成员')
    },
  })

  const saveMemberMutation = useMutation({
    mutationFn: async (values: MemberFields) => {
      if (!familyId) throw new Error('请先选择家庭')
      if (editingMember) {
        return updateMember(familyId, {
          member_id: editingMember.member_id,
          name: values.name,
          family_role: values.family_role,
          access_role: values.access_role,
        })
      }
      return createMember(familyId, {
        name: values.name,
        family_role: values.family_role,
        access_role: values.access_role,
        ...(values.invite && values.user_id ? { user_id: values.user_id } : {}),
      })
    },
    onSuccess: async (_, values) => {
      await queryClient.invalidateQueries({ queryKey: ['members', familyId] })
      setMemberModalOpen(false)
      setEditingMember(null)
      memberForm.resetFields()
      message.success(
        !editingMember && values.invite ? '成员已添加，邀请待对方接受' : '成员信息已保存',
      )
    },
  })

  const removeMutation = useMutation({
    mutationFn: (memberId: string) => removeMember(familyId!, memberId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['members', familyId] }),
        queryClient.invalidateQueries({ queryKey: ['contract-page'] }),
      ])
      message.success('成员已移除，其既有共享授权同步撤销')
    },
  })

  const acceptMutation = useMutation({
    mutationFn: (memberId: string) => acceptMember(memberId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['invitations'] }),
        refreshFamilies(),
      ])
      message.success('已接受家庭邀请')
    },
  })

  function openCreateMember() {
    setEditingMember(null)
    setFormError(null)
    memberForm.setFieldsValue({
      name: '',
      family_role: '',
      access_role: 'self',
      invite: false,
      user_id: undefined,
    })
    setMemberModalOpen(true)
  }

  function openEditMember(member: Member) {
    setEditingMember(member)
    setFormError(null)
    memberForm.setFieldsValue({
      name: member.name,
      family_role: member.family_role,
      access_role: member.access_role,
      invite: Boolean(member.user_id),
      user_id: member.user_id ?? undefined,
    })
    setMemberModalOpen(true)
  }

  async function submitMember(values: MemberFields) {
    setFormError(null)
    try {
      await saveMemberMutation.mutateAsync(values)
    } catch (error) {
      setFormError(error)
      if (toErrorViewModel(error).message) {
        await queryClient.invalidateQueries({ queryKey: ['members', familyId] })
      }
    }
  }

  return (
    <div className="business-page family-page">
      <section className="page-heading" aria-labelledby="family-page-title">
        <div className="page-heading__icon" aria-hidden="true">
          <TeamOutlined />
        </div>
        <div className="page-heading__copy">
          <h2 id="family-page-title">家庭与成员管理</h2>
          <p>维护家庭花名册、本人与家庭照护者角色，以及账号邀请状态。</p>
        </div>
        <div className="page-heading__actions">
          <Button icon={<PlusOutlined />} onClick={() => setFamilyModalOpen(true)}>
            创建家庭
          </Button>
          {isOwner ? (
            <Button type="primary" icon={<UserAddOutlined />} onClick={openCreateMember}>
              新增成员
            </Button>
          ) : null}
        </div>
      </section>

      {invitationsQuery.isLoading ? <PageLoading label="正在读取家庭邀请" /> : null}
      {invitationsQuery.isError ? (
        <ErrorState
          message={toErrorViewModel(invitationsQuery.error).message}
          requestId={toErrorViewModel(invitationsQuery.error).requestId}
          timeout={toErrorViewModel(invitationsQuery.error).timeout}
          onRetry={() => void invitationsQuery.refetch()}
        />
      ) : null}
      {acceptMutation.isError ? <Alert type="warning" showIcon message="邀请未接受" description={toErrorViewModel(acceptMutation.error).message} /> : null}
      {invitationsQuery.data && invitationsQuery.data.items.length > 0 ? (
        <section className="invitation-strip" aria-labelledby="invitation-title">
          <div>
            <MailOutlined aria-hidden="true" />
            <span>
              <strong id="invitation-title">待接受的家庭邀请</strong>
              <small>接受邀请后才获得成员资格，不代表自动获得健康数据授权。</small>
            </span>
          </div>
          <div className="invitation-strip__items">
            {invitationsQuery.data.items.map((invitation) => (
              <div key={invitation.member_id}>
                <span>
                  {invitation.family_name} ·{' '}
                  {invitation.access_role === 'self' ? '本人' : '家庭照护者'}
                </span>
                <Button
                  size="small"
                  type="primary"
                  icon={<CheckOutlined />}
                  loading={acceptMutation.isPending}
                  onClick={() => acceptMutation.mutate(invitation.member_id)}
                >
                  接受邀请
                </Button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {!familyId ? (
        <section className="business-surface">
          <EmptyState
            title="尚未加入家庭"
            description="创建第一个家庭，或等待家庭成员邀请你的账号。"
            action={
              <Button type="primary" icon={<PlusOutlined />} onClick={() => setFamilyModalOpen(true)}>
                创建家庭
              </Button>
            }
          />
        </section>
      ) : familyQuery.isLoading ? (
        <section className="business-surface"><PageLoading label="正在加载家庭信息" /></section>
      ) : familyQuery.isError ? (
        <section className="business-surface">
          {toErrorViewModel(familyQuery.error).permission ? (
            <NoPermission description="该成员未向你开放此项数据，或你已不再属于该家庭。" />
          ) : (
            <ErrorState
              message={toErrorViewModel(familyQuery.error).message}
              requestId={toErrorViewModel(familyQuery.error).requestId}
              timeout={toErrorViewModel(familyQuery.error).timeout}
              onRetry={() => void familyQuery.refetch()}
            />
          )}
        </section>
      ) : family ? (
        <>
          <section className="family-summary" aria-label="当前家庭信息">
            <div>
              <span>当前家庭</span>
              <h3>{family.name}</h3>
              <p>创建于 {formatDateTime(family.created_at)}</p>
            </div>
            <div className="family-summary__meta">
              <Tag color={isOwner ? 'teal' : 'default'}>{isOwner ? '家庭创建者' : '已加入成员'}</Tag>
              <span>{membersQuery.data?.total ?? 0} 位成员</span>
              <Link className="text-action" to="/family/roles">管理共享授权</Link>
            </div>
          </section>

          <section className="business-surface" aria-labelledby="roster-title">
            <div className="surface-heading">
              <div>
                <h3 id="roster-title">家庭成员花名册</h3>
                <p>角色决定家庭协作身份；健康数据仍需本人逐项授权。</p>
              </div>
              {isOwner ? <Button icon={<UserAddOutlined />} onClick={openCreateMember}>添加成员</Button> : null}
            </div>
            {membersQuery.isLoading ? (
              <PageLoading label="正在加载成员" />
            ) : membersQuery.isError ? (
              <ErrorState
                message={toErrorViewModel(membersQuery.error).message}
                requestId={toErrorViewModel(membersQuery.error).requestId}
                timeout={toErrorViewModel(membersQuery.error).timeout}
                onRetry={() => void membersQuery.refetch()}
              />
            ) : membersQuery.data?.items.length ? (
              <div className="member-roster">
                {membersQuery.data.items.map((member) => (
                  <article className="member-row" key={member.member_id}>
                    <div className="member-row__identity">
                      <span className="member-avatar" aria-hidden="true">{member.name.slice(0, 1)}</span>
                      <div>
                        <h4>{member.name}</h4>
                        <p>{member.family_role} · {member.access_role === 'self' ? '本人' : '家庭照护者'}</p>
                      </div>
                    </div>
                    <div className="member-row__status">
                      <Tag color={membershipLabels[member.membership_status].color}>
                        {membershipLabels[member.membership_status].label}
                      </Tag>
                      <span>{member.user_id ? '已关联账号' : '仅成员档案'}</span>
                    </div>
                    {isOwner ? (
                      <div className="member-row__actions">
                        <Button type="text" icon={<EditOutlined />} onClick={() => openEditMember(member)}>
                          编辑
                        </Button>
                        <Popconfirm
                          title="移除这位成员？"
                          description="成员资格将结束，已有共享授权会一并撤销。"
                          okText="确认移除"
                          cancelText="取消"
                          okButtonProps={{ danger: true, loading: removeMutation.isPending }}
                          onConfirm={() => removeMutation.mutate(member.member_id)}
                        >
                          <Button type="text" danger icon={<DeleteOutlined />}>移除</Button>
                        </Popconfirm>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : (
              <EmptyState
                title="暂无家庭成员"
                description="添加本人或家庭照护者，建立清晰的家庭协作关系。"
                action={isOwner ? <Button type="primary" onClick={openCreateMember}>新增成员</Button> : undefined}
              />
            )}
          </section>
        </>
      ) : null}

      <Modal
        title="创建家庭"
        open={familyModalOpen}
        onCancel={() => setFamilyModalOpen(false)}
        okText="创建并进入家庭"
        confirmLoading={createFamilyMutation.isPending}
        onOk={() => void familyForm.validateFields().then(({ name }) => createFamilyMutation.mutateAsync(name))}
        destroyOnHidden
      >
        <Form form={familyForm} layout="vertical" requiredMark={false}>
          <Form.Item
            name="name"
            label="家庭名称"
            rules={[{ required: true, whitespace: true, message: '请输入家庭名称' }, { max: 100 }]}
          >
            <Input placeholder="例如：张家" maxLength={100} />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={editingMember ? '编辑成员' : '新增成员'}
        open={memberModalOpen}
        onCancel={() => setMemberModalOpen(false)}
        okText={editingMember ? '保存修改' : '添加成员'}
        confirmLoading={saveMemberMutation.isPending}
        onOk={() => memberForm.submit()}
        destroyOnHidden
      >
        <Form<MemberFields>
          form={memberForm}
          layout="vertical"
          requiredMark={false}
          onFinish={(values) => void submitMember(values)}
          initialValues={{ access_role: 'self', invite: false }}
        >
          <Form.Item name="name" label="成员姓名" rules={[{ required: true, whitespace: true, message: '请输入成员姓名' }, { max: 100 }]}>
            <Input placeholder="请输入展示名称" />
          </Form.Item>
          <Form.Item name="family_role" label="家庭关系" rules={[{ required: true, whitespace: true, message: '请输入家庭关系' }, { max: 100 }]}>
            <Input placeholder="例如：父亲、母亲、儿子" />
          </Form.Item>
          <Form.Item name="access_role" label="协作角色" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'self', label: '本人 · 健康资料主体' },
                { value: 'caregiver', label: '家庭照护者 · 接受共享授权' },
              ]}
            />
          </Form.Item>
          {!editingMember ? (
            <>
              <Form.Item name="invite" valuePropName="checked" label="邀请已有账号加入">
                <Switch aria-label="邀请已有账号加入" />
              </Form.Item>
              <Form.Item noStyle shouldUpdate={(previous, current) => previous.invite !== current.invite}>
                {({ getFieldValue }) =>
                  getFieldValue('invite') ? (
                    <Form.Item
                      name="user_id"
                      label="受邀账号的用户 ID"
                      extra="受邀人登录后可在个人身份信息中核对自己的用户 ID；接受前无访问权。"
                      rules={[{ required: true, message: '请输入受邀账号的用户 ID' }, { pattern: /^[0-9a-f-]{36}$/i, message: '请输入有效的 UUID' }]}
                    >
                      <Input placeholder="00000000-0000-0000-0000-000000000000" />
                    </Form.Item>
                  ) : null
                }
              </Form.Item>
            </>
          ) : null}
          {formErrorView ? <Alert type="error" showIcon message={formErrorView.message} description={formErrorView.requestId} /> : null}
        </Form>
      </Modal>
    </div>
  )
}
