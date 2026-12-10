import { describe, expect, it } from 'vitest'
import { formatDate, formatDateTime } from '../../src/utils/time'

describe('时间展示', () => {
  it('ISO 时间按 Asia/Shanghai 展示', () => {
    expect(formatDateTime('2026-01-01T00:00:00Z')).toBe('2026-01-01 08:00')
    expect(formatDate('2026-01-01T00:00:00Z')).toBe('2026-01-01')
  })

  it('缺失或非法值不编造时间', () => {
    expect(formatDateTime(null)).toBe('—')
    expect(formatDate('not-a-date')).toBe('日期格式待核对')
  })
})
