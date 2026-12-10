import { CloudUploadOutlined } from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button } from 'antd'
import { useEffect, useRef, useState } from 'react'
import { uploadReport, uploadReports } from '@/api/report'
import { toErrorViewModel } from '@/utils/errors'
import { ReportUploadDropzone, type UploadFileItem } from './ReportUploadDropzone'
import { validateReportFiles, type FileRejection } from './reportFileRules'
import { ReportTaskTracker } from './ReportTaskTracker'

let fileSequence = 0

function nextFileId(): string {
  fileSequence += 1
  return `report-file-${fileSequence}`
}

function previewFor(file: File): string | null {
  if (typeof URL.createObjectURL !== 'function') return null
  if (file.type.startsWith('image/') || file.type === 'application/pdf') {
    return URL.createObjectURL(file)
  }
  return null
}

export function ReportUploader({
  familyId,
  memberId,
  canWrite,
}: {
  familyId: string
  memberId: string
  canWrite: boolean
}) {
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const [items, setItems] = useState<UploadFileItem[]>([])
  const [rejections, setRejections] = useState<FileRejection[]>([])
  const [batchUploading, setBatchUploading] = useState(false)
  const itemsRef = useRef(items)
  itemsRef.current = items

  useEffect(
    () => () => {
      itemsRef.current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      })
    },
    [],
  )

  useEffect(() => {
    setItems((current) => {
      current.forEach((item) => {
        if (item.previewUrl) URL.revokeObjectURL(item.previewUrl)
      })
      return []
    })
    setRejections([])
  }, [familyId, memberId])

  function addFiles(files: File[]) {
    const result = validateReportFiles(files, itemsRef.current.length)
    setRejections(result.rejected)
    const additions = result.accepted.map((file) => ({
      id: nextFileId(),
      file,
      previewUrl: previewFor(file),
      status: 'ready' as const,
      progress: 0,
    }))
    setItems([...itemsRef.current, ...additions])
  }

  function removeItem(id: string) {
    setItems((current) => {
      const removed = current.find((item) => item.id === id)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return current.filter((item) => item.id !== id)
    })
  }

  function patchItems(ids: string[], patch: Partial<UploadFileItem>) {
    setItems((current) => current.map((item) => (ids.includes(item.id) ? { ...item, ...patch } : item)))
  }

  async function invalidateReports() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['reports', memberId] }),
      queryClient.invalidateQueries({ queryKey: ['health', 'member', memberId, 'reports'] }),
      queryClient.invalidateQueries({ queryKey: ['contract-page', 'reports'] }),
    ])
  }

  async function startBatch() {
    const pending = itemsRef.current.filter((item) => item.status === 'ready')
    if (!pending.length || !canWrite) return
    setBatchUploading(true)
    setRejections([])
    patchItems(pending.map((item) => item.id), { status: 'uploading', progress: 0, error: undefined })
    try {
      const response = await uploadReports(
        { family_id: familyId, member_id: memberId, files: pending.map((item) => item.file) },
        (event) => {
          const progress = event.total ? Math.round((event.loaded / event.total) * 100) : 0
          patchItems(pending.map((item) => item.id), { progress })
        },
      )
      pending.forEach((item, index) => {
        const task = response.items[index]
        patchItems([item.id], task
          ? { status: 'uploaded', progress: 100, task, error: undefined }
          : { status: 'failed', error: '上传响应缺少此文件的任务，请单独重试' })
      })
      message.success(`已接收 ${response.items.length} 个文件，正在分别跟踪处理进度`)
      await invalidateReports()
    } catch (error) {
      const view = toErrorViewModel(error)
      patchItems(pending.map((item) => item.id), {
        status: 'failed',
        error: view.requestId ? `${view.message}（请求标识：${view.requestId}）` : view.message,
      })
    } finally {
      setBatchUploading(false)
    }
  }

  async function retryOne(id: string) {
    const item = itemsRef.current.find((entry) => entry.id === id)
    if (!item || !canWrite) return
    patchItems([id], { status: 'uploading', progress: 0, error: undefined })
    try {
      const task = await uploadReport(
        { family_id: familyId, member_id: memberId, file: item.file },
        (event) => {
          const progress = event.total ? Math.round((event.loaded / event.total) * 100) : 0
          patchItems([id], { progress })
        },
      )
      patchItems([id], { status: 'uploaded', progress: 100, task })
      message.success(`${item.file.name} 已重新上传`)
      await invalidateReports()
    } catch (error) {
      const view = toErrorViewModel(error)
      patchItems([id], { status: 'failed', error: view.message })
    }
  }

  const readyCount = items.filter((item) => item.status === 'ready').length
  return (
    <div className="report-upload-workspace">
      <ReportUploadDropzone
        items={items}
        disabled={!canWrite || batchUploading}
        onFiles={addFiles}
        onRemove={removeItem}
        onRetry={(id) => void retryOne(id)}
      />
      {rejections.length ? (
        <Alert
          type="warning"
          showIcon
          message="部分文件未加入上传队列"
          description={
            <ul className="upload-rejections">
              {rejections.map(({ file, reason }, index) => <li key={`${file.name}-${index}`}>{file.name}：{reason}</li>)}
            </ul>
          }
        />
      ) : null}
      {canWrite ? (
        <div className="upload-submit-bar">
          <span>{readyCount ? `已选择 ${readyCount} 个待上传文件` : '选择文件后开始上传'}</span>
          <Button
            type="primary"
            size="large"
            icon={<CloudUploadOutlined />}
            disabled={!readyCount}
            loading={batchUploading}
            onClick={() => void startBatch()}
          >
            开始上传{readyCount ? `（${readyCount}）` : ''}
          </Button>
        </div>
      ) : null}
      {items.some((item) => item.task) ? (
        <section className="upload-task-section" aria-labelledby="upload-task-title">
          <div className="surface-heading">
            <div><h3 id="upload-task-title">文件处理进度</h3><p>每个文件对应独立 report_id 与 task_id，可分别进入确认或解读。</p></div>
          </div>
          <div className="upload-task-grid">
            {items.filter((item) => item.task).map((item) => (
              <article className="upload-task-card" key={item.id}>
                <div className="upload-task-card__heading">
                  <strong title={item.file.name}>{item.file.name}</strong>
                  <code title={item.task?.report_id}>报告 {item.task?.report_id.slice(0, 8)}</code>
                </div>
                <ReportTaskTracker reportTask={item.task!} canWrite={canWrite} />
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  )
}
