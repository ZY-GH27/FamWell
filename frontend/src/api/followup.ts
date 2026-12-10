import type { components, operations } from '@/types/api'
import { request } from './client'

export function createFollowUp(body: components['schemas']['FollowUpCreateRequest']) {
  return request<components['schemas']['FollowUp']>({
    url: '/follow-ups',
    method: 'POST',
    data: body,
  })
}

export function getFollowUps(
  params?: operations['list_follow_ups']['parameters']['query'],
) {
  return request<components['schemas']['FollowUpPage']>({
    url: '/follow-ups',
    method: 'GET',
    params,
  })
}

export function updateFollowUp(
  id: string,
  body: components['schemas']['FollowUpPatchRequest'],
) {
  return request<components['schemas']['FollowUp']>({
    url: `/follow-ups/${encodeURIComponent(id)}`,
    method: 'PATCH',
    data: body,
  })
}

export function getWeeklyReport(
  params: operations['get_weekly_report']['parameters']['query'],
) {
  return request<components['schemas']['WeeklyReport']>({
    url: '/reports/weekly',
    method: 'GET',
    params,
  })
}

export function createVisitPackage(
  body: components['schemas']['VisitPackageCreateRequest'],
) {
  return request<components['schemas']['VisitPackage']>({
    url: '/visit-packages',
    method: 'POST',
    data: body,
  })
}

export function getVisitPackage(id: string) {
  return request<components['schemas']['VisitPackage']>({
    url: `/visit-packages/${encodeURIComponent(id)}`,
    method: 'GET',
  })
}

export function downloadVisitPackage(id: string, download: boolean) {
  return request<Blob>({
    url: `/visit-packages/${encodeURIComponent(id)}/download`,
    method: 'GET',
    params: { download },
    responseType: 'blob',
    headers: { Accept: 'application/pdf' },
  })
}

export type ChronicPlanCreateRequest =
  operations['create_chronic_plan']['requestBody']['content']['application/json']
export type MonitoringScheduleCreateRequest =
  operations['create_monitoring_schedule']['requestBody']['content']['application/json']

export interface ChronicPlanPage {
  items: components['schemas']['ChronicPlan'][]
  page: number
  page_size: number
  total: number
}

export interface MonitoringCalendarPage {
  items: components['schemas']['MonitoringSchedule'][]
  page: number
  page_size: number
  total: number
}

export function listChronicPlans(
  params: operations['list_chronic_plans']['parameters']['query'],
) {
  return request<ChronicPlanPage>({ url: '/chronic-plans', method: 'GET', params })
}

export function createChronicPlan(body: ChronicPlanCreateRequest) {
  return request<components['schemas']['ChronicPlan']>({
    url: '/chronic-plans',
    method: 'POST',
    data: body,
  })
}

export function getMonitoringCalendar(
  params: operations['get_monitoring_calendar']['parameters']['query'],
) {
  return request<MonitoringCalendarPage>({
    url: '/monitoring-calendar',
    method: 'GET',
    params,
  })
}

export function createMonitoringSchedule(body: MonitoringScheduleCreateRequest) {
  return request<components['schemas']['MonitoringSchedule']>({
    url: '/monitoring-schedules',
    method: 'POST',
    data: body,
  })
}

export function getFollowUpSummary(id: string) {
  return request<components['schemas']['FollowUpQuestionnaireResult']>({
    url: `/follow-ups/${encodeURIComponent(id)}/questionnaire`,
    method: 'GET',
  })
}

export function completeFollowUpQuestionnaire(
  id: string,
  answers: components['schemas']['FollowUpAnswers'],
) {
  return request<components['schemas']['FollowUpQuestionnaireResult']>({
    url: `/follow-ups/${encodeURIComponent(id)}/questionnaire`,
    method: 'POST',
    data: { answers },
  })
}

export interface CaregiverNotificationPage {
  items: components['schemas']['CaregiverNotification'][]
  page: number
  page_size: number
  total: number
}

export type CaregiverNotificationCreateRequest =
  operations['create_caregiver_notification']['requestBody']['content']['application/json']

export function listCaregiverNotifications(
  params: operations['list_caregiver_notifications']['parameters']['query'],
) {
  return request<CaregiverNotificationPage>({
    url: '/caregiver-notifications',
    method: 'GET',
    params,
  })
}

export function createCaregiverNotification(body: CaregiverNotificationCreateRequest) {
  return request<{
    items: components['schemas']['CaregiverNotification'][]
    recipient_count: number
  }>({ url: '/caregiver-notifications', method: 'POST', data: body })
}

export function retryCaregiverNotification(id: string) {
  return request<components['schemas']['CaregiverNotification']>({
    url: `/caregiver-notifications/${encodeURIComponent(id)}/retry`,
    method: 'POST',
  })
}
