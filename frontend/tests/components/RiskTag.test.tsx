import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { RiskTag } from '../../src/components/RiskTag'
import type { RiskLevel } from '../../src/types/views'

const cases: Array<[RiskLevel, string]> = [
  ['info', '一般信息'],
  ['attention', '建议关注，可咨询医生'],
  ['urgent', '建议尽快就医'],
  ['emergency', '紧急：请立即拨打 120 或前往急诊'],
]

describe('RiskTag', () => {
  it.each(cases)('%s 使用任务书固定文案', (level, label) => {
    render(<RiskTag level={level} />)
    expect(screen.getByText(label)).toBeInTheDocument()
    expect(screen.getByText(label).closest('[data-risk-level]')).toHaveAttribute(
      'data-risk-level',
      level,
    )
  })
})
