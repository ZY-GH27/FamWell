import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { EmergencyInterruption } from '../../src/components/EmergencyInterruption'

const firstKey = 'metrics:member:0009'

describe('EmergencyInterruption', () => {
  it('自动弹出紧急提示，关闭后仍阻断普通操作并保留人工复核', async () => {
    const user = userEvent.setup()
    render(<EmergencyInterruption emergencyKey={firstKey} needHumanReview />)

    expect(screen.getByRole('alertdialog')).toBeVisible()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
      'href',
      'tel:120',
    )
    expect(screen.getByText('该结果需要医生或药师确认')).toBeVisible()

    await user.click(screen.getByRole('button', { name: '我已知晓' }))

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByRole('region', { name: '紧急状态' })).toBeVisible()
    expect(screen.getByText('紧急流程已中断普通操作，请优先采取紧急行动。')).toBeVisible()
    expect(screen.getByText('该结果需要医生或药师确认')).toBeVisible()
  })

  it('同一记录重取不重弹，不同紧急记录到达时重新打开', async () => {
    const user = userEvent.setup()
    const { rerender } = render(<EmergencyInterruption emergencyKey={firstKey} />)
    await user.click(screen.getByRole('button', { name: '我已知晓' }))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()

    rerender(<EmergencyInterruption emergencyKey={firstKey} needHumanReview />)
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    expect(screen.getByText('该结果需要医生或药师确认')).toBeVisible()
    expect(screen.getByRole('region', { name: '紧急状态' })).toBeVisible()

    rerender(<EmergencyInterruption emergencyKey="metrics:member:0091" needHumanReview />)
    expect(screen.getByRole('alertdialog')).toBeVisible()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
      'href',
      'tel:120',
    )
  })
})
