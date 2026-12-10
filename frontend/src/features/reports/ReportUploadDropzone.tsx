import {
  CloseOutlined,
  FileImageOutlined,
  FilePdfOutlined,
  InboxOutlined,
  ReloadOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { Button, Progress, Tag } from 'antd'
import { useRef, type DragEvent, type KeyboardEvent } from 'react'
import type { components } from '@/types/api'
import { formatFileSize } from './reportFileRules'

export interface UploadFileItem {
  id: string
  file: File
  previewUrl: string | null
  status: 'ready' | 'uploading' | 'uploaded' | 'failed'
  progress: number
  error?: string
  task?: components['schemas']['ReportTask']
}

function FilePreview({ item }: { item: UploadFileItem }) {
  if (item.previewUrl && item.file.type === 'application/pdf') {
    return (
      <object
        className="upload-file__preview upload-file__preview--pdf"
        data={`${item.previewUrl}#page=1&toolbar=0&navpanes=0`}
        type="application/pdf"
        aria-label={`${item.file.name} 的 PDF 首页预览`}
      >
        <FilePdfOutlined aria-hidden="true" />
      </object>
    )
  }
  if (item.previewUrl && item.file.type.startsWith('image/')) {
    return <img className="upload-file__preview" src={item.previewUrl} alt={`${item.file.name} 缩略图`} />
  }
  return (
    <span className="upload-file__preview upload-file__preview--fallback" aria-hidden="true">
      {item.file.type === 'application/pdf' ? <FilePdfOutlined /> : <FileImageOutlined />}
    </span>
  )
}

interface ReportUploadDropzoneProps {
  items: UploadFileItem[]
  disabled?: boolean
  onFiles: (files: File[]) => void
  onRemove: (id: string) => void
  onRetry: (id: string) => void
}

export function ReportUploadDropzone({
  items,
  disabled = false,
  onFiles,
  onRemove,
  onRetry,
}: ReportUploadDropzoneProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  const openPicker = () => {
    if (!disabled) inputRef.current?.click()
  }
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!disabled) onFiles(Array.from(event.dataTransfer.files))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openPicker()
    }
  }

  return (
    <div className="report-uploader">
      <div
        className={`upload-dropzone${disabled ? ' upload-dropzone--disabled' : ''}`}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        onClick={openPicker}
        onKeyDown={onKeyDown}
        onDragOver={(event) => event.preventDefault()}
        onDrop={onDrop}
      >
        <InboxOutlined className="upload-dropzone__icon" aria-hidden="true" />
        <strong>拖拽报告到这里，或点击选择</strong>
        <span>JPG / PNG / PDF · 单文件 ≤ 20 MB · 单次 ≤ 10 个</span>
        <Button
          type="primary"
          ghost
          icon={<UploadOutlined />}
          disabled={disabled}
          onClick={(event) => {
            event.stopPropagation()
            openPicker()
          }}
        >
          选择报告文件
        </Button>
        <input
          ref={inputRef}
          className="upload-dropzone__input"
          type="file"
          aria-label="选择报告文件"
          accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
          multiple
          disabled={disabled}
          onChange={(event) => {
            onFiles(Array.from(event.target.files ?? []))
            event.target.value = ''
          }}
          onClick={(event) => event.stopPropagation()}
        />
      </div>
      <p className="upload-privacy-note">前端校验只用于尽早提示，文件内容与权限最终由后端校验。仅上传合成或严格脱敏报告。</p>

      {items.length ? (
        <ul className="upload-file-list" aria-label="待上传及已上传文件">
          {items.map((item) => (
            <li className={`upload-file upload-file--${item.status}`} key={item.id} data-testid={`upload-file-${item.id}`}>
              <FilePreview item={item} />
              <div className="upload-file__content">
                <div className="upload-file__heading">
                  <div>
                    <strong title={item.file.name}>{item.file.name}</strong>
                    <span>{formatFileSize(item.file.size)}{item.file.type === 'application/pdf' ? ' · PDF 首页预览' : ''}</span>
                  </div>
                  {item.status === 'ready' ? <Tag>待上传</Tag> : null}
                  {item.status === 'uploaded' ? <Tag color="success">已接收</Tag> : null}
                </div>
                {item.status === 'uploading' ? (
                  <Progress percent={item.progress} size="small" aria-label={`${item.file.name} 上传进度`} />
                ) : null}
                {item.error ? <p className="upload-file__error" role="alert">{item.error}</p> : null}
              </div>
              <div className="upload-file__actions">
                {item.status === 'failed' ? (
                  <Button icon={<ReloadOutlined />} onClick={() => onRetry(item.id)} disabled={disabled}>
                    重试此文件
                  </Button>
                ) : null}
                {item.status !== 'uploading' ? (
                  <Button
                    type="text"
                    icon={<CloseOutlined />}
                    aria-label={`移除 ${item.file.name}`}
                    onClick={() => onRemove(item.id)}
                    disabled={disabled}
                  />
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
