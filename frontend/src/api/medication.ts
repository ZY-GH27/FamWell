import type { components, operations } from '@/types/api'
import { AGENT_TIMEOUT, UPLOAD_TIMEOUT } from '@/config/api'
import { request } from './client'

export type Medication = components['schemas']['Medication']
export type MedicationDraft = components['schemas']['MedicationDraftPatch']
export type MedicationPlan = components['schemas']['MedicationPlan']
export type MedicationScreening = components['schemas']['MedicationScreening']
export type DrugCandidate = components['schemas']['DrugCandidate']
export type MedicationAdherence = components['schemas']['Adherence']
export type MedicationReminder = components['schemas']['MedicationReminder']

export interface MedicationCandidatePage {
  items: DrugCandidate[]
  page: number
  page_size: number
  total: number
}

export interface MedicationReminderPage {
  items: MedicationReminder[]
  page: number
  page_size: number
  total: number
}

export function searchMedicationCandidates(
  body: components['schemas']['DrugSearch'],
  params?: operations['normalize_medication_drug']['parameters']['query'],
) {
  return request<MedicationCandidatePage>({
    url: '/medications/drug-candidates',
    method: 'POST',
    data: body,
    params,
  })
}

export function createMedication(body: components['schemas']['MedicationCreateRequest']) {
  return request<Medication>({
    url: '/medications',
    method: 'POST',
    data: body,
  })
}

export function listMedications(
  params: operations['list_medications']['parameters']['query'],
) {
  return request<components['schemas']['MedicationPageResponse']['data']>({
    url: '/medications',
    method: 'GET',
    params,
  })
}

export function updateMedicationDraft(orderId: string, body: MedicationDraft) {
  return request<Medication>({
    url: `/medication-orders/${encodeURIComponent(orderId)}`,
    method: 'PATCH',
    data: body,
  })
}

export function screenMedicationOrder(orderId: string) {
  return request<MedicationScreening>({
    url: `/medication-orders/${encodeURIComponent(orderId)}/screening`,
    method: 'POST',
  })
}

export function confirmMedicationOrder(
  orderId: string,
  body: components['schemas']['OrderConfirmRequest'],
) {
  return request<Medication>({
    url: `/medication-orders/${encodeURIComponent(orderId)}/confirm`,
    method: 'POST',
    data: body,
  })
}

export function uploadPrescriptionPhoto(orderId: string, file: File) {
  const data = new FormData()
  data.append('file', file)
  return request<Medication>({
    url: `/medication-orders/${encodeURIComponent(orderId)}/photo`,
    method: 'POST',
    data,
    timeout: UPLOAD_TIMEOUT,
  })
}

export function getMedicationPlans(
  memberId: string,
  params?: operations['list_medication_plans']['parameters']['query'],
) {
  return request<components['schemas']['MedicationPlanPageResponse']['data']>({
    url: `/medication-plans/${encodeURIComponent(memberId)}`,
    method: 'GET',
    params,
  })
}

export function createMedicationCheckin(body: components['schemas']['CheckinRequest']) {
  return request<components['schemas']['CheckinResponse']['data']>({
    url: '/medication-checkins',
    method: 'POST',
    data: body,
  })
}

export function getMedicationAdherence(
  params: operations['get_medication_adherence']['parameters']['query'],
) {
  return request<MedicationAdherence>({
    url: '/medication-adherence',
    method: 'GET',
    params,
  })
}

export function getMedicationNotifications(
  params: operations['list_medication_notifications']['parameters']['query'],
) {
  return request<MedicationReminderPage>({
    url: '/medication-notifications',
    method: 'GET',
    params,
  })
}

export function explainMedicationScreening(orderId: string, question?: string) {
  return request<components['schemas']['AgentResult']>({
    url: `/medication-orders/${encodeURIComponent(orderId)}/safety-explanation`,
    method: 'POST',
    data: question?.trim() ? { question: question.trim() } : {},
    timeout: AGENT_TIMEOUT,
  })
}
