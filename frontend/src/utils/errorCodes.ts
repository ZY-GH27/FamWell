export interface ErrorCodeDefinition {
  httpStatus: number
  message: string
}

/** 与 docs/ERROR_CODES.md 及 OpenAPI x-error-codes 对照维护。 */
export const ERROR_CODES = {
  10001: { httpStatus: 400, message: '请求无法处理' },
  10002: { httpStatus: 422, message: '请求验证失败' },
  10003: { httpStatus: 404, message: '资源不存在' },
  10004: { httpStatus: 405, message: '请求方法不受支持' },
  10005: { httpStatus: 500, message: '服务内部错误' },
  10006: { httpStatus: 503, message: '基础依赖未就绪' },
  10007: { httpStatus: 501, message: '接口尚未实现' },
  10008: { httpStatus: 429, message: '请求过于频繁' },
  10009: { httpStatus: 409, message: '资源状态冲突' },
  20001: { httpStatus: 401, message: '需要登录或凭据已失效' },
  20002: { httpStatus: 403, message: '没有操作权限' },
  20003: { httpStatus: 401, message: '登录凭据无效' },
  20004: { httpStatus: 401, message: '会话无法刷新' },
  30001: { httpStatus: 409, message: '报告状态不允许此操作' },
  30002: { httpStatus: 503, message: '报告处理暂不可用' },
  30003: { httpStatus: 409, message: '报告内容重复，请勿重复上传' },
  30004: { httpStatus: 422, message: '报告字段确认不完整或存在冲突' },
  30005: { httpStatus: 422, message: '报告内容无法解析，请更换清晰文件' },
  40001: { httpStatus: 409, message: '用药记录需要人工确认' },
  50001: { httpStatus: 422, message: '监测单位或数据不符合要求' },
  60001: { httpStatus: 409, message: '随访状态不允许此操作' },
  70001: { httpStatus: 503, message: 'Agent 服务不可用' },
  70002: { httpStatus: 504, message: 'Agent 任务超时' },
  70003: { httpStatus: 503, message: '知识库无可用结果' },
  70004: { httpStatus: 503, message: 'Agent 返回结果不符合契约' },
  80001: { httpStatus: 415, message: '文件类型不受支持' },
  80002: { httpStatus: 413, message: '文件超过大小限制' },
  80003: { httpStatus: 415, message: '文件包含不允许的活动内容' },
} as const satisfies Record<number, ErrorCodeDefinition>

export type KnownErrorCode = keyof typeof ERROR_CODES

export function getErrorCodeDefinition(code: number): ErrorCodeDefinition | undefined {
  return ERROR_CODES[code as KnownErrorCode]
}

export function getErrorHttpStatus(code: number): number | undefined {
  return getErrorCodeDefinition(code)?.httpStatus
}

export function getErrorMessage(
  code: number,
  fallback = '请求未完成，请稍后重试',
): string {
  return getErrorCodeDefinition(code)?.message ?? fallback
}
