import type { PageQueryKey } from '@/app/pageDefinitions'
import type { components } from '@/types/api'
import type { PageData } from './usePageQuery'

interface EmergencyInterruptionState {
  emergencyKey: string
  needHumanReview: boolean
}

/** 只读取后端规则与契约标识，不根据数值、时间或人工复核状态重新分级。 */
export function getEmergencyInterruption(
  query: PageQueryKey,
  data: PageData,
): EmergencyInterruptionState | null {
  if (query === 'dashboard') {
    const dashboard = data as components['schemas']['Dashboard']
    const emergencyMetrics = dashboard.latest_metrics.filter(
      (metric) => metric.risk_level === 'emergency',
    )
    const emergencyAlerts = dashboard.risk_alerts.filter(
      (alert) => alert.risk_level === 'emergency',
    )
    if (
      dashboard.risk_level !== 'emergency' &&
      emergencyMetrics.length === 0 &&
      emergencyAlerts.length === 0
    ) {
      return null
    }
    return {
      emergencyKey: [
        'dashboard',
        dashboard.family_id,
        ...emergencyMetrics.map((metric) => metric.metric_id).sort(),
        ...emergencyAlerts.map((alert) => alert.alert_id).sort(),
      ].join(':'),
      needHumanReview:
        dashboard.need_human_review ||
        dashboard.latest_metrics.some((metric) => metric.need_human_review) ||
        emergencyAlerts.some((alert) => alert.need_human_review),
    }
  }

  if (query === 'metrics') {
    const metrics = data as components['schemas']['MetricPage']
    const emergencyMetrics = metrics.items.filter(
      (metric) => metric.risk_level === 'emergency',
    )
    if (emergencyMetrics.length === 0) return null
    return {
      emergencyKey: `metrics:${emergencyMetrics
        .map((metric) => `${metric.member_id}:${metric.metric_id}`)
        .sort()
        .join('|')}`,
      needHumanReview: metrics.items.some((metric) => metric.need_human_review),
    }
  }

  if (query === 'weekly') {
    const weekly = data as components['schemas']['WeeklyReport']
    if (weekly.risk_level !== 'emergency') return null
    return {
      emergencyKey: `weekly:${weekly.member_id}:${weekly.week}`,
      needHumanReview: weekly.need_human_review,
    }
  }

  return null
}
