import type { components } from '@/types/api'
import { request } from './client'

export function getHealth() {
  return request<components['schemas']['HealthResponse']['data']>({
    url: '/health',
    method: 'GET',
  })
}

export function getReadiness() {
  return request<components['schemas']['ReadinessResponse']['data']>({
    url: '/health/ready',
    method: 'GET',
  })
}
