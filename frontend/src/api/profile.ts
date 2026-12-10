import type { components } from '@/types/api'
import { request } from './client'

export function getProfile(memberId: string) {
  return request<components['schemas']['HealthProfileResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/profile`,
    method: 'GET',
  })
}

export function createProfile(
  memberId: string,
  body: components['schemas']['ProfileWrite'],
) {
  return request<components['schemas']['HealthProfileResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/profile`,
    method: 'POST',
    data: body,
  })
}

export function updateProfile(
  memberId: string,
  body: components['schemas']['ProfilePatch'],
) {
  return request<components['schemas']['HealthProfileResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/profile`,
    method: 'PATCH',
    data: body,
  })
}

export function deleteProfile(memberId: string) {
  return request<components['schemas']['DeletedProfileResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/profile`,
    method: 'DELETE',
  })
}

export function exportHealth(memberId: string) {
  return request<components['schemas']['HealthExportResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/health-export`,
    method: 'GET',
  })
}
