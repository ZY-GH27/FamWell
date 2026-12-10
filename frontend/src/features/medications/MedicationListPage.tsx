import {
  CalendarOutlined,
  FileAddOutlined,
  MedicineBoxOutlined,
  ReloadOutlined,
} from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button, Drawer, Segmented, Tag } from 'antd'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { listMedications, type Medication } from '@/api/medication'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { QueryPartialNotice } from '@/components/QueryPartialNotice'
import { useSessionStore } from '@/stores/session'
import { formatDate, formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { MedicationPageHeader, MedicationNavigation } from './MedicationPageHeader'
import { MedicationReadOnlyNotice } from './MedicationReadOnlyNotice'
import { SafetyScreeningCard } from './SafetyScreeningCard'
import { medicationPermissionDescription, ORDER_STATUS } from './medicationUtils'
import { useMedicationAccess, useMedicationPermissionCleanup } from './useMedicationAccess'

type StatusFilter = 'all' | keyof typeof ORDER_STATUS

export function MedicationListPage() {
  const memberName = useSessionStore((state) => state.currentMemberName)
  const {
    memberId,
    access,
    canReadMedications,
    canWriteMedications,
    ...accessQuery
  } = useMedicationAccess()
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [selectedOrder, setSelectedOrder] = useState<Medication | null>(null)
  const query = useQuery({
    queryKey: ['medications', 'list', memberId],
    queryFn: () => listMedications({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && canReadMedications && !accessQuery.isFetching),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useMedicationPermissionCleanup(accessQuery.error, query.error)
  const permissionDenied = [accessQuery.error, query.error].some(
    (error) => error && toErrorViewModel(error).permission,
  )

  useEffect(() => {
    if (permissionDenied) setSelectedOrder(null)
  }, [permissionDenied])

  useEffect(() => {
    setSelectedOrder(null)
    setFilter('all')
  }, [memberId])

  const allItems = query.isError || query.isFetching ? [] : (query.data?.items ?? [])
  const items = filter === 'all' ? allItems : allItems.filter((item) => item.order_status === filter)
  const confirmedCount = allItems.filter((item) => item.order_status === 'confirmed').length
  const draftCount = allItems.filter((item) => item.order_status === 'draft').length
  const endedCount = allItems.filter((item) => item.order_status === 'ended').length

  let content: React.ReactNode
  if (!memberId) {
    content = <EmptyState title="请先选择家庭与成员" />
  } else if (accessQuery.isLoading || accessQuery.isFetching) {
    content = <PageLoading label="正在核对用药访问权限" />
  } else if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    content = error.permission
      ? <NoPermission description={medicationPermissionDescription(access)} />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />
  } else if (!canReadMedications) {
    content = <NoPermission description={medicationPermissionDescription(access)} />
  } else if (query.isLoading || query.isFetching) {
    content = <PageLoading label="正在读取药品与医嘱清单" />
  } else if (query.isError) {
    const error = toErrorViewModel(query.error)
    content = error.permission
      ? <NoPermission description="授权已变化，药品清单和选中记录已清理。" />
      : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void query.refetch()} />
  } else {
    content = (
      <>
        {!canWriteMedications ? <MedicationReadOnlyNotice /> : null}
        <section className="medication-overview" aria-label="用药记录概览">
          <div><span>全部记录</span><strong>{query.data?.total ?? 0}</strong><small>当前成员</small></div>
          <div><span>待核对草稿</span><strong>{draftCount}</strong><small>仅本人可修改</small></div>
          <div><span>执行中医嘱</span><strong>{confirmedCount}</strong><small>已确认</small></div>
          <div><span>已结束疗程</span><strong>{endedCount}</strong><small>保留历史</small></div>
        </section>
        {query.isSuccess ? <QueryPartialNotice total={query.data.total} itemCount={allItems.length} noun="用药记录" /> : null}
        <section className="business-surface medication-list-surface">
          <div className="surface-heading medication-list-toolbar">
            <div><h3>药品及医嘱</h3><p>只读展示已确认医嘱；草稿修改和安全确认仅成员本人可操作。</p></div>
            <div>
              <Segmented<StatusFilter>
                aria-label="医嘱状态筛选"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'all', label: `全部 ${allItems.length}` },
                  { value: 'draft', label: '草稿' },
                  { value: 'confirmed', label: '已确认' },
                  { value: 'ended', label: '已结束' },
                ]}
              />
              <Button icon={<ReloadOutlined />} loading={query.isFetching} onClick={() => void query.refetch()}>刷新</Button>
            </div>
          </div>
          {items.length === 0 ? (
            <EmptyState
              title={filter === 'all' ? '暂无用药记录' : '该状态下暂无记录'}
              description={filter === 'all' ? '可从既有处方或医嘱开始录入，未确认内容只保存为草稿。' : '切换其他状态查看已有记录。'}
              action={filter === 'all' && canWriteMedications ? <Link className="primary-action" to="/medications/instructions"><FileAddOutlined />录入既有医嘱</Link> : undefined}
            />
          ) : (
            <div className="medication-record-list">
              {items.map((item) => {
                const status = ORDER_STATUS[item.order_status]
                return (
                  <article className="medication-record" key={item.order_id} data-testid={`medication-order-${item.order_id}`}>
                    <div className="medication-record__identity">
                      <span className="medication-record__icon"><MedicineBoxOutlined aria-hidden="true" /></span>
                      <div>
                        <div className="medication-record__title"><h4>{item.name}</h4><Tag color={status.color}>{status.label}</Tag></div>
                        <p>{item.drug_id ? `drug_id：${item.drug_id}` : '尚未手工选择 drug_id'}</p>
                      </div>
                    </div>
                    <dl className="medication-record__facts">
                      <div><dt>医嘱剂量</dt><dd>{item.dosage ?? '未填写完整'}</dd></div>
                      <div><dt>频次与途径</dt><dd>{item.frequency ? `每日 ${item.frequency} 次` : '频次未填写'} · {item.route ?? '途径未填写'}</dd></div>
                      <div><dt>开具信息</dt><dd>{item.doctor ?? '医生未填写'} · {item.issued_on ? formatDate(item.issued_on) : '日期未填写'}</dd></div>
                      <div><dt>疗程</dt><dd>{item.course_start && item.course_end ? `${formatDate(item.course_start)} 至 ${formatDate(item.course_end)}` : '起止日期未填写完整'}</dd></div>
                    </dl>
                    <div className="medication-record__meta">
                      <span>来源：{item.source === 'prescription_photo' ? '处方照片' : '手工录入'}{item.has_photo ? ' · 照片已保存' : ''}</span>
                      <span>录入：{formatDateTime(item.created_at)}</span>
                      {item.need_human_review ? <Tag color="warning">需人工复核</Tag> : null}
                      {item.screening ? (
                        <Button type="link" onClick={() => setSelectedOrder(item)}>查看安全初筛</Button>
                      ) : <span>尚未初筛</span>}
                    </div>
                    <div className="medication-record__actions">
                      {item.order_status === 'draft' && canWriteMedications ? (
                        <Link className="secondary-action" to={`/medications/instructions?order_id=${encodeURIComponent(item.order_id)}`}>继续核对草稿</Link>
                      ) : null}
                      {item.order_status !== 'draft' ? (
                        <Link className="text-action" to={`/medications/calendar?order_id=${encodeURIComponent(item.order_id)}`}>查看计划<CalendarOutlined /></Link>
                      ) : null}
                      {item.order_status !== 'draft' && !canWriteMedications ? <span>照护者只读</span> : null}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      </>
    )
  }

  return (
    <div className="business-page medication-page">
      <MedicationPageHeader
        title="药品与医嘱清单"
        description={`查看 ${memberName ?? '当前成员'} 已授权的药品、医嘱来源、核对状态与安全初筛；已确认内容保持原样。`}
        actions={canWriteMedications && canReadMedications ? <Link className="primary-action" to="/medications/instructions"><FileAddOutlined />录入既有医嘱</Link> : undefined}
      />
      <MedicationNavigation />
      {content}
      <Drawer
        title={selectedOrder ? `${selectedOrder.name} · 安全初筛` : '安全初筛'}
        width={720}
        open={Boolean(selectedOrder && canReadMedications && !permissionDenied)}
        onClose={() => setSelectedOrder(null)}
        destroyOnHidden
      >
        {selectedOrder?.screening ? <SafetyScreeningCard screening={selectedOrder.screening} orderId={selectedOrder.order_id} orderStatus={selectedOrder.order_status} /> : null}
      </Drawer>
    </div>
  )
}
