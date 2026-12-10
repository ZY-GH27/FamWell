import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getEmergencyInterruption } from '../../src/features/shared/emergency'
import type { components } from '../../src/types/api'

const familyId = '00000000-0000-4000-8000-000000000001'
const memberId = '00000000-0000-4000-8000-000000000002'
const firstMetricId = '00000000-0000-4000-8000-000000000009'

function fixture<T>(name: string): T {
  return JSON.parse(
    readFileSync(resolve(process.cwd(), '../docs/api/mock', name), 'utf8'),
  ) as T
}

describe('getEmergencyInterruption', () => {
  it('读取 Dashboard 整体 emergency 与人工复核标记', () => {
    const response =
      fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')
    response.data.risk_level = 'emergency'
    response.data.need_human_review = true

    expect(getEmergencyInterruption('dashboard', response.data)).toEqual({
      emergencyKey: `dashboard:${familyId}`,
      needHumanReview: true,
    })
    expect(response.data.risk_level).toBe('emergency')
  })

  it('读取 Dashboard 实际展示的最新监测 emergency', () => {
    const response =
      fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')
    response.data.latest_metrics[0]!.risk_level = 'emergency'

    expect(getEmergencyInterruption('dashboard', response.data)).toEqual({
      emergencyKey: `dashboard:${familyId}:${firstMetricId}`,
      needHumanReview: false,
    })
  })

  it('读取监测列表实际展示的 emergency', () => {
    const response =
      fixture<components['schemas']['MetricPageResponse']>('list_metrics.json')
    response.data.items[0]!.risk_level = 'emergency'

    expect(getEmergencyInterruption('metrics', response.data)).toEqual({
      emergencyKey: `metrics:${memberId}:${firstMetricId}`,
      needHumanReview: false,
    })
  })

  it('同一紧急记录标识稳定，新记录生成不同标识', () => {
    const first =
      fixture<components['schemas']['MetricPageResponse']>('list_metrics.json')
    first.data.items[0]!.risk_level = 'emergency'
    const repeated = structuredClone(first)
    const next = structuredClone(first)
    next.data.items[0]!.metric_id = '00000000-0000-4000-8000-000000000091'

    const firstKey = getEmergencyInterruption('metrics', first.data)?.emergencyKey
    expect(getEmergencyInterruption('metrics', repeated.data)?.emergencyKey).toBe(
      firstKey,
    )
    expect(getEmergencyInterruption('metrics', next.data)?.emergencyKey).not.toBe(
      firstKey,
    )
  })

  it('读取周报 emergency 与人工复核标记', () => {
    const response = fixture<components['schemas']['WeeklyReportResponse']>(
      'get_weekly_report.json',
    )
    response.data.risk_level = 'emergency'
    response.data.need_human_review = true

    expect(getEmergencyInterruption('weekly', response.data)).toEqual({
      emergencyKey: `weekly:${memberId}:2026-11-23`,
      needHumanReview: true,
    })
  })

  it('非紧急 Dashboard 不触发中断', () => {
    const response =
      fixture<components['schemas']['DashboardResponse']>('get_dashboard.json')

    expect(getEmergencyInterruption('dashboard', response.data)).toBeNull()
  })

  it('Agent emergency 继续由原结果卡处理', () => {
    const response = fixture<components['schemas']['AgentTaskResponse']>(
      'get_agent_task.emergency.json',
    )

    expect(getEmergencyInterruption('agentTask', response.data)).toBeNull()
  })
})
