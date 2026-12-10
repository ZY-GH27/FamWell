import { ArrowLeftOutlined, LockOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { Alert } from 'antd'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import { useMemberAccess } from '../shared/useMemberAccess'
import { ReportPageHeader } from './ReportPageHeader'
import { ReportUploader } from './ReportUploader'

export function ReportUploadPage() {
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const { memberId, access, canWriteReports, canReadReports, ...accessQuery } = useMemberAccess()

  if (!familyId || !memberId) {
    return <div className="business-page"><EmptyState title="请先选择家庭与成员" description="报告必须归入明确的家庭成员档案，不能使用未授权成员上传。" /></div>
  }
  if (accessQuery.isLoading) return <PageLoading label="正在核对报告上传权限" />
  if (accessQuery.isError) {
    const error = toErrorViewModel(accessQuery.error)
    return <div className="business-page">{error.permission ? <NoPermission /> : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />}</div>
  }
  if (!canReadReports) return <div className="business-page"><NoPermission description={access?.reports === 'revoked' ? '共享已被撤销，无法读取或上传该成员的报告。' : undefined} /></div>

  return (
    <div className="business-page report-page">
      <ReportPageHeader
        eyebrow={`${memberName ?? '当前成员'} · 私有健康档案`}
        title="上传体检报告"
        description="从原始文件到人工确认，每一步都保留来源与进度。清晰的照片或 PDF 有助于准确识别，但最终结果仍由你逐项核对。"
        stage="upload"
        actions={<Link className="report-back-link" to="/reports"><ArrowLeftOutlined />返回报告列表</Link>}
      />
      {!canWriteReports ? (
        <Alert type="info" showIcon icon={<LockOutlined />} message="当前为共享照护者只读视图" description="你可以查看已授权报告；上传、确认和重试仅成员本人可操作。" />
      ) : (
        <Alert type="info" showIcon icon={<SafetyCertificateOutlined />} message="上传前请确认" description="仅使用合成或严格脱敏文件；系统不会因指标异常自动作出疾病诊断。文件会进入私有存储，预览不会生成公共链接。" />
      )}
      <section className="business-surface report-upload-surface">
        <ReportUploader familyId={familyId} memberId={memberId} canWrite={canWriteReports} />
      </section>
      <div className="report-help-strip">
        <div><strong>照片不清晰怎么办？</strong><span>可重新拍摄后上传；无法辨认的指标可在确认页明确排除。</span></div>
        <Link className="report-back-link" to="/reports">稍后在报告列表查看</Link>
      </div>
    </div>
  )
}
