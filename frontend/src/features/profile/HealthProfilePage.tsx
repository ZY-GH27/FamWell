import {
  CalendarOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  FileSearchOutlined,
  FolderOpenOutlined,
  HeartOutlined,
  MedicineBoxOutlined,
  ProfileOutlined,
  SaveOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  App as AntdApp,
  Button,
  DatePicker,
  Descriptions,
  Drawer,
  Form,
  List,
  Popconfirm,
  Select,
  Tabs,
  Tag,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { getMemberAccess } from '@/api/family'
import { getFollowUps } from '@/api/followup'
import { listMedications } from '@/api/medication'
import { listMetrics } from '@/api/metric'
import { createProfile, deleteProfile, exportHealth, getProfile, updateProfile } from '@/api/profile'
import { getReport, listReports } from '@/api/report'
import { BusinessError } from '@/api/client'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { HumanReviewBanner } from '@/components/HumanReviewBanner'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { RiskTag } from '@/components/RiskTag'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { TaskStatus } from '@/components/TaskStatus'
import { UnitValue } from '@/components/UnitValue'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { formatDate, formatDateTime } from '@/utils/time'

type HealthProfile = components['schemas']['HealthProfile']
type Scope = 'reports' | 'medications' | 'metrics' | 'follow_ups'
type TabKey = 'basic' | 'allergies' | 'chronic' | Scope | 'history'

type ProfileFields = {
  birth_date: Dayjs | null
  allergies: string[]
  chronic_conditions: string[]
}

const tabs: { key: TabKey; label: string }[] = [
  { key: 'basic', label: '基础信息' },
  { key: 'allergies', label: '过敏史' },
  { key: 'chronic', label: '慢病史' },
  { key: 'reports', label: '报告列表' },
  { key: 'medications', label: '医嘱' },
  { key: 'metrics', label: '指标' },
  { key: 'history', label: '历史任务' },
]

function ModuleBoundary({
  query,
  isEmpty,
  emptyTitle,
  emptyDescription,
  emptyAction,
  children,
}: {
  query: {
    isLoading: boolean
    isFetching: boolean
    isError: boolean
    error: unknown
    refetch: () => Promise<unknown>
  }
  isEmpty: boolean
  emptyTitle: string
  emptyDescription: string
  emptyAction?: ReactNode
  children: ReactNode
}) {
  if (query.isLoading || query.isFetching) {
    return <PageLoading label="正在核对授权并加载档案数据" />
  }
  if (query.isError) {
    const error = toErrorViewModel(query.error)
    if (error.permission) return <NoPermission />
    return (
      <ErrorState
        message={error.message}
        requestId={error.requestId}
        timeout={error.timeout}
        onRetry={() => void query.refetch()}
      />
    )
  }
  if (isEmpty) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
  }
  return children
}

function useRefreshAccessOnPermissionError(error: unknown, onPermissionError: () => void) {
  const permission = error ? toErrorViewModel(error).permission : false
  useEffect(() => {
    if (permission) onPermissionError()
  }, [onPermissionError, permission])
}

function ProfileEditor({
  memberId,
  profile,
}: {
  memberId: string
  profile: HealthProfile | null
}) {
  const [form] = Form.useForm<ProfileFields>()
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const [mutationError, setMutationError] = useState<unknown>(null)

  useEffect(() => {
    form.setFieldsValue({
      birth_date: profile?.birth_date ? dayjs(profile.birth_date) : null,
      allergies: profile?.allergies ?? [],
      chronic_conditions: profile?.chronic_conditions ?? [],
    })
  }, [form, memberId, profile])

  const saveMutation = useMutation({
    mutationFn: (values: ProfileFields) => {
      const body = {
        birth_date: values.birth_date ? values.birth_date.format('YYYY-MM-DD') : null,
        allergies: values.allergies,
        chronic_conditions: values.chronic_conditions,
      }
      return profile ? updateProfile(memberId, body) : createProfile(memberId, body)
    },
    onSuccess: async () => {
      setMutationError(null)
      await queryClient.invalidateQueries({ queryKey: ['health', 'member', memberId, 'profile'] })
      message.success(profile ? '健康档案已更新' : '健康档案已创建')
    },
    onError: setMutationError,
  })

  const deleteMutation = useMutation({
    mutationFn: () => deleteProfile(memberId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['health', 'member', memberId, 'profile'] })
      message.success('私有基础档案已删除')
    },
  })

  const exportMutation = useMutation({
    mutationFn: () => exportHealth(memberId),
    onSuccess: (data) => {
      const url = URL.createObjectURL(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }),
      )
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `famwell-health-${memberId}.json`
      anchor.click()
      URL.revokeObjectURL(url)
      message.success('健康资料索引已导出')
    },
    onError: setMutationError,
  })

  const errorView = mutationError ? toErrorViewModel(mutationError) : null
  return (
    <div className="profile-editor">
      {!profile ? (
        <Alert type="info" showIcon message="尚未建立私有基础档案" description="可由成员本人填写并创建；未知信息可留空，不由系统推断。" />
      ) : null}
      <Form<ProfileFields>
        form={form}
        layout="vertical"
        onFinish={(values) => saveMutation.mutate(values)}
        initialValues={{ birth_date: null, allergies: [], chronic_conditions: [] }}
      >
        <div className="profile-form-grid">
          <Form.Item name="birth_date" label="出生日期">
            <DatePicker style={{ width: '100%' }} placeholder="选择出生日期" disabledDate={(date) => date.isAfter(dayjs(), 'day')} />
          </Form.Item>
          <Form.Item name="allergies" label="过敏史" extra="逐项输入后按回车；无记录可留空。">
            <Select mode="tags" open={false} placeholder="输入已知过敏史" tokenSeparators={[',', '，']} />
          </Form.Item>
          <Form.Item name="chronic_conditions" label="慢病史" extra="仅记录用户确认的既有信息，不作自动诊断。">
            <Select mode="tags" open={false} placeholder="输入已确认慢病史" tokenSeparators={[',', '，']} />
          </Form.Item>
        </div>
        {errorView ? <Alert type="error" showIcon message={errorView.message} description={errorView.requestId} /> : null}
        <div className="profile-editor__actions">
          <Button type="primary" htmlType="submit" icon={<SaveOutlined />} loading={saveMutation.isPending}>
            {profile ? '保存档案' : '创建档案'}
          </Button>
          <Button icon={<DownloadOutlined />} loading={exportMutation.isPending} onClick={() => exportMutation.mutate()}>
            导出健康资料
          </Button>
          {profile ? (
            <Popconfirm
              title="删除私有基础档案？"
              description="报告、用药、监测和随访记录不在此删除范围内。"
              okText="确认删除"
              cancelText="取消"
              okButtonProps={{ danger: true, loading: deleteMutation.isPending }}
              onConfirm={() => deleteMutation.mutate()}
            >
              <Button danger icon={<DeleteOutlined />}>删除基础档案</Button>
            </Popconfirm>
          ) : null}
        </div>
      </Form>
      {profile ? <p className="profile-editor__updated">最近更新：{formatDateTime(profile.updated_at)}</p> : null}
    </div>
  )
}

function ProfileValues({ profile, mode, onEdit }: { profile: HealthProfile | null; mode: 'allergies' | 'chronic'; onEdit: () => void }) {
  if (!profile) {
    return <EmptyState title="尚未建立基础档案" description="由成员本人创建档案后，可在这里查看记录。" action={<Button type="primary" onClick={onEdit}>填写基础档案</Button>} />
  }
  const values = mode === 'allergies' ? profile.allergies : profile.chronic_conditions
  const isAllergy = mode === 'allergies'
  return (
    <div className="profile-values">
      <div className="profile-values__heading">
        <span className="page-heading__icon" aria-hidden="true">{isAllergy ? <HeartOutlined /> : <ProfileOutlined />}</span>
        <div><h3>{isAllergy ? '已记录过敏史' : '已记录慢病史'}</h3><p>信息来自成员本人私有档案，最近更新于 {formatDateTime(profile.updated_at)}。</p></div>
        <Button icon={<EditOutlined />} onClick={onEdit}>编辑</Button>
      </div>
      {values.length ? <div className="profile-value-tags">{values.map((value) => <Tag key={value}>{value}</Tag>)}</div> : (
        <EmptyState compact title={isAllergy ? '暂无过敏史记录' : '暂无慢病史记录'} description="无记录不等同于医学上的无过敏或无慢病；如信息未知请保持为空。" />
      )}
    </div>
  )
}

function ReportArchive({ memberId, onPermissionError }: { memberId: string; onPermissionError: () => void }) {
  const [reportId, setReportId] = useState<string | null>(null)
  const query = useQuery({
    queryKey: ['health', 'member', memberId, 'reports'],
    queryFn: () => listReports({ member_id: memberId, page: 1, page_size: 100 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const detailQuery = useQuery({
    queryKey: ['health', 'member', memberId, 'report', reportId],
    queryFn: () => getReport(reportId!),
    enabled: Boolean(reportId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useRefreshAccessOnPermissionError(query.error, onPermissionError)
  useRefreshAccessOnPermissionError(detailQuery.error, onPermissionError)
  const items = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  return (
    <>
      <ModuleBoundary
        query={query}
        isEmpty={items.length === 0}
        emptyTitle="暂无报告记录"
        emptyDescription="可上传合成或严格脱敏报告，并在解析完成后逐项核对 OCR 结果。"
        emptyAction={<Link className="text-action" to="/reports/upload">上传报告</Link>}
      >
        <List
          className="archive-list"
          dataSource={items}
          renderItem={(report) => (
            <List.Item
              actions={[<Button key="detail" type="link" onClick={() => setReportId(report.report_id)}>查看详情</Button>]}
            >
              <List.Item.Meta avatar={<FileSearchOutlined />} title={report.title} description={`报告日期 ${formatDate(report.report_date)} · 创建 ${formatDateTime(report.created_at)}`} />
              <TaskStatus status={report.status} />
            </List.Item>
          )}
        />
      </ModuleBoundary>
      <Drawer title="报告详情" width={560} open={Boolean(reportId)} onClose={() => setReportId(null)}>
        {detailQuery.isLoading || detailQuery.isFetching ? <PageLoading /> : detailQuery.isError ? (
          toErrorViewModel(detailQuery.error).permission ? <NoPermission /> : <ErrorState message={toErrorViewModel(detailQuery.error).message} requestId={toErrorViewModel(detailQuery.error).requestId} timeout={toErrorViewModel(detailQuery.error).timeout} onRetry={() => void detailQuery.refetch()} />
        ) : detailQuery.data ? (
          <div className="report-archive-detail">
            <div><h3>{detailQuery.data.title}</h3><TaskStatus status={detailQuery.data.status} /></div>
            <Descriptions column={1} bordered items={[{ key: 'date', label: '报告日期', children: formatDate(detailQuery.data.report_date) }, { key: 'status', label: '记录状态', children: detailQuery.data.status }]} />
            <h4>报告字段</h4>
            {detailQuery.data.fields.length ? (
              <List dataSource={detailQuery.data.fields} renderItem={(field) => (
                <List.Item>
                  <List.Item.Meta title={field.name} description={`参考区间：${field.reference_range ?? '未知'} · 置信度：${field.confidence === null ? '未知' : `${Math.round(field.confidence * 100)}%`} · 原文位置：${field.source_position ? `第 ${field.source_position.page} 页` : '未知'}`} />
                  <UnitValue value={field.value} unit={field.unit} />
                </List.Item>
              )} />
            ) : <EmptyState compact title="暂无报告字段" description="字段缺失时保持未知，不由前端补造。" />}
          </div>
        ) : null}
      </Drawer>
    </>
  )
}

function MedicationArchive({ memberId, onPermissionError }: { memberId: string; onPermissionError: () => void }) {
  const query = useQuery({
    queryKey: ['health', 'member', memberId, 'medications'],
    queryFn: () => listMedications({ member_id: memberId, page: 1, page_size: 100 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useRefreshAccessOnPermissionError(query.error, onPermissionError)
  const items = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  return (
    <ModuleBoundary query={query} isEmpty={items.length === 0} emptyTitle="暂无医嘱记录" emptyDescription="既有药品与医嘱核对后会显示在这里，系统不提供自动开药或改剂量。" emptyAction={<Link className="text-action" to="/medications/instructions">核对既有医嘱</Link>}>
      <HumanReviewBanner needHumanReview={items.some((item) => item.need_human_review)} />
      <List className="archive-list" dataSource={items} renderItem={(medication) => (
        <List.Item>
          <List.Item.Meta avatar={<MedicineBoxOutlined />} title={medication.name} description={`${medication.dosage ?? '剂量待确认，不进行推断'} · ${formatDateTime(medication.created_at)}`} />
          <Tag color={medication.order_status === 'confirmed' ? 'success' : 'warning'}>{medication.order_status === 'confirmed' ? '医嘱已确认' : '待人工确认'}</Tag>
        </List.Item>
      )} />
    </ModuleBoundary>
  )
}

function MetricArchive({ memberId, onPermissionError }: { memberId: string; onPermissionError: () => void }) {
  const query = useQuery({
    queryKey: ['health', 'member', memberId, 'metrics'],
    queryFn: () => listMetrics({ member_id: memberId, page: 1, page_size: 100 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useRefreshAccessOnPermissionError(query.error, onPermissionError)
  const items = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  const emergency = items.filter((item) => item.risk_level === 'emergency')
  if (!query.isError && !query.isFetching && emergency.length) {
    return <EmergencyInterruption emergencyKey={`profile:${memberId}:${emergency.map((item) => item.metric_id).join(':')}`} needHumanReview={items.some((item) => item.need_human_review)} />
  }
  return (
    <ModuleBoundary query={query} isEmpty={items.length === 0} emptyTitle="暂无监测指标" emptyDescription="可录入带原始单位的监测数据；不同单位不会被静默合并。" emptyAction={<Link className="text-action" to="/metrics/entry">前往监测录入</Link>}>
      <List className="archive-list" dataSource={items} renderItem={(metric) => (
        <List.Item>
          <List.Item.Meta avatar={<FundOutlinedIcon />} title={metric.metric_name} description={`${formatDateTime(metric.measured_at)} · ${metric.source === 'manual' ? '手工录入' : '设备来源'}`} />
          <div className="archive-list__values"><UnitValue value={metric.value} unit={metric.unit} /><RiskTag level={metric.risk_level} />{metric.source === 'simulated_device' ? <SimulatedBadge /> : null}</div>
        </List.Item>
      )} />
    </ModuleBoundary>
  )
}

function FundOutlinedIcon() {
  return <span aria-hidden="true">⌁</span>
}

function HistoryArchive({ memberId, onPermissionError }: { memberId: string; onPermissionError: () => void }) {
  const query = useQuery({
    queryKey: ['health', 'member', memberId, 'follow-ups'],
    queryFn: () => getFollowUps({ member_id: memberId, page: 1, page_size: 100 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useRefreshAccessOnPermissionError(query.error, onPermissionError)
  const items = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  return (
    <ModuleBoundary query={query} isEmpty={items.length === 0} emptyTitle="暂无历史任务" emptyDescription="复查与随访任务会保留在这里；当前不提供自动创建医学任务。" emptyAction={<Link className="text-action" to="/follow-ups/tasks">查看复查任务</Link>}>
      <List className="archive-list" dataSource={items} renderItem={(followUp) => (
        <List.Item>
          <List.Item.Meta avatar={<CalendarOutlined />} title={followUp.title} description={`计划 ${formatDateTime(followUp.due_at)} · 创建 ${formatDateTime(followUp.created_at)}`} />
          <Tag>{followUp.status === 'pending' ? '待处理' : followUp.status === 'completed' ? '已完成' : followUp.status}</Tag>
        </List.Item>
      )} />
    </ModuleBoundary>
  )
}

export function HealthProfilePage() {
  const [activeTab, setActiveTab] = useState<TabKey>('basic')
  const queryClient = useQueryClient()
  const memberId = useSessionStore((state) => state.currentMemberId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const currentUser = useSessionStore((state) => state.currentUser)
  const accessQuery = useQuery({
    queryKey: ['access', memberId, currentUser?.user_id],
    queryFn: () => getMemberAccess(memberId!),
    enabled: Boolean(memberId),
    // 再次进入档案时重新核对远程授权，不沿用撤销前的“新鲜”状态。
    staleTime: 0,
  })
  const refetchAccess = accessQuery.refetch
  const access = accessQuery.data
  const profileQuery = useQuery({
    queryKey: ['health', 'member', memberId, 'profile'],
    queryFn: async (): Promise<HealthProfile | null> => {
      try {
        return await getProfile(memberId!)
      } catch (error) {
        if (error instanceof BusinessError && error.httpStatus === 404) return null
        throw error
      }
    },
    enabled: Boolean(memberId && access?.profile),
    staleTime: 0,
  })

  const refreshAccess = useCallback(() => {
    queryClient.removeQueries({ queryKey: ['health', 'member', memberId] })
    void refetchAccess()
  }, [refetchAccess, memberId, queryClient])

  useEffect(() => {
    if (!access || !memberId) return
    const hasEndedGrant = (['reports', 'medications', 'metrics', 'follow_ups'] as Scope[]).some(
      (scope) => access[scope] === 'revoked' || access[scope] === 'expired',
    )
    if (hasEndedGrant) {
      queryClient.removeQueries({ queryKey: ['health', 'member', memberId] })
      queryClient.removeQueries({ queryKey: ['contract-page'] })
    }
  }, [access, memberId, queryClient])

  function accessGate(content: ReactNode, scope?: Scope, profile = false): ReactNode {
    if (!memberId) return <EmptyState title="请选择家庭成员" description="选择成员后，系统会先核对你对该成员的访问范围。" />
    if (accessQuery.isFetching) return <PageLoading label="正在核对成员授权" />
    if (accessQuery.isError) {
      return toErrorViewModel(accessQuery.error).permission ? <NoPermission /> : <ErrorState message={toErrorViewModel(accessQuery.error).message} requestId={toErrorViewModel(accessQuery.error).requestId} timeout={toErrorViewModel(accessQuery.error).timeout} onRetry={() => void accessQuery.refetch()} />
    }
    if (!access) return <EmptyState title="暂无访问状态" />
    if (profile && !access.profile) return <NoPermission description="该成员未向你开放此项数据。私有基础档案、过敏史和慢病史仅本人可查看。" />
    if (scope && access[scope] === 'revoked') return <NoPermission description="共享已被撤销，原有访问权限已失效。请联系成员本人重新授权。" />
    if (scope && access[scope] === 'expired') return <NoPermission description="共享已到期，原有访问权限已失效。请联系成员本人重新授权。" />
    if (scope && access[scope] === 'unshared') return <NoPermission />
    return content
  }

  function renderProfile(content: (profile: HealthProfile | null) => ReactNode): ReactNode {
    return accessGate(
      profileQuery.isLoading ? <PageLoading label="正在加载私有基础档案" /> : profileQuery.isError ? (
        toErrorViewModel(profileQuery.error).permission ? <NoPermission /> : <ErrorState message={toErrorViewModel(profileQuery.error).message} requestId={toErrorViewModel(profileQuery.error).requestId} timeout={toErrorViewModel(profileQuery.error).timeout} onRetry={() => void profileQuery.refetch()} />
      ) : content(profileQuery.data ?? null),
      undefined,
      true,
    )
  }

  let panel: ReactNode
  if (activeTab === 'basic') {
    panel = renderProfile((profile) => memberId ? <ProfileEditor memberId={memberId} profile={profile} /> : null)
  } else if (activeTab === 'allergies' || activeTab === 'chronic') {
    panel = renderProfile((profile) => <ProfileValues profile={profile} mode={activeTab} onEdit={() => setActiveTab('basic')} />)
  } else if (activeTab === 'reports') {
    panel = accessGate(memberId ? <ReportArchive memberId={memberId} onPermissionError={refreshAccess} /> : null, 'reports')
  } else if (activeTab === 'medications') {
    panel = accessGate(memberId ? <MedicationArchive memberId={memberId} onPermissionError={refreshAccess} /> : null, 'medications')
  } else if (activeTab === 'metrics') {
    panel = accessGate(memberId ? <MetricArchive memberId={memberId} onPermissionError={refreshAccess} /> : null, 'metrics')
  } else {
    panel = accessGate(memberId ? <HistoryArchive memberId={memberId} onPermissionError={refreshAccess} /> : null, 'follow_ups')
  }

  return (
    <div className="business-page health-profile-page">
      <section className="page-heading" aria-labelledby="profile-page-title">
        <div className="page-heading__icon" aria-hidden="true"><FolderOpenOutlined /></div>
        <div className="page-heading__copy"><h2 id="profile-page-title">成员健康档案</h2><p>{memberName ? `${memberName} · ` : ''}逐模块核对授权，私有资料与共享健康记录清晰分隔。</p></div>
        <div className="page-heading__actions"><Tag icon={<UserOutlined />} color="teal">{access?.profile ? '本人档案' : '照护者视图'}</Tag></div>
      </section>
      <Alert type="info" showIcon message="隐私边界" description="基础信息、过敏史和慢病史仅成员本人可读写；报告、医嘱、指标与历史任务按各自共享范围开放。" />
      <section className="business-surface archive-surface">
        <Tabs className="archive-tabs" activeKey={activeTab} items={tabs} onChange={(key) => setActiveTab(key as TabKey)} />
        <div className="archive-panel" role="tabpanel" aria-label={tabs.find((tab) => tab.key === activeTab)?.label}>
          {panel}
        </div>
      </section>
    </div>
  )
}
