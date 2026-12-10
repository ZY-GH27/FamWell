import { describe, expect, it } from 'vitest'
import { BusinessError } from '../../src/api/client'
import {
  buildTrendSeries,
  getEmergencyKey,
  getQualityIssues,
  getShanghaiWeek,
} from '../../src/features/monitoring/monitoringUtils'
import type { components } from '../../src/types/api'

type MetricPoint = components['schemas']['MetricPoint']

function point(overrides: Partial<MetricPoint>): MetricPoint {
  return {
    measured_at: '2026-11-29T08:00:00+08:00',
    value: 6.2,
    unit: 'mmol/L',
    source: 'manual',
    ...overrides,
  }
}

describe('FE-05 监测规则结果解析', () => {
  it('读取质量 issues，并同时识别成功与 422 错误中的急症字段', () => {
    const rejected = new BusinessError(
      50001,
      '原始值未通过质量检查',
      'request-quality',
      {
        issues: [
          { code: 'suspected_unit', message: '疑似 mg/dL，请核对原单位' },
          { code: 'impossible_value', message: '该数值不可能，未写入' },
        ],
        risk_alert: { risk_level: 'emergency' },
      },
      422,
    )
    expect(getQualityIssues(rejected).map((issue) => issue.code)).toEqual([
      'suspected_unit',
      'impossible_value',
    ])
    expect(getEmergencyKey(rejected, '422-test')).toMatch(/^422-test:/)
    expect(getEmergencyKey({ metric_id: 'metric-1', risk_level: 'emergency' }, 'saved')).toBe(
      'saved:metric-1',
    )
    expect(getEmergencyKey({ metric_id: 'metric-2', risk_alert: { risk_level: 'urgent' } })).toBeNull()
    expect(getEmergencyKey({ value: 999 })).toBeNull()
  })

  it('血糖条件与原单位分别拆组，不混算范围并保留模拟来源', () => {
    const groups = buildTrendSeries([
      point({ value: 5.8, glucose_context: 'fasting', metric_id: 'metric-fasting' }),
      point({ value: 9.1, glucose_context: 'post_meal', metric_id: 'metric-meal' }),
      point({ value: 104, unit: 'mg/dL', glucose_context: 'fasting', metric_id: 'metric-mg' }),
      point({
        value: 6.1,
        glucose_context: 'fasting',
        source: 'simulated_device',
        metric_id: 'metric-simulated',
      }),
    ])
    expect(groups).toHaveLength(3)
    const fasting = groups.find((group) => group.key === 'mmol/L::fasting')
    expect(fasting?.points.map((item) => item.value)).toEqual([5.8, 6.1])
    expect(fasting?.summary).toContain('范围 5.8–6.1 mmol/L')
    expect(fasting?.simulated).toBe(true)
    expect(groups.find((group) => group.unit === 'mg/dL')?.summary).toContain('104–104 mg/dL')
  })

  it('按上海自然日求周一，不受浏览器所在时区影响', () => {
    expect(getShanghaiWeek(new Date('2026-11-29T16:30:00Z'))).toBe('2026-11-30')
    expect(getShanghaiWeek(new Date('2026-11-29T15:30:00Z'))).toBe('2026-11-23')
    expect(getShanghaiWeek(new Date('2026-11-23T00:00:00+08:00'))).toBe('2026-11-23')
  })
})
