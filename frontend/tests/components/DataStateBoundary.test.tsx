import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { DataStateBoundary, type DataState } from '../../src/components/DataStateBoundary'

const states: Array<[DataState, string]> = [
  ['loading', '正在加载，请稍候'],
  ['empty', '暂无数据'],
  ['error', '暂时无法加载'],
  ['no-permission', '暂无访问权限'],
  ['timeout', '请求超时'],
]

describe('DataStateBoundary', () => {
  it.each(states)('覆盖 %s 状态', (state, text) => {
    render(<DataStateBoundary state={state} />)
    expect(screen.getByText(text)).toBeInTheDocument()
  })

  it('部分成功时同时显示提示与已加载内容', () => {
    render(
      <DataStateBoundary state="partial">
        <div>已加载内容</div>
      </DataStateBoundary>,
    )
    expect(screen.getByText('部分内容暂不可用')).toBeInTheDocument()
    expect(screen.getByText('已加载内容')).toBeInTheDocument()
  })

  it('错误页展示后端排查编号', () => {
    render(<DataStateBoundary state="error" requestId="req-test-001" />)
    expect(screen.getByText('req-test-001')).toBeInTheDocument()
  })
})
