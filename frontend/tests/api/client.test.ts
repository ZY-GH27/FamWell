import {
  AxiosError,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  apiClient,
  BusinessError,
  createBusinessError,
  isAuthError,
  refreshClient,
  request,
} from '../../src/api/client'
import { AGENT_TIMEOUT, DEFAULT_TIMEOUT, UPLOAD_TIMEOUT } from '../../src/config/api'
import { useSessionStore } from '../../src/stores/session'
import { ERROR_CODES } from '../../src/utils/errorCodes'
import { toErrorViewModel } from '../../src/utils/errors'

const defaultAdapter = apiClient.defaults.adapter
const defaultRefreshAdapter = refreshClient.defaults.adapter

function adapterResponse(
  config: InternalAxiosRequestConfig,
  data: unknown,
  status = 200,
): AxiosResponse {
  return {
    data,
    status,
    statusText: status === 200 ? 'OK' : 'ERROR',
    headers: { 'x-request-id': 'req-header-001' },
    config,
  }
}

function rejectAdapter(
  config: InternalAxiosRequestConfig,
  data: unknown,
  status: number,
): Promise<never> {
  const response = adapterResponse(config, data, status)
  return Promise.reject(
    new AxiosError(`Request failed with status code ${status}`, String(status), config, {}, response),
  )
}

beforeEach(() => {
  useSessionStore.getState().clearSession()
})

afterEach(() => {
  apiClient.defaults.adapter = defaultAdapter
  refreshClient.defaults.adapter = defaultRefreshAdapter
})

describe('请求配置与统一解包', () => {
  it('使用 30 秒默认超时，上传与 Agent 使用独立长超时', () => {
    expect(DEFAULT_TIMEOUT).toBe(30_000)
    expect(UPLOAD_TIMEOUT).toBe(120_000)
    expect(AGENT_TIMEOUT).toBe(60_000)
    expect(apiClient.defaults.timeout).toBe(30_000)
  })

  it('自动附带内存 token 并解包 data', async () => {
    useSessionStore.getState().setTokens('synthetic-access-token', 'synthetic-refresh-token')
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) =>
      adapterResponse(config, {
        code: 0,
        message: 'ok',
        data: { display_name: '合成用户' },
        request_id: 'req-success-001',
      }),
    )
    apiClient.defaults.adapter = adapter

    await expect(request<{ display_name: string }>({ url: '/me', method: 'GET' })).resolves.toEqual({
      display_name: '合成用户',
    })
    expect(adapter).toHaveBeenCalledOnce()
    expect(adapter.mock.calls[0][0].headers.get('Authorization')).toBe('Bearer synthetic-access-token')
  })
})

describe('令牌刷新', () => {
  it('业务请求 401 时单次刷新并以新 access token 重放原请求', async () => {
    useSessionStore.getState().setTokens('expired-access', 'valid-refresh')
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (config.headers.get('Authorization') === 'Bearer fresh-access') {
        return adapterResponse(config, {
          code: 0,
          message: 'ok',
          data: { display_name: '合成用户' },
          request_id: 'req-retried',
        })
      }
      return rejectAdapter(config, {
        code: 20001,
        message: '需要登录或凭据已失效',
        details: {},
        request_id: 'req-expired',
      }, 401)
    })
    apiClient.defaults.adapter = adapter
    refreshClient.defaults.adapter = async (config) => adapterResponse(config, {
      code: 0,
      message: 'ok',
      data: { access_token: 'fresh-access', refresh_token: 'fresh-refresh', token_type: 'Bearer', expires_in: 900 },
      request_id: 'req-refresh',
    })

    await expect(request<{ display_name: string }>({ url: '/me', method: 'GET' })).resolves.toEqual({ display_name: '合成用户' })
    expect(adapter).toHaveBeenCalledTimes(2)
    expect(useSessionStore.getState().accessToken).toBe('fresh-access')
    expect(useSessionStore.getState().refreshToken).toBe('fresh-refresh')
  })

  it('刷新成功后的重放 403 保留新会话并原样返回业务权限错误', async () => {
    useSessionStore.getState().setTokens('expired-access', 'valid-refresh')
    const expired = vi.fn()
    window.addEventListener('famwell:auth-expired', expired, { once: true })
    const adapter = vi.fn(async (config: InternalAxiosRequestConfig) => {
      if (adapter.mock.calls.length === 1) {
        expect(config.headers.get('Authorization')).toBe('Bearer expired-access')
        return rejectAdapter(config, {
          code: 20001,
          message: '需要登录或凭据已失效',
          details: {},
          request_id: 'req-expired',
        }, 401)
      }
      expect(config.headers.get('Authorization')).toBe('Bearer fresh-access')
      return rejectAdapter(config, {
        code: 20002,
        message: '没有操作权限',
        details: {},
        request_id: 'req-replay-forbidden',
      }, 403)
    })
    apiClient.defaults.adapter = adapter
    refreshClient.defaults.adapter = async (config) => adapterResponse(config, {
      code: 0,
      message: 'ok',
      data: { access_token: 'fresh-access', refresh_token: 'fresh-refresh', token_type: 'Bearer', expires_in: 900 },
      request_id: 'req-refresh',
    })

    await expect(request({ url: '/reports', method: 'GET' })).rejects.toMatchObject({
      code: 20002,
      httpStatus: 403,
      requestId: 'req-replay-forbidden',
    })
    expect(adapter).toHaveBeenCalledTimes(2)
    expect(useSessionStore.getState().accessToken).toBe('fresh-access')
    expect(useSessionStore.getState().refreshToken).toBe('fresh-refresh')
    expect(expired).not.toHaveBeenCalled()
  })

  it('首个刷新失败即清理会话、健康上下文并发出过期事件', async () => {
    useSessionStore.getState().setTokens('expired-access', 'expired-refresh')
    useSessionStore.getState().setCurrentMember('sensitive-member', '合成成员')
    const expired = vi.fn()
    window.addEventListener('famwell:auth-expired', expired, { once: true })
    apiClient.defaults.adapter = async (config) => rejectAdapter(config, {
      code: 20001,
      message: '需要登录或凭据已失效',
      details: {},
      request_id: 'req-401',
    }, 401)
    refreshClient.defaults.adapter = async (config) => rejectAdapter(config, {
      code: 20004,
      message: '刷新令牌无效或已过期',
      details: {},
      request_id: 'req-refresh-expired',
    }, 401)

    await expect(request({ url: '/me', method: 'GET' })).rejects.toMatchObject({
      code: 20004,
      httpStatus: 401,
    })
    expect(useSessionStore.getState().accessToken).toBeNull()
    expect(useSessionStore.getState().currentMemberId).toBeNull()
    expect(expired).toHaveBeenCalledOnce()
  })
})

describe('统一业务错误', () => {
  it('保留 code、message、details 与 request_id', () => {
    const error = new BusinessError(40001, '请求未完成', 'req-001', { field: 'dosage' }, 409)
    expect(error.code).toBe(40001)
    expect(error.message).toBe('请求未完成')
    expect(error.details).toEqual({ field: 'dosage' })
    expect(error.httpStatus).toBe(409)
    expect(toErrorViewModel(error).requestId).toBe('req-001')
  })

  it('错误响应优先使用公开文案并回退响应头 request_id', () => {
    const error = createBusinessError(
      { code: 20002, message: '没有操作权限', details: {}, request_id: 'req-body-001' },
      403,
      'req-header-001',
    )
    expect(error).toMatchObject({ code: 20002, message: '没有操作权限', request_id: 'req-body-001', httpStatus: 403 })
  })

  it.each([20001, 20002, 20003, 20004])('%s 识别为鉴权/权限问题', (code) => {
    const error = new BusinessError(code, '鉴权失败', 'req-002', {}, code === 20002 ? 403 : 401)
    expect(isAuthError(error)).toBe(true)
    expect(toErrorViewModel(error).permission).toBe(true)
  })

  it('无 refresh token 的 401 直接清空内存会话', async () => {
    useSessionStore.getState().setTokens('expired-token', '')
    const expired = vi.fn()
    window.addEventListener('famwell:auth-expired', expired, { once: true })
    apiClient.defaults.adapter = async (config) => rejectAdapter(config, {
      code: 20001,
      message: '需要登录或凭据已失效',
      details: {},
      request_id: 'req-401',
    }, 401)

    await expect(request({ url: '/me', method: 'GET' })).rejects.toMatchObject({ code: 20001, httpStatus: 401 })
    expect(useSessionStore.getState().accessToken).toBeNull()
    expect(expired).toHaveBeenCalledOnce()
  })

  it('Agent 超时映射到超时状态', () => {
    const error = new BusinessError(70002, 'Agent 任务超时', 'req-timeout', {}, 504)
    expect(toErrorViewModel(error).timeout).toBe(true)
  })

  it('错误码表覆盖 OpenAPI 1.2.0 全部 28 个公开错误码及 HTTP 状态', () => {
    expect(Object.keys(ERROR_CODES).map(Number).sort((a, b) => a - b)).toEqual([
      10001, 10002, 10003, 10004, 10005, 10006, 10007, 10008, 10009,
      20001, 20002, 20003, 20004,
      30001, 30002, 30003, 30004, 30005,
      40001, 50001, 60001,
      70001, 70002, 70003, 70004,
      80001, 80002, 80003,
    ])
    expect(ERROR_CODES[10007]).toEqual({ httpStatus: 501, message: '接口尚未实现' })
    expect(ERROR_CODES[70002]).toEqual({ httpStatus: 504, message: 'Agent 任务超时' })
    expect(ERROR_CODES[70004]).toEqual({ httpStatus: 503, message: 'Agent 返回结果不符合契约' })
    expect(ERROR_CODES[80002]).toEqual({ httpStatus: 413, message: '文件超过大小限制' })
  })
})
