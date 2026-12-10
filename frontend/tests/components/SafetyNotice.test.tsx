import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SafetyNotice, type SafetyNoticeKind } from '../../src/components/SafetyNotice'

const cases: Array<[SafetyNoticeKind, string]> = [
  ['urgent', '建议尽快就医'],
  ['high_risk_medication', '该问题需要医生或药师确认，系统不会自动调整用药。'],
  ['model_failure', '暂时无法生成可靠结果，请稍后重试或咨询医生/药师。'],
]

describe('SafetyNotice', () => {
  it.each(cases)('%s 使用 FE-01 原文', (kind, message) => {
    render(<SafetyNotice kind={kind} />)
    expect(screen.getByText(message)).toBeInTheDocument()
  })
})
