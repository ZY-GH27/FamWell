import { CheckOutlined, EnvironmentOutlined, WarningOutlined } from '@ant-design/icons'
import { Button, Checkbox, Input, InputNumber, Tag, Tooltip } from 'antd'
import type { OcrFieldDraft, ReportField } from './ocrFieldUtils'

const reviewReasonLabels: Record<ReportField['review_reasons'][number], string> = {
  low_confidence: '识别置信度偏低',
  confidence_unknown: '识别置信度未知',
  missing_unit: '缺少单位',
  unit_mismatch: '单位可能不匹配',
  invalid_value: '数值无法辨认',
  missing_reference_range: '缺少参考区间',
  invalid_reference_range: '参考区间无法辨认',
  unknown_indicator: '指标尚未标准化',
}

const flagLabels: Record<ReportField['flag'], string> = {
  high: '高于参考范围',
  low: '低于参考范围',
  normal: '在参考范围内',
  unknown: '标记未知',
}

function displayConfidence(value: number | null): string {
  return value === null ? '未知' : `${Math.round(value * 100)}%`
}

interface OcrFieldTableProps {
  fields: OcrFieldDraft[]
  activeFieldId?: string | null
  readOnly?: boolean
  /** 30004 后按既有质量提示优先核对，不代表后端返回了具体错误字段。 */
  submissionReviewIds?: string[]
  onChange?: (id: string, patch: Partial<OcrFieldDraft>) => void
  onLocate?: (field: OcrFieldDraft) => void
}

export function OcrFieldTable({
  fields,
  activeFieldId,
  readOnly = false,
  submissionReviewIds = [],
  onChange,
  onLocate,
}: OcrFieldTableProps) {
  const update = (id: string, patch: Partial<OcrFieldDraft>) => onChange?.(id, patch)
  const submissionReviewSet = new Set(submissionReviewIds)
  return (
    <div className="ocr-table-wrap" tabIndex={0} role="region" aria-label="OCR 结构化指标确认表，可横向滚动">
      <table className="ocr-table">
        <caption className="sr-only">OCR 结构化指标确认表</caption>
        <thead>
          <tr>
            <th scope="col">原文 / 指标名</th>
            <th scope="col">结果</th>
            <th scope="col">单位</th>
            <th scope="col">参考区间</th>
            <th scope="col">标记 / 置信度</th>
            <th scope="col">核对操作</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => {
            const unitChanged = field.original.unit && field.unit !== field.original.unit
            const valid = field.exclude || (field.name.trim() && field.value !== null && Boolean(field.unit?.trim()))
            const submissionReview = submissionReviewSet.has(field.field_id)
            return (
              <tr
                key={field.field_id}
                id={`ocr-row-${field.field_id}`}
                className={`${field.needs_review ? 'ocr-row--review' : ''}${activeFieldId === field.field_id ? ' ocr-row--active' : ''}${submissionReview ? ' ocr-row--submit-review' : ''}`}
                data-testid={`ocr-field-${field.field_id}`}
              >
                <td>
                  <div className="ocr-name-cell">
                    <span className="ocr-raw-name">原文：{field.raw_name}</span>
                    {readOnly ? <strong>{field.name}</strong> : (
                      <Input
                        aria-label={`指标名 ${field.raw_name}`}
                        value={field.name}
                        disabled={field.exclude}
                        onChange={(event) => update(field.field_id, { name: event.target.value, confirmed: false })}
                      />
                    )}
                    {field.needs_review ? (
                      <Tooltip title={field.review_reasons.map((reason) => reviewReasonLabels[reason]).join('；')}>
                        <span className="ocr-review-label"><WarningOutlined />请核对</span>
                      </Tooltip>
                    ) : null}
                    {submissionReview && !readOnly ? (
                      <small className="ocr-submit-review">提交未通过，请按原件重点核对本行；可修正或明确排除。</small>
                    ) : null}
                  </div>
                </td>
                <td>
                  {readOnly ? <strong>{field.value ?? '未知'}</strong> : (
                    <InputNumber
                      aria-label={`结果 ${field.raw_name}`}
                      value={field.value}
                      disabled={field.exclude}
                      controls={false}
                      onChange={(value) => update(field.field_id, { value, confirmed: false })}
                    />
                  )}
                </td>
                <td>
                  {readOnly ? field.unit ?? '未知' : (
                    <Input
                      aria-label={`单位 ${field.raw_name}`}
                      value={field.unit ?? ''}
                      disabled={field.exclude}
                      placeholder="未知"
                      onChange={(event) => update(field.field_id, { unit: event.target.value || null, confirmed: false })}
                    />
                  )}
                  {unitChanged && !field.exclude ? <small className="ocr-unit-warning">单位已修改，请同步核对原参考区间。</small> : null}
                </td>
                <td>
                  {readOnly ? field.reference_range ?? '未知' : (
                    <Input
                      aria-label={`参考区间 ${field.raw_name}`}
                      value={field.reference_range ?? ''}
                      disabled={field.exclude}
                      placeholder="原文未知"
                      onChange={(event) => update(field.field_id, { reference_range: event.target.value || null, confirmed: false })}
                    />
                  )}
                </td>
                <td>
                  <Tag color={field.flag === 'high' || field.flag === 'low' ? 'warning' : undefined}>{flagLabels[field.flag]}</Tag>
                  <span className="ocr-confidence">置信度 {displayConfidence(field.confidence)}</span>
                </td>
                <td>
                  <div className="ocr-row-actions">
                    <Button
                      size="small"
                      icon={<EnvironmentOutlined />}
                      onClick={() => onLocate?.(field)}
                      disabled={!field.source_position && !field.page}
                    >
                      定位原文
                    </Button>
                    {!field.source_position && !field.page ? <small>原文位置未知</small> : null}
                    {!readOnly ? (
                      <>
                        <Checkbox
                          checked={field.exclude}
                          onChange={(event) => update(field.field_id, {
                            exclude: event.target.checked,
                            value: event.target.checked ? null : field.original.value,
                            unit: event.target.checked ? null : field.original.unit,
                            confirmed: false,
                          })}
                        >
                          无法辨认，排除此行
                        </Checkbox>
                        <Button
                          size="small"
                          type={field.confirmed ? 'default' : 'primary'}
                          icon={<CheckOutlined />}
                          disabled={!valid}
                          aria-label={`${field.confirmed ? '已确认' : '确认'} ${field.raw_name}`}
                          onClick={() => update(field.field_id, { confirmed: true })}
                        >
                          {field.confirmed ? '已确认' : '确认本行'}
                        </Button>
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
