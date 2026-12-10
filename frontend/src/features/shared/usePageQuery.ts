import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { getAgentTask, getAgentTaskTrace } from '@/api/agent'
import { BusinessError } from '@/api/client'
import { getFamily, getFamilyDashboard, listMembers } from '@/api/family'
import { getFollowUps, getVisitPackage, getWeeklyReport } from '@/api/followup'
import {
  getMedicationAdherence,
  getMedicationPlans,
  listMedications,
} from '@/api/medication'
import { getMetricTrends, listMetrics } from '@/api/metric'
import { getReport, listReports } from '@/api/report'
import type { PageQueryKey } from '@/app/pageDefinitions'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'

export type PageData =
  | components['schemas']['Dashboard']
  | components['schemas']['Family']
  | components['schemas']['MemberPage']
  | components['schemas']['ReportSummaryPage']
  | components['schemas']['Report']
  | components['schemas']['MedicationPage']
  | components['schemas']['MedicationPlanPage']
  | components['schemas']['Adherence']
  | components['schemas']['MetricPage']
  | components['schemas']['MetricTrend']
  | components['schemas']['FollowUpPage']
  | components['schemas']['WeeklyReport']
  | components['schemas']['VisitPackage']
  | components['schemas']['AgentTask']
  | components['schemas']['Trace']

function recentWindow() {
  const to = new Date()
  const from = new Date(to.getTime() - 7 * 24 * 60 * 60 * 1000)
  return { from: from.toISOString(), to: to.toISOString() }
}

function shanghaiMonday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? ''
  const date = new Date(
    `${value('year')}-${value('month')}-${value('day')}T00:00:00+08:00`,
  )
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
  }).format(date)
  const offset =
    weekday === 'Sun' ? 6 : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(weekday)
  date.setUTCDate(date.getUTCDate() - Math.max(0, offset))
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
}

export function usePageQuery(queryKey?: PageQueryKey) {
  const queryClient = useQueryClient()
  const params = useParams()
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const memberId = useSessionStore((state) => state.currentMemberId)
  const storedReportId = useSessionStore((state) => state.currentReportId)
  const storedTaskId = useSessionStore((state) => state.currentAgentTaskId)
  const packageId = useSessionStore((state) => state.currentVisitPackageId)
  const reportId = params.report_id ?? storedReportId
  const taskId = params.task_id ?? storedTaskId
  const week = shanghaiMonday()

  const familyQueries: PageQueryKey[] = ['dashboard', 'family', 'members']
  const memberQueries: PageQueryKey[] = [
    'reports',
    'medications',
    'medicationPlans',
    'adherence',
    'metrics',
    'trends',
    'followUps',
    'weekly',
  ]
  const enabled = queryKey
    ? familyQueries.includes(queryKey)
      ? Boolean(familyId)
      : memberQueries.includes(queryKey)
        ? Boolean(memberId)
        : queryKey === 'report'
          ? Boolean(reportId)
          : queryKey === 'visitPackage'
            ? Boolean(packageId)
            : Boolean(taskId)
    : false

  const sharedResource = Boolean(
    queryKey && (queryKey === 'report' || memberQueries.includes(queryKey)),
  )
  const query = useQuery<PageData>({
    queryKey: [
      'contract-page',
      queryKey,
      familyId,
      memberId,
      reportId,
      taskId,
      packageId,
      week,
    ],
    enabled,
    // 共享记录每次重新进入都向服务端复核，不能沿用撤销前的 30 秒新鲜缓存。
    staleTime: queryKey === 'dashboard' || sharedResource ? 0 : 30_000,
    refetchOnMount: sharedResource ? 'always' : true,
    queryFn: async (): Promise<PageData> => {
      if (!queryKey) throw new Error('页面未配置数据查询')
      if (queryKey === 'dashboard') return getFamilyDashboard(familyId!)
      if (queryKey === 'family') return getFamily(familyId!)
      if (queryKey === 'members') return listMembers(familyId!)
      if (queryKey === 'reports') return listReports({ member_id: memberId! })
      if (queryKey === 'report') return getReport(reportId!)
      if (queryKey === 'medications') return listMedications({ member_id: memberId! })
      if (queryKey === 'medicationPlans') return getMedicationPlans(memberId!)
      if (queryKey === 'adherence') {
        return getMedicationAdherence({ member_id: memberId!, ...recentWindow() })
      }
      if (queryKey === 'metrics') {
        return listMetrics({ member_id: memberId!, type: 'heart_rate' })
      }
      if (queryKey === 'trends') {
        return getMetricTrends({
          member_id: memberId!,
          type: 'heart_rate',
          ...recentWindow(),
        })
      }
      if (queryKey === 'followUps') return getFollowUps({ member_id: memberId! })
      if (queryKey === 'weekly') return getWeeklyReport({ member_id: memberId!, week })
      if (queryKey === 'visitPackage') return getVisitPackage(packageId!)
      if (queryKey === 'agentTask') return getAgentTask(taskId!)
      return getAgentTaskTrace(taskId!)
    },
  })
  const permissionDenied =
    query.error instanceof BusinessError && query.error.httpStatus === 403

  useEffect(() => {
    if (!permissionDenied) return
    // 当前错误查询保留给页面显示；其余共享列表、详情和档案缓存立即失效。
    queryClient.removeQueries({ queryKey: ['contract-page'], type: 'inactive' })
    queryClient.removeQueries({ queryKey: ['health'], type: 'inactive' })
    return () => {
      // 离开当前无权限页后，该活动查询变为非活动，再清除其携带的旧 data。
      queryClient.removeQueries({ queryKey: ['contract-page', queryKey], type: 'inactive' })
    }
  }, [permissionDenied, queryClient, queryKey])

  return query
}
