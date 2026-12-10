import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { UnitValue } from '../../src/components/UnitValue'

describe('UnitValue', () => {
  it('数值与单位一起展示', () => {
    render(<UnitValue value={20} unit="mg" />)
    expect(screen.getByText('20')).toBeInTheDocument()
    expect(screen.getByText('mg')).toBeInTheDocument()
    expect(screen.queryByText('单位缺失')).not.toBeInTheDocument()
  })

  it('缺少单位时明确提示核对', () => {
    render(<UnitValue value={20} unit="  " />)
    expect(screen.getByText('单位缺失')).toBeInTheDocument()
    expect(screen.getByText('单位缺失')).toHaveAttribute('tabindex', '0')
  })
})
