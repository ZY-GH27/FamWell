import { PhoneFilled } from '@ant-design/icons'
import { Button, Modal } from 'antd'

interface EmergencyAlertProps {
  open: boolean
  onClose: () => void
}

/** 急症信号直接中断普通流程，不渲染 Agent 推理或处置建议。 */
export function EmergencyAlert({ open, onClose }: EmergencyAlertProps) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      maskClosable={false}
      keyboard
      closable={{ 'aria-label': '关闭紧急提示' }}
      footer={null}
      width="100vw"
      rootClassName="emergency-modal"
      className="emergency-modal__dialog"
      transitionName=""
      maskTransitionName=""
      modalRender={(dialog) => (
        <div role="alertdialog" aria-modal="true" aria-label="紧急提示">
          {dialog}
        </div>
      )}
    >
      <div className="emergency-alert">
        <div className="emergency-alert__symbol" aria-hidden="true">
          120
        </div>
        <h2>紧急：请立即拨打 120 或前往急诊</h2>
        <p>检测到可能的紧急信号，请立即拨打 120 或前往急诊。</p>
        <div className="emergency-alert__actions">
          <a className="emergency-alert__call" href="tel:120">
            <PhoneFilled aria-hidden="true" />
            拨打 120
          </a>
          <Button size="large" onClick={onClose}>
            我已知晓
          </Button>
        </div>
      </div>
    </Modal>
  )
}
