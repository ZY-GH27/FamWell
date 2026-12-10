import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { AgentResultCard } from '../../src/components/AgentResultCard'
import type { AgentResultView } from '../../src/types/views'

const result: AgentResultView = {
  summary: '合成摘要',
  findings: ['合成发现'],
  evidence: [
    {
      source_id: '00000000-0000-4000-8000-000000000099',
      title: '合成依据',
      section: '第 1 节',
      excerpt: '合成摘录',
      url: null,
    },
  ],
  actions: ['请用户核对，不自动执行'],
  risk_level: 'attention',
  uncertainties: ['合成不确定项'],
  need_human_review: true,
  trace_id: '00000000-0000-4000-8000-000000000098',
}

describe('AgentResultCard', () => {
  it('完整呈现结构化结果和人工复核状态', async () => {
    const user = userEvent.setup()
    render(<AgentResultCard result={result} />)
    expect(screen.getByRole('heading', { name: '合成摘要' })).toBeVisible()
    expect(screen.getByText('合成发现')).toBeVisible()
    expect(screen.getByText('请用户核对，不自动执行')).toBeVisible()
    expect(screen.getByText('建议关注，可咨询医生')).toBeVisible()
    expect(screen.getByText('合成不确定项')).toBeVisible()
    expect(screen.getByText('该结果需要医生或药师确认')).toBeVisible()
    expect(screen.getByText('00000000-0000-4000-8000-000000000098')).toBeVisible()
    await user.click(screen.getByText('合成依据'))
    expect(screen.getByText('合成摘录')).toBeVisible()
  })

  it('紧急结果中断普通内容并直接提供 120 操作', () => {
    render(
      <AgentResultCard
        result={{
          ...result,
          summary: '不应展示的普通摘要',
          findings: ['不应展示的推理内容'],
          risk_level: 'emergency',
        }}
      />,
    )
    expect(screen.getByRole('alertdialog')).toBeVisible()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
      'href',
      'tel:120',
    )
    expect(screen.queryByText('不应展示的普通摘要')).not.toBeInTheDocument()
    expect(screen.queryByText('不应展示的推理内容')).not.toBeInTheDocument()
  })
})
