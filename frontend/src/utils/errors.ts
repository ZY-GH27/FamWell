import axios from 'axios'
import { BusinessError } from '@/api/client'

export interface ErrorViewModel {
  message: string
  requestId?: string
  timeout: boolean
  permission: boolean
  notFound: boolean
  validation: boolean
  notImplemented: boolean
  unavailable: boolean
}

function fromResponse(
  message: string,
  requestId: string | undefined,
  httpStatus: number | undefined,
  code = 0,
): ErrorViewModel {
  return {
    message,
    requestId,
    timeout: code === 70002 || httpStatus === 504,
    permission:
      (code >= 20000 && code < 30000) || httpStatus === 401 || httpStatus === 403,
    notFound: code === 10003 || httpStatus === 404,
    validation: code === 10002 || code === 50001 || httpStatus === 422,
    notImplemented: code === 10007 || httpStatus === 501,
    unavailable: httpStatus === 503 || code === 70001 || code === 70003,
  }
}

function responseRequestId(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || !('request_id' in data))
    return undefined
  return typeof data.request_id === 'string' ? data.request_id : undefined
}

export function toErrorViewModel(error: unknown): ErrorViewModel {
  if (error instanceof BusinessError) {
    return fromResponse(
      error.message || '业务请求未完成，请稍后重试',
      error.request_id,
      error.httpStatus,
      error.code,
    )
  }
  if (axios.isAxiosError(error)) {
    const timeout = error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT'
    return {
      ...fromResponse(
        timeout ? '请求超时，请检查网络后重试' : '网络连接异常，请稍后重试',
        responseRequestId(error.response?.data),
        error.response?.status,
      ),
      timeout,
    }
  }
  return fromResponse('页面暂时无法加载，请稍后重试', undefined, undefined)
}
