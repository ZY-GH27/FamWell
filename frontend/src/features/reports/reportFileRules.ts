export const MAX_REPORT_FILES = 10
export const MAX_REPORT_FILE_SIZE = 20 * 1024 * 1024
export const ACCEPTED_REPORT_TYPES = ['image/jpeg', 'image/png', 'application/pdf'] as const

export interface FileRejection {
  file: File
  reason: string
}

export function validateReportFiles(
  files: File[],
  existingCount = 0,
): { accepted: File[]; rejected: FileRejection[] } {
  const accepted: File[] = []
  const rejected: FileRejection[] = []
  files.forEach((file) => {
    const extension = file.name.split('.').pop()?.toLowerCase()
    const extensionAllowed = ['jpg', 'jpeg', 'png', 'pdf'].includes(extension ?? '')
    const mimeAllowed = (ACCEPTED_REPORT_TYPES as readonly string[]).includes(file.type)
    if (!mimeAllowed && !(file.type === '' && extensionAllowed)) {
      rejected.push({ file, reason: '仅支持 JPG、PNG 或 PDF 文件' })
      return
    }
    if (file.size > MAX_REPORT_FILE_SIZE) {
      rejected.push({ file, reason: '单个文件不能超过 20 MB' })
      return
    }
    if (existingCount + accepted.length >= MAX_REPORT_FILES) {
      rejected.push({ file, reason: '单次最多上传 10 个文件，请先移除不需要的文件' })
      return
    }
    accepted.push(file)
  })
  return { accepted, rejected }
}

export function formatFileSize(size: number): string {
  if (size >= 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.ceil(size / 1024))} KB`
}
