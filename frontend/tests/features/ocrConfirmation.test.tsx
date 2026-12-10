import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { App as AntdApp } from 'antd'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BusinessError } from '../../src/api/client'
import { confirmReport, getReport, getReportPreview } from '../../src/api/report'
import { OcrConfirmationPage } from '../../src/features/reports/OcrConfirmationPage'
import { OcrFieldTable } from '../../src/features/reports/OcrFieldTable'
import { buildReportCorrections, createOcrDrafts, type OcrFieldDraft } from '../../src/features/reports/ocrFieldUtils'
import type { components } from '../../src/types/api'

vi.mock('../../src/api/report', () => ({
  confirmReport: vi.fn(),
  getReport: vi.fn(),
  getReportPreview: vi.fn(),
}))

vi.mock('../../src/features/shared/useMemberAccess', () => ({
  useMemberAccess: () => ({
    memberId: 'member-synthetic',
    access: { reports: 'self' },
    canReadReports: true,
    canWriteReports: true,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
}))

const reportId = '00000000-0000-4000-8000-000000000411'
const field: components['schemas']['ReportField'] = {
  field_id: '00000000-0000-4000-8000-000000000412',
  name: '空腹血糖',
  value: 6.2,
  unit: 'mmolL',
  confidence: 0.72,
  source_position: { page: 1, x_min: 0.062, y_min: 0.51, x_max: 0.47, y_max: 0.58 },
  reference_range: '3.9-6.1',
  raw_name: 'FPG',
  report_date: '2026-11-20',
  page: 1,
  bbox: [0.062, 0.51, 0.47, 0.58],
  flag: 'unknown',
  needs_review: true,
  review_reasons: ['low_confidence', 'unit_mismatch'],
}
const report: components['schemas']['Report'] = {
  report_id: reportId,
  member_id: 'member-synthetic',
  title: '合成单栏报告',
  status: 'need_confirmation',
  report_date: '2026-11-20',
  created_at: '2026-11-27T08:00:00+08:00',
  fields: [field],
  failure: null,
  task_id: '00000000-0000-4000-8000-000000000413',
  page_count: 1,
  confirmed: false,
  progress: 50,
}

function renderPage() {
  return render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })}>
      <AntdApp>
        <MemoryRouter initialEntries={[`/reports/${reportId}/confirm`]}>
          <Routes><Route path="/reports/:report_id/confirm" element={<OcrConfirmationPage />} /></Routes>
        </MemoryRouter>
      </AntdApp>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(getReport).mockResolvedValue(report)
  vi.mocked(getReportPreview).mockResolvedValue(new Blob(['synthetic'], { type: 'image/png' }))
  vi.mocked(confirmReport).mockResolvedValue({ ...report, status: 'processing', confirmed: true })
  Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:synthetic-preview') })
  Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
})

describe('OCR 逐项确认', () => {
  it('低置信度行醒目提示，编辑后必须重新确认，提交前显示修改数', async () => {
    const user = userEvent.setup()
    renderPage()

    const row = await screen.findByTestId(`ocr-field-${field.field_id}`)
    expect(row).toHaveClass('ocr-row--review')
    expect(screen.getByText('请核对')).toBeVisible()
    expect(screen.getByText('置信度 72%')).toBeVisible()
    expect(screen.getByRole('button', { name: /提交确认结果/ })).toBeDisabled()

    await user.click(screen.getByRole('button', { name: /定位原文/ }))
    const highlight = screen.getByTestId('ocr-bbox-highlight')
    expect(highlight).toHaveStyle({ left: '6.2%', top: '51%', width: '40.8%' })
    expect(Number.parseFloat(highlight.style.height)).toBeCloseTo(7)

    await user.click(screen.getByRole('button', { name: '确认 FPG' }))
    expect(screen.getByRole('button', { name: /提交确认结果/ })).toBeEnabled()
    const unit = screen.getByRole('textbox', { name: '单位 FPG' })
    await user.clear(unit)
    await user.type(unit, 'mmol/L')
    expect(screen.getByRole('button', { name: '确认 FPG' })).toBeVisible()
    expect(screen.getByRole('button', { name: /提交确认结果/ })).toBeDisabled()
    expect(screen.getByText('单位已修改，请同步核对原参考区间。')).toBeVisible()

    await user.click(screen.getByRole('button', { name: '确认 FPG' }))
    await user.click(screen.getByRole('button', { name: /提交确认结果/ }))
    expect(await screen.findByText('提交前最后核对')).toBeInTheDocument()
    expect(await screen.findByText((_, element) => element?.textContent === '你修改了 1 项，明确排除 0 项。')).toBeInTheDocument()
    expect(screen.getByText('1', { selector: '.ocr-submit-summary strong' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /确认并提交/ }))

    expect(confirmReport).toHaveBeenCalledWith(reportId, {
      report_date: '2026-11-20',
      fields: [{
        field_id: field.field_id,
        name: '空腹血糖',
        value: 6.2,
        unit: 'mmol/L',
        reference_range: '3.9-6.1',
        exclude: false,
      }],
    })
  }, 20_000)

  it('明确排除行提交 null，不静默推断数值或单位', async () => {
    const user = userEvent.setup()
    const drafts = createOcrDrafts([field])
    let latest: OcrFieldDraft[] = drafts
    render(
      <OcrFieldTable
        fields={drafts}
        onChange={(id, patch) => {
          latest = latest.map((item) => item.field_id === id ? { ...item, ...patch } : item)
        }}
      />,
    )
    await user.click(screen.getByRole('checkbox', { name: '无法辨认，排除此行' }))
    expect(buildReportCorrections(latest)).toEqual([{
      field_id: field.field_id,
      name: '空腹血糖',
      value: null,
      unit: null,
      reference_range: null,
      exclude: true,
    }])
  })

  it('没有页坐标时明确显示原文位置未知', () => {
    render(<OcrFieldTable fields={createOcrDrafts([{ ...field, source_position: null, page: null, bbox: null }])} readOnly />)
    expect(screen.getByText('原文位置未知')).toBeVisible()
    expect(screen.getByRole('button', { name: /定位原文/ })).toBeDisabled()
  })

  it('30004 返回可操作的候选行，修正后解除标记并允许重新提交', async () => {
    const user = userEvent.setup()
    const ua: components['schemas']['ReportField'] = {
      ...field,
      field_id: '00000000-0000-4000-8000-000000000414',
      name: '尿酸', raw_name: 'UA', value: 360, unit: 'mg/dL', review_reasons: ['unit_mismatch'],
    }
    const ldl: components['schemas']['ReportField'] = {
      ...field,
      field_id: '00000000-0000-4000-8000-000000000415',
      name: '低密度脂蛋白胆固醇', raw_name: 'LDL-C', value: 3.2, unit: 'mmolL', review_reasons: ['unit_mismatch'],
    }
    vi.mocked(getReport).mockResolvedValue({ ...report, fields: [field, ua, ldl] })
    vi.mocked(confirmReport)
      .mockRejectedValueOnce(new BusinessError(
        30004,
        '确认项目有遗漏、重复或指标值无效',
        '00000000-0000-4000-8000-000000000416',
        {},
        422,
      ))
      .mockResolvedValue({ ...report, status: 'processing', confirmed: true })
    renderPage()

    const correctedUnit = await screen.findByRole('textbox', { name: '单位 FPG' })
    await user.clear(correctedUnit)
    await user.type(correctedUnit, 'mmol/L')
    for (const rawName of ['FPG', 'UA', 'LDL-C']) {
      await user.click(screen.getByRole('button', { name: `确认 ${rawName}` }))
    }
    await user.click(screen.getByRole('button', { name: /提交确认结果/ }))
    await user.click(screen.getByRole('button', { name: /确认并提交/ }))

    const alertTitle = await screen.findByText('提交未通过，请返回核对标记行')
    const alert = alertTitle.closest('.ant-alert')
    expect(alert).toHaveTextContent('UA')
    expect(alert).toHaveTextContent('LDL-C')
    expect(alert).not.toHaveTextContent('FPG')
    expect(alert).toHaveTextContent('后端未提供具体字段明细')
    expect(alert).toHaveTextContent('00000000-0000-4000-8000-000000000416')
    expect(screen.getByTestId(`ocr-field-${ua.field_id}`)).toHaveClass('ocr-row--submit-review')
    expect(screen.getByTestId(`ocr-field-${ldl.field_id}`)).toHaveClass('ocr-row--submit-review')
    expect(screen.getByTestId(`ocr-field-${field.field_id}`)).not.toHaveClass('ocr-row--submit-review')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    for (const rawName of ['UA', 'LDL-C']) {
      const unit = screen.getByRole('textbox', { name: `单位 ${rawName}` })
      await user.clear(unit)
      await user.type(unit, 'mmol/L')
      await user.click(screen.getByRole('button', { name: `确认 ${rawName}` }))
    }
    expect(screen.queryAllByText(/提交未通过，请按原件重点核对本行/)).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: /提交确认结果/ }))
    await user.click(screen.getByRole('button', { name: /确认并提交/ }))
    await waitFor(() => expect(confirmReport).toHaveBeenCalledTimes(2))
    expect(confirmReport).toHaveBeenLastCalledWith(reportId, expect.objectContaining({
      fields: expect.arrayContaining([
        expect.objectContaining({ field_id: ua.field_id, unit: 'mmol/L', exclude: false }),
        expect.objectContaining({ field_id: ldl.field_id, unit: 'mmol/L', exclude: false }),
      ]),
    }))
  }, 30_000)
})
