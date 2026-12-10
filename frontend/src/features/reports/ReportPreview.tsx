import { LeftOutlined, RightOutlined } from '@ant-design/icons'
import { useQuery } from '@tanstack/react-query'
import { Button } from 'antd'
import { useEffect, useMemo, useState } from 'react'
import { getReportPreview } from '@/api/report'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import type { OcrFieldDraft } from './ocrFieldUtils'

export function ReportPreview({
  reportId,
  pageCount,
  page,
  activeField,
  onPageChange,
}: {
  reportId: string
  pageCount: number
  page: number
  activeField?: OcrFieldDraft
  onPageChange: (page: number) => void
}) {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const [imageFailed, setImageFailed] = useState(false)
  const query = useQuery({
    queryKey: ['report', 'preview', memberId, reportId, page],
    queryFn: () => getReportPreview(reportId, page),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  })
  const url = useMemo(
    () => query.data && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(query.data) : null,
    [query.data],
  )
  useEffect(() => {
    setImageFailed(false)
    return () => {
      if (url) URL.revokeObjectURL(url)
    }
  }, [url, reportId, memberId])
  const position = activeField?.source_position
  const showHighlight = Boolean(position && position.page === page && activeField)

  return (
    <section className="report-preview" aria-label="报告原文预览">
      <div className="report-preview__toolbar">
        <div><strong>原始报告</strong><span>授权 PNG · 私有访问</span></div>
        <div className="report-preview__pager">
          <Button icon={<LeftOutlined />} aria-label="上一页" disabled={page <= 1} onClick={() => onPageChange(page - 1)} />
          <span>第 {page} / {pageCount} 页</span>
          <Button icon={<RightOutlined />} aria-label="下一页" disabled={page >= pageCount} onClick={() => onPageChange(page + 1)} />
        </div>
      </div>
      <div className="report-preview__canvas">
        {query.isLoading || query.isFetching ? <PageLoading label="正在加载私有报告页" /> : query.isError ? (
          <ErrorState message={toErrorViewModel(query.error).message} requestId={toErrorViewModel(query.error).requestId} timeout={toErrorViewModel(query.error).timeout} onRetry={() => void query.refetch()} />
        ) : url && !imageFailed ? (
          <div className="report-preview__image-wrap">
            <img src={url} alt={`报告第 ${page} 页原文`} onError={() => setImageFailed(true)} />
            {showHighlight && position ? (
              <span
                className="report-preview__highlight"
                data-testid="ocr-bbox-highlight"
                style={{
                  left: `${position.x_min * 100}%`,
                  top: `${position.y_min * 100}%`,
                  width: `${(position.x_max - position.x_min) * 100}%`,
                  height: `${(position.y_max - position.y_min) * 100}%`,
                }}
              />
            ) : null}
          </div>
        ) : (
          <EmptyState compact title="报告页预览不可用" description="可继续核对右侧字段；原文位置未知时不会由前端补造。" />
        )}
      </div>
      <p className="report-preview__caption">
        {activeField
          ? showHighlight
            ? `正在定位：${activeField.raw_name} · 琥珀色框为 OCR 原文位置`
            : activeField.source_position || activeField.page
              ? '当前指标不在此页，或原报告未提供可用页坐标。'
              : '当前指标原文位置未知。'
          : '选择右侧“定位原文”查看指标位置。'}
      </p>
    </section>
  )
}
