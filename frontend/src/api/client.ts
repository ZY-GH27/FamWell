import axios, {
  type AxiosRequestConfig,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { API_BASE_URL, DEFAULT_TIMEOUT } from '@/config/api'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { getErrorMessage } from '@/utils/errorCodes'

type ContractError = components['schemas']['Error10001']
type TokenPair = components['schemas']['TokenPair']

type ApiEnvelope = {
  code: number
  message: string
  data?: unknown
  details?: ContractError['details'] | components['schemas']['ValidationDetails']
  request_id?: ContractError['request_id']
}

type RetryableRequestConfig = InternalAxiosRequestConfig & { _retry?: boolean }

let refreshPromise: Promise<string> | null = null

export class BusinessError extends Error {
  public readonly request_id?: string
  public readonly requestId?: string
  public readonly status?: number

  constructor(
    public readonly code: number,
    message: string,
    requestId?: string,
    public readonly details?: unknown,
    public readonly httpStatus?: number,
  ) {
    super(message)
    this.name = 'BusinessError'
    this.request_id = requestId
    this.requestId = requestId
    this.status = httpStatus
  }
}

function isEnvelope(value: unknown): value is ApiEnvelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    'code' in value &&
    typeof value.code === 'number' &&
    'message' in value &&
    typeof value.message === 'string'
  )
}

export function createBusinessError(
  payload: unknown,
  httpStatus?: number,
  headerRequestId?: string,
): BusinessError | undefined {
  if (!isEnvelope(payload) || payload.code === 0) return undefined
  return new BusinessError(
    payload.code,
    payload.message || getErrorMessage(payload.code),
    payload.request_id ?? headerRequestId,
    payload.details,
    httpStatus,
  )
}

export function handleBusinessError(error: BusinessError): void {
  if (error.httpStatus !== 401) return
  useSessionStore.getState().clearSession()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('famwell:auth-expired'))
  }
}

export const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
  withCredentials: true,
  headers: { Accept: 'application/json' },
})

// 刷新请求走独立实例，避免失效的 refresh token 再次触发业务拦截器。
export const refreshClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: DEFAULT_TIMEOUT,
  withCredentials: true,
  headers: { Accept: 'application/json' },
})

apiClient.interceptors.request.use((config) => {
  const token = useSessionStore.getState().accessToken
  const isAnonymousAuth = config.url === '/auth/login' || config.url === '/auth/refresh'
  if (token && !isAnonymousAuth) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

function refreshAccessToken(): Promise<string> {
  if (refreshPromise) return refreshPromise
  const refreshToken = useSessionStore.getState().refreshToken
  if (!refreshToken) return Promise.reject(new BusinessError(20001, '请先登录'))

  refreshPromise = refreshClient
    .post<ApiEnvelope>('/auth/refresh', { refresh_token: refreshToken })
    .then((response) => {
      const payload = response.data
      const businessError = createBusinessError(
        payload,
        response.status,
        response.headers['x-request-id'] as string | undefined,
      )
      if (businessError) throw businessError
      const tokens = payload.data as TokenPair | undefined
      if (!tokens?.access_token || !tokens.refresh_token) {
        throw new BusinessError(20004, '会话刷新失败，请重新登录', undefined, {}, 401)
      }
      useSessionStore.getState().setTokens(tokens.access_token, tokens.refresh_token)
      return tokens.access_token
    })
    .finally(() => {
      refreshPromise = null
    })
  return refreshPromise
}

apiClient.interceptors.response.use(
  (response: AxiosResponse<unknown>) => {
    const payload = response.data
    if (!isEnvelope(payload)) return response
    const error = createBusinessError(
      payload,
      response.status,
      response.headers['x-request-id'] as string | undefined,
    )
    if (error) {
      handleBusinessError(error)
      throw error
    }
    response.data = payload.data
    return response
  },
  async (error: unknown) => {
    if (!axios.isAxiosError(error)) return Promise.reject(error)

    const businessError = createBusinessError(
      error.response?.data,
      error.response?.status,
      error.response?.headers['x-request-id'] as string | undefined,
    )
    const config = error.config as RetryableRequestConfig | undefined

    if (businessError?.httpStatus === 401 && config && !config._retry) {
      const hasRefreshToken = Boolean(useSessionStore.getState().refreshToken)
      if (hasRefreshToken && config.url !== '/auth/login') {
        config._retry = true
        let accessToken: string
        try {
          accessToken = await refreshAccessToken()
        } catch {
          // 仅刷新失败代表会话失效；重放后的业务 403 必须交还原页面处理。
          const expired = new BusinessError(
            20004,
            '登录状态已失效，请重新登录',
            businessError.requestId,
            {},
            401,
          )
          handleBusinessError(expired)
          return Promise.reject(expired)
        }
        config.headers.set('Authorization', `Bearer ${accessToken}`)
        return apiClient.request(config)
      }
    }

    if (businessError) {
      handleBusinessError(businessError)
      return Promise.reject(businessError)
    }
    return Promise.reject(error)
  },
)

export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.request<unknown>(config)
  return response.data as T
}

export function isAuthError(error: unknown): error is BusinessError {
  return error instanceof BusinessError && error.code >= 20_000 && error.code < 30_000
}
