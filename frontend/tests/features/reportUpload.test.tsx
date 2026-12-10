import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntdApp } from 'antd'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAgentTask } from '../../src/api/agent'
import { uploadReport, uploadReports } from '../../src/api/report'
import { ReportUploader } from '../../src/features/reports/ReportUploader'
import {
  MAX_REPORT_FILE_SIZE,
  validateReportFiles,
} from '../../src/features/reports/reportFileRules'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/report', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/report')>()),
  uploadReport: vi.fn(),
  uploadReports: vi.fn(),
}))

vi.mock('../../src/api/agent', () => ({
  getAgentTask: vi.fn(),
  streamAgentEvents: vi.fn(),
}))

const task: components['schemas']['ReportTask'] = {
  report_id: '00000000-0000-4000-8000-000000000401',
  task_id: '00000000-0000-4000-8000-000000000402',
  status: 'need_confirmation',
}

function renderUploader() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <AntdApp>
        <MemoryRouter>
          <ReportUploader familyId="family-synthetic" memberId="member-synthetic" canWrite />
        </MemoryRouter>
      </AntdApp>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:synthetic-preview') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
  vi.mocked(getAgentTask).mockResolvedValue({
    task_id: task.task_id,
    member_id: 'member-synthetic',
    workflow: 'report_to_followup',
    status: 'need_confirmation',
    trace_id: '00000000-0000-4000-8000-000000000403',
    result: null,
    failure: null,
    created_at: '2026-11-27T08:00:00+08:00',
    progress: 50,
  })
})

describe('报告文件前端校验', () => {
  it('拒绝不支持类型、超过 20 MiB 的文件及第 11 个文件', () => {
    const text = new File(['synthetic'], '报告.txt', { type: 'text/plain' })
    const large = new File(['synthetic'], '超大.pdf', { type: 'application/pdf' })
    Object.defineProperty(large, 'size', { value: MAX_REPORT_FILE_SIZE + 1 })
    const images = Array.from({ length: 11 }, (_, index) => new File(['synthetic'], `${index + 1}.png`, { type: 'image/png' }))

    const result = validateReportFiles([text, large, ...images])
    expect(result.rejected.map(({ reason }) => reason)).toEqual([
      '仅支持 JPG、PNG 或 PDF 文件',
      '单个文件不能超过 20 MB',
      '单次最多上传 10 个文件，请先移除不需要的文件',
    ])
    expect(result.accepted).toHaveLength(10)
    expect(validateReportFiles(images.slice(0, 1), 10).accepted).toHaveLength(0)
  })

  it('接受浏览器未提供 MIME 时的合法扩展名，但不放宽非法 MIME', () => {
    const extensionOnly = new File(['synthetic'], '报告.JPG')
    const disguised = new File(['synthetic'], '报告.png', { type: 'text/plain' })
    expect(validateReportFiles([extensionOnly, disguised]).accepted).toEqual([extensionOnly])
  })
})

describe('报告上传组件', () => {
  it('批量失败后保留文件，并可只重试失败文件', async () => {
    const user = userEvent.setup()
    vi.mocked(uploadReports).mockRejectedValue(new Error('合成网络中断'))
    vi.mocked(uploadReport).mockResolvedValue(task)
    renderUploader()
    const file = new File(['synthetic image'], '单栏报告.png', { type: 'image/png' })

    await user.upload(screen.getByLabelText('选择报告文件'), file)
    expect(screen.getByAltText('单栏报告.png 缩略图')).toHaveAttribute('src', 'blob:synthetic-preview')
    await user.click(screen.getByRole('button', { name: /开始上传（1）/ }))
    expect(await screen.findAllByText('页面暂时无法加载，请稍后重试')).not.toHaveLength(0)
    expect(uploadReports).toHaveBeenCalledTimes(1)

    await user.click(screen.getByRole('button', { name: /重试此文件/ }))
    expect(uploadReport).toHaveBeenCalledWith(
      { family_id: 'family-synthetic', member_id: 'member-synthetic', file },
      expect.any(Function),
    )
    expect(uploadReports).toHaveBeenCalledTimes(1)
    expect(await screen.findByRole('link', { name: /核对 OCR 结果/ })).toHaveAttribute(
      'href',
      `/reports/${task.report_id}/confirm`,
    )
  })

  it('共享照护者只读时不开放选择、上传和重试操作', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter><ReportUploader familyId="family-synthetic" memberId="member-synthetic" canWrite={false} /></MemoryRouter>
      </QueryClientProvider>,
    )
    expect(document.querySelector('.upload-dropzone')).toHaveAttribute('aria-disabled', 'true')
    expect(screen.queryByRole('button', { name: /^开始上传/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('选择报告文件')).toBeDisabled()
  })
})
