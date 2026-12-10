import { beforeEach, describe, expect, it, vi } from 'vitest'
import { request } from '../../src/api/client'
import { downloadVisitPackage } from '../../src/api/followup'

vi.mock('../../src/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/api/client')>()),
  request: vi.fn(),
}))

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(request).mockResolvedValue(new Blob(['%PDF-synthetic'], { type: 'application/pdf' }))
})

describe('FE-05 资料包下载请求', () => {
  it('使用二进制 responseType 和 download 参数，令牌仍由统一请求拦截器处理', async () => {
    await downloadVisitPackage('package/id', true)
    expect(request).toHaveBeenCalledWith({
      url: '/visit-packages/package%2Fid/download',
      method: 'GET',
      params: { download: true },
      responseType: 'blob',
      headers: { Accept: 'application/pdf' },
    })
    const config = vi.mocked(request).mock.calls[0]![0]
    expect(config.url).not.toContain('access_token')
    expect(config.url).not.toContain('Bearer')
  })
})
