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
