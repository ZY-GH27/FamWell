import { CalendarOutlined, CheckOutlined, DeleteOutlined, PlusOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, DatePicker, Input, Popconfirm, Tag } from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { createFollowUp, getFollowUps, updateFollowUp } from '@/api/followup'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'
import { formatDateTime } from '@/utils/time'

type FollowUp = components['schemas']['FollowUp']
type Draft = { title: string; dueAt: Dayjs | null }

const statusLabels: Record<FollowUp['status'], string> = {
  suggested: '建议草稿',
  pending: '待复查',
  completed: '已完成',
  cancelled: '已删除',
}

export function FollowUpPanel({
  familyId,
  memberId,
  reportId,
  canWrite,
}: {
  familyId: string
  memberId: string
  reportId?: string
  canWrite: boolean
}) {
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [creating, setCreating] = useState(false)
  const [newDraft, setNewDraft] = useState<Draft>({ title: '', dueAt: null })
  const query = useQuery({
    queryKey: ['followUps', memberId, reportId ?? 'all'],
    queryFn: () => getFollowUps({ member_id: memberId, page: 1, page_size: 100 }),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const items = (query.data?.items ?? []).filter((item) =>
    item.status !== 'cancelled' && (!reportId || item.report_id === reportId),
  )

  useEffect(() => {
    setDrafts(Object.fromEntries(items.map((item) => [item.id, { title: item.title, dueAt: dayjs(item.due_at) }])))
    // items 由服务端任务集合驱动；输入期间不会因本地 state 更新而重置。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query.data])

  async function invalidate() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['followUps'] }),
      queryClient.invalidateQueries({ queryKey: ['health', 'member', memberId, 'follow-ups'] }),
      queryClient.invalidateQueries({ queryKey: ['contract-page', 'dashboard'] }),
      queryClient.invalidateQueries({ queryKey: ['contract-page', 'followUps'] }),
    ])
  }

  const updateMutation = useMutation({
    mutationFn: ({ id, body, action }: { id: string; body: components['schemas']['FollowUpPatchRequest']; action: 'confirm' | 'delete' | 'save' }) =>
      updateFollowUp(id, body).then((result) => ({ result, action })),
    onSuccess: async ({ action }) => {
      await invalidate()
      if (action === 'confirm') message.success('复查任务已确认，家庭首页“待复查”可见')
      if (action === 'delete') message.success('建议草稿已删除')
      if (action === 'save') message.success('复查任务已更新')
    },
  })
  const createMutation = useMutation({
    mutationFn: (draft: Draft) => createFollowUp({
      family_id: familyId,
      member_id: memberId,
      report_id: reportId,
      title: draft.title.trim(),
      due_at: draft.dueAt!.toISOString(),
    }),
    onSuccess: async () => {
      setCreating(false)
      setNewDraft({ title: '', dueAt: null })
      await invalidate()
      message.success('复查任务已创建，家庭首页“待复查”可见')
    },
  })
  const mutationError = updateMutation.error ?? createMutation.error

  function confirmDraft(item: FollowUp) {
    const draft = drafts[item.id]
    if (!draft?.title.trim() || !draft.dueAt) {
      message.warning('请填写复查标题和计划时间')
      return
    }
    updateMutation.mutate({
      id: item.id,
      action: item.status === 'suggested' ? 'confirm' : 'save',
      body: { title: draft.title.trim(), due_at: draft.dueAt.toISOString(), ...(item.status === 'suggested' ? { status: 'pending' as const } : {}) },
    })
  }

  return (
    <section className="follow-up-panel" aria-label="复查任务与建议">
      <div className="surface-heading">
        <div><h3>复查任务</h3><p>{reportId ? '展示当前报告生成的建议草稿；编辑、删除或确认均由你决定。' : '核对当前成员的建议草稿与已确认复查安排。'}</p></div>
        {canWrite ? <Button icon={<PlusOutlined />} onClick={() => setCreating((value) => !value)}>手动新增</Button> : null}
      </div>
      {query.isLoading || query.isFetching ? <PageLoading label="正在读取复查建议" /> : query.isError ? (
        <ErrorState message={toErrorViewModel(query.error).message} requestId={toErrorViewModel(query.error).requestId} timeout={toErrorViewModel(query.error).timeout} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {items.length === 0 ? <EmptyState compact title="暂无系统复查建议" description="当前规则未生成建议草稿；你仍可根据既有医嘱或就诊安排手动新增。" /> : (
            <div className="follow-up-list">
              {items.map((item) => {
                const draft = drafts[item.id] ?? { title: item.title, dueAt: dayjs(item.due_at) }
                return (
                  <article className={`follow-up-row follow-up-row--${item.status}`} key={item.id} data-testid={`follow-up-${item.id}`}>
                    <div className="follow-up-row__heading">
                      <span className="follow-up-row__icon"><CalendarOutlined /></span>
                      <Tag color={item.status === 'pending' ? 'processing' : item.status === 'suggested' ? 'warning' : 'success'}>{statusLabels[item.status]}</Tag>
                      <small>创建来源时间：{formatDateTime(item.created_at)}</small>
                    </div>
                    {canWrite && item.status !== 'completed' ? (
                      <div className="follow-up-row__editor">
                        <Input aria-label={`复查标题 ${item.id}`} value={draft.title} maxLength={100} onChange={(event) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, title: event.target.value } }))} />
                        <DatePicker aria-label={`复查时间 ${item.id}`} showTime value={draft.dueAt} format="YYYY-MM-DD HH:mm" placeholder="选择计划复查时间" onChange={(value) => setDrafts((current) => ({ ...current, [item.id]: { ...draft, dueAt: value } }))} />
                        <Button type={item.status === 'suggested' ? 'primary' : 'default'} icon={<CheckOutlined />} loading={updateMutation.isPending} onClick={() => confirmDraft(item)}>
                          {item.status === 'suggested' ? '确认创建' : '保存修改'}
                        </Button>
                        {item.status === 'suggested' ? (
                          <Popconfirm title="删除这条建议草稿？" description="删除后不再显示，也不会出现在家庭首页。" okText="确认删除" cancelText="保留" onConfirm={() => updateMutation.mutate({ id: item.id, action: 'delete', body: { status: 'cancelled' } })}>
                            <Button danger icon={<DeleteOutlined />}>删除草稿</Button>
                          </Popconfirm>
                        ) : null}
                      </div>
                    ) : (
                      <div className="follow-up-row__readonly"><strong>{item.title}</strong><span>计划时间：{formatDateTime(item.due_at)}</span></div>
                    )}
                  </article>
                )
              })}
            </div>
          )}
          {canWrite && creating ? (
            <div className="follow-up-create" aria-label="手动新增复查任务">
              <strong>手动新增复查任务</strong>
              <p>仅记录你确认的安排，不会自动制定复查项目或医学计划。</p>
              <div className="follow-up-row__editor">
                <Input aria-label="新复查标题" placeholder="例如：携带体检资料咨询复查安排" value={newDraft.title} maxLength={100} onChange={(event) => setNewDraft((current) => ({ ...current, title: event.target.value }))} />
                <DatePicker aria-label="新复查时间" showTime value={newDraft.dueAt} format="YYYY-MM-DD HH:mm" placeholder="选择计划复查时间" onChange={(value) => setNewDraft((current) => ({ ...current, dueAt: value }))} />
                <Button type="primary" icon={<CheckOutlined />} loading={createMutation.isPending} disabled={!newDraft.title.trim() || !newDraft.dueAt} onClick={() => createMutation.mutate(newDraft)}>确认创建复查任务</Button>
              </div>
            </div>
          ) : null}
          {items.some((item) => item.status === 'pending') ? <Alert type="success" showIcon message="已确认任务会同步到家庭首页" action={<Link className="text-action" to="/">查看家庭首页“待复查”</Link>} /> : null}
        </>
      )}
      {mutationError ? <Alert type="error" showIcon message={toErrorViewModel(mutationError).message} description={toErrorViewModel(mutationError).requestId} /> : null}
    </section>
  )
}
