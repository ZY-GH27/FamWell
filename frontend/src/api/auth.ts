import type { components } from '@/types/api'
import { request } from './client'

export function login(body: components['schemas']['LoginRequest']) {
  return request<components['schemas']['TokenPairResponse']['data']>({
    url: '/auth/login',
    method: 'POST',
    data: body,
  })
}

export function refreshSession(body: components['schemas']['RefreshRequest']) {
  return request<components['schemas']['TokenPairResponse']['data']>({
    url: '/auth/refresh',
    method: 'POST',
    data: body,
  })
}

export function getMe() {
  return request<components['schemas']['CurrentUserResponse']['data']>({
    url: '/me',
    method: 'GET',
  })
}
