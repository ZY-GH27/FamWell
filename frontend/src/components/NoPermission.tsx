import { LockOutlined } from '@ant-design/icons'

export function NoPermission({ description }: { description?: string }) {
  return (
    <div className="state-panel" role="status">
      <LockOutlined className="state-panel__icon" aria-hidden="true" />
      <h3>暂无访问权限</h3>
      <p>{description || '该成员未向你开放此项数据，可联系成员本人调整共享范围。'}</p>
    </div>
  )
}
