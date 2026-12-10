import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { EmergencyAlert } from '../../src/components/EmergencyAlert'

describe('EmergencyAlert', () => {
  it('直接提供 120 呼叫入口，不展示 Agent 推理', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    render(<EmergencyAlert open onClose={onClose} />)

    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', {
        name: '紧急：请立即拨打 120 或前往急诊',
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('link', { name: '拨打 120' })).toHaveAttribute(
      'href',
      'tel:120',
    )
    expect(screen.queryByText(/思维链|推理过程/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: '我已知晓' }))
    expect(onClose).toHaveBeenCalledOnce()
  })
})
