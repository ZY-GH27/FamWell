import type { components } from '@/types/api'

export type ReportField = components['schemas']['ReportField']
export type ReportCorrection = components['schemas']['ReportCorrection']

export interface OcrFieldDraft extends ReportField {
  original: ReportField
  confirmed: boolean
  exclude: boolean
}

export function createOcrDrafts(fields: ReportField[]): OcrFieldDraft[] {
  return fields.map((field) => ({ ...field, original: field, confirmed: false, exclude: false }))
}

export function isFieldModified(field: OcrFieldDraft): boolean {
  if (field.exclude) return true
  return (
    field.name !== field.original.name ||
    field.value !== field.original.value ||
    field.unit !== field.original.unit ||
    field.reference_range !== field.original.reference_range
  )
}

export function countModifiedFields(fields: OcrFieldDraft[]): number {
  return fields.filter(isFieldModified).length
}

export function buildReportCorrections(fields: OcrFieldDraft[]): ReportCorrection[] {
  return fields.map((field) => ({
    field_id: field.field_id,
    name: field.name,
    value: field.exclude ? null : field.value,
    unit: field.exclude ? null : field.unit,
    reference_range: field.exclude ? null : field.reference_range,
    exclude: field.exclude,
  }))
}

const confirmationReviewReasons = new Set([
  'unit_mismatch',
  'invalid_value',
  'missing_unit',
  'unknown_indicator',
])

/**
 * 30004 的 details 按契约为空，不能声称后端指出了具体行。
 * 仅根据仍未消除的 OCR 质量标记给出前端优先核对顺序。
 */
export function getConfirmationReviewFieldIds(fields: OcrFieldDraft[]): string[] {
  const relevant = fields.filter((field) =>
    !field.exclude && field.review_reasons.some((reason) => confirmationReviewReasons.has(reason)),
  )
  const unresolved = relevant.filter((field) => field.review_reasons.some((reason) => {
    if (reason === 'unit_mismatch') return field.unit === field.original.unit
    if (reason === 'invalid_value') return field.value === field.original.value
    if (reason === 'missing_unit') return !field.unit?.trim()
    if (reason === 'unknown_indicator') return field.name === field.original.name
    return false
  }))
  return (unresolved.length ? unresolved : relevant).map((field) => field.field_id)
}
