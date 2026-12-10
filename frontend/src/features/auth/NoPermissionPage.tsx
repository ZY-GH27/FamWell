import { Button } from 'antd'
import { Link, useSearchParams } from 'react-router-dom'
import { NoPermission } from '../../components/NoPermission'

export function NoPermissionPage() {
  const [searchParams] = useSearchParams()
  const revoked = searchParams.get('reason') === 'revoked'
  return (
    <section className="state-surface auth-page" aria-label="无权限页面">
      <NoPermission
        description={
          revoked
            ? '共享已被撤销，原有访问权限已失效。请联系成员本人重新授权。'
            : '该成员未向你开放此项数据，可联系成员本人调整共享范围。'
        }
      />
      <div className="auth-page__action">
        <Link to="/">
          <Button type="primary">返回家庭首页</Button>
        </Link>
      </div>
    </section>
  )
}
