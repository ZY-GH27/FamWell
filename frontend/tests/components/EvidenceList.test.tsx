import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { EvidenceList } from '../../src/components/EvidenceList'
import type { EvidenceViewItem } from '../../src/types/views'

const evidence: EvidenceViewItem[] = [
  {
    source_id: '00000000-0000-4000-8000-000000000099',
    title: '合成资料标题',
    section: '第 2 节',
    excerpt: '仅用于组件测试的合成摘录。',
    url: 'https://example.com/',
  },
]

describe('EvidenceList', () => {
  it('展示空状态', () => {
    render(<EvidenceList items={[]} />)
    expect(screen.getByText('暂无医学依据记录')).toBeVisible()
  })

  it('展开后显示来源、章节、摘录和安全链接', async () => {
    const user = userEvent.setup()
    render(<EvidenceList items={evidence} />)
    await user.click(screen.getByText('合成资料标题'))
    expect(
      screen.getByText(/来源标识：00000000-0000-4000-8000-000000000099/),
    ).toBeVisible()
    expect(screen.getByText('仅用于组件测试的合成摘录。')).toBeVisible()
    expect(screen.getByRole('link', { name: '查看来源' })).toHaveAttribute(
      'href',
      'https://example.com/',
    )
    expect(screen.getByRole('link', { name: '查看来源' })).toHaveAttribute(
      'rel',
      expect.stringContaining('noreferrer'),
    )
  })

  it('非 HTTPS 或未知链接不会渲染成可点击来源', async () => {
    const user = userEvent.setup()
    render(<EvidenceList items={[{ ...evidence[0], url: 'javascript:alert(1)' }]} />)
    await user.click(screen.getByText('合成资料标题'))
    expect(screen.queryByRole('link', { name: '查看来源' })).not.toBeInTheDocument()
    expect(screen.getByText('公开链接：未知')).toBeVisible()
  })
})
