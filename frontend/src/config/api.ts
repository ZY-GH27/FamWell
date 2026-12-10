export const DEFAULT_API_BASE_URL = 'http://localhost:8000'
export const DEFAULT_TIMEOUT = 30_000
export const UPLOAD_TIMEOUT = 120_000
export const AGENT_TIMEOUT = 60_000

export function normalizeApiBaseUrl(value?: string): string {
  const base = (value?.trim() || DEFAULT_API_BASE_URL).replace(/\/+$/, '')
  return base.endsWith('/api/v1') ? base : `${base}/api/v1`
}

export const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL)
export const USE_MOCK = import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === 'true'
