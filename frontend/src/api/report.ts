import type { AxiosProgressEvent } from 'axios'
import { UPLOAD_TIMEOUT } from '@/config/api'
import type { components, operations } from '@/types/api'
import { request } from './client'

type ReportUploadInput = Omit<components['schemas']['FileUpload'], 'files'> & {
  files: File[]
}

/** OpenAPI 1.2.0：所有文件都使用重复的 files 字段，响应顺序与上传顺序一致。 */
export function uploadReports(
  { family_id, member_id, files }: ReportUploadInput,
  onUploadProgress?: (event: AxiosProgressEvent) => void,
) {
  const data = new FormData()
  data.append('family_id', family_id)
  data.append('member_id', member_id)
  files.forEach((file) => data.append('files', file, file.name))
  return request<components['schemas']['ReportUploadResponse']['data']>({
    url: '/reports/upload',
    method: 'POST',
    data,
    timeout: UPLOAD_TIMEOUT,
    onUploadProgress,
  })
}

/** 单文件入口供失败重试复用，仍遵循复数 files 契约。 */
export async function uploadReport(
  input: Omit<ReportUploadInput, 'files'> & { file: File },
  onUploadProgress?: (event: AxiosProgressEvent) => void,
) {
  const result = await uploadReports(
    { family_id: input.family_id, member_id: input.member_id, files: [input.file] },
    onUploadProgress,
  )
  const task = result.items[0]
  if (!task) throw new Error('上传响应未返回报告任务')
  return task
}

export function listReports(params: operations['list_reports']['parameters']['query']) {
  return request<components['schemas']['ReportSummaryPageResponse']['data']>({
    url: '/reports',
    method: 'GET',
    params,
  })
}

export function getReport(reportId: string) {
  return request<components['schemas']['ReportResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}`,
    method: 'GET',
  })
}

export function getReportPreview(reportId: string, page: number) {
  return request<Blob>({
    url: `/reports/${encodeURIComponent(reportId)}/preview/${page}`,
    method: 'GET',
    responseType: 'blob',
    headers: { Accept: 'image/png' },
  })
}

export function confirmReport(
  reportId: string,
  body: components['schemas']['ReportConfirmRequest'],
) {
  return request<components['schemas']['ReportResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}/confirm`,
    method: 'POST',
    data: body,
  })
}

export function retryReport(reportId: string) {
  return request<components['schemas']['ReportTaskResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}/retry`,
    method: 'POST',
  })
}

export function getReportTrends(reportId: string) {
  return request<components['schemas']['ReportTrendsResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}/trends`,
    method: 'GET',
  })
}

export function getVisitQuestions(reportId: string) {
  return request<components['schemas']['VisitQuestionsResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}/visit-questions`,
    method: 'GET',
  })
}

export function updateVisitQuestions(
  reportId: string,
  body: components['schemas']['VisitQuestions'],
) {
  return request<components['schemas']['VisitQuestionsResponse']['data']>({
    url: `/reports/${encodeURIComponent(reportId)}/visit-questions`,
    method: 'PATCH',
    data: body,
  })
}
