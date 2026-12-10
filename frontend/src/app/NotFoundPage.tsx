import { Result } from 'antd'
import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <Result
      status="404"
      title={<h2>页面不存在</h2>}
      subTitle="请检查地址，或返回家庭首页继续浏览。"
      extra={
        <Link
          to="/"
          className="ant-btn ant-btn-primary ant-btn-color-primary ant-btn-variant-solid"
        >
          <span>返回家庭首页</span>
        </Link>
      }
    />
  )
}
