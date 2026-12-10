import { QuestionCircleOutlined } from '@ant-design/icons'
import { Tooltip } from 'antd'

interface UnitValueProps {
  value: number | string | null | undefined
  unit?: string | null
}

export function UnitValue({ value, unit }: UnitValueProps) {
  const displayValue = value === null || value === undefined || value === '' ? '—' : value
  const normalizedUnit = unit?.trim()

  return (
    <span className="unit-value">
      <span className="unit-value__number">{displayValue}</span>
      {normalizedUnit ? (
        <span className="unit-value__unit">{normalizedUnit}</span>
      ) : (
        <Tooltip title="请对照原始记录核对单位">
          <span className="unit-value__missing" tabIndex={0}>
            单位缺失
            <QuestionCircleOutlined aria-hidden="true" />
          </span>
        </Tooltip>
      )}
    </span>
  )
}
