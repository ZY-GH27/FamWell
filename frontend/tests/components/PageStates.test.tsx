import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmptyState } from '../../src/components/EmptyState'
import { ErrorState } from '../../src/components/ErrorState'
import { NoPermission } from '../../src/components/NoPermission'
import { PageLoading } from '../../src/components/PageLoading'
import { PartialSuccess } from '../../src/components/PartialSuccess'
import { TimeoutState } from '../../src/components/TimeoutState'

describe('EmptyState', () => {
  it('展示标题、说明和操作', () => {
    render(
      <EmptyState
        title="暂无报告"
        description="上传后显示"
        action={<button>上传</button>}
      />,
    )
    expect(screen.getByRole('heading', { name: '暂无报告' })).toBeVisible()
    expect(screen.getByText('上传后显示')).toBeVisible()
    expect(screen.getByRole('button', { name: '上传' })).toBeVisible()
  })
})

describe('ErrorState', () => {
  it('展示公开错误、request_id 和重试操作', async () => {
    const user = userEvent.setup()
    const onRetry = vi.fn()
    render(
      <ErrorState message="服务暂不可用" requestId="req-error-1" onRetry={onRetry} />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('request_id：req-error-1')
    expect(screen.getByText('服务暂不可用')).toBeVisible()
    await user.click(screen.getByRole('button', { name: '重新加载' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

describe('NoPermission', () => {
  it('说明授权处理方式', () => {
    render(<NoPermission />)
    expect(screen.getByRole('heading', { name: '暂无访问权限' })).toBeVisible()
    expect(screen.getByText(/该成员未向你开放此项数据/)).toBeVisible()
  })
})

describe('PageLoading', () => {
  it('提供可访问的加载状态', () => {
    render(<PageLoading label="正在读取报告" />)
    expect(screen.getByRole('status')).toHaveTextContent('正在读取报告')
  })
})

describe('TimeoutState', () => {
  it('提示先查询原任务状态并保留 request_id', () => {
    render(<TimeoutState requestId="req-timeout-1" />)
    expect(screen.getByRole('heading', { name: '请求超时' })).toBeVisible()
    expect(screen.getByText(/先查询原任务状态/)).toBeVisible()
    expect(screen.getByText('req-timeout-1')).toBeVisible()
  })
})

describe('PartialSuccess', () => {
  it('保留已加载内容并列出缺失部分', () => {
    render(<PartialSuccess missingItems={['最近报告', '待复查']} />)
    expect(screen.getByText('部分内容暂不可用')).toBeVisible()
    expect(screen.getByText(/暂不可用：最近报告、待复查/)).toBeVisible()
    expect(screen.getByText(/已加载的内容可正常查看/)).toBeVisible()
  })
})
