import { Alert } from 'antd'

export function MedicationReadOnlyNotice() {
  return (
    <Alert
      className="medication-readonly-notice"
      type="info"
      showIcon
      message="当前为共享照护者只读视图"
      description="你只能查看已授权成员的用药、计划与依从性；录入、确认和打卡仅成员本人可操作。"
    />
  )
}
