import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { Disclaimer } from '../../src/components/Disclaimer'
import { HumanReviewBanner } from '../../src/components/HumanReviewBanner'
import { SimulatedBadge } from '../../src/components/SimulatedBadge'
import { UncertaintyList } from '../../src/components/UncertaintyList'

describe('HumanReviewBanner', () => {
  it('仅在 need_human_review=true 时显示固定文案', () => {
    const { container, rerender } = render(<HumanReviewBanner needHumanReview={false} />)
    expect(container).toBeEmptyDOMElement()
    rerender(<HumanReviewBanner needHumanReview />)
    expect(screen.getByText('该结果需要医生或药师确认')).toBeVisible()
  })
})

describe('SimulatedBadge', () => {
  it('明确标注模拟设备来源', () => {
    render(<SimulatedBadge />)
    expect(screen.getByText('模拟设备')).toBeVisible()
  })
})

describe('Disclaimer', () => {
  it('使用固定免责声明', () => {
    render(<Disclaimer />)
    expect(
      screen.getByRole('note', {
        name: '本系统为健康管理辅助工具，不能替代医生诊断和治疗。',
      }),
    ).toBeVisible()
  })
})

describe('UncertaintyList', () => {
  it('展示全部不确定项和空状态', () => {
    const { rerender } = render(<UncertaintyList items={[]} />)
    expect(screen.getByText('暂无不确定信息记录')).toBeVisible()
    rerender(<UncertaintyList items={['剂量未知', '复查日期待确认']} />)
    expect(screen.getByRole('list', { name: '不确定信息' }).children).toHaveLength(2)
    expect(screen.getByText('剂量未知')).toBeVisible()
    expect(screen.getByText('复查日期待确认')).toBeVisible()
  })
})
