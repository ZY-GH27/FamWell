import { ArrowLeftOutlined, LockOutlined } from '@ant-design/icons'
import { Alert } from 'antd'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { useMemberAccess } from '../shared/useMemberAccess'
import { FollowUpPanel } from './FollowUpPanel'
import { ReportPageHeader } from './ReportPageHeader'

export function FollowUpTasksPage() {
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const { memberId, access, canWriteFollowUps, ...accessQuery } = useMemberAccess()
  if (!familyId || !memberId) return <EmptyState title="请先选择家庭与成员" />
  if (accessQuery.isLoading) return <PageLoading label="正在核对复查任务权限" />
  if (accessQuery.isError || !access || access.follow_ups !== 'active') return <div className="business-page"><NoPermission /></div>

  return (
    <div className="business-page report-page">
      <ReportPageHeader
        eyebrow="建议不自动执行 · 确认后接续提醒"
        title="复查任务"
        description="系统生成的复查建议先作为草稿呈现。你可以编辑、删除或确认创建，已确认任务会同步到家庭首页“待复查”。"
        stage="follow-up"
        actions={<Link className="report-back-link" to="/reports"><ArrowLeftOutlined />返回体检报告</Link>}
      />
      {!canWriteFollowUps ? <Alert type="info" showIcon icon={<LockOutlined />} message="共享照护者只读视图" description="可以查看已授权复查任务；编辑、删除和确认创建仅成员本人可操作。" /> : null}
      <section className="business-surface">
        <FollowUpPanel familyId={familyId} memberId={memberId} canWrite={canWriteFollowUps} />
      </section>
    </div>
  )
}
