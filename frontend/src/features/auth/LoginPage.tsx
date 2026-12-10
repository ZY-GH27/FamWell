import {
  HeartFilled,
  LockOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Form, Input } from 'antd'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getMe, login } from '@/api/auth'
import { listFamilies, listMembers } from '@/api/family'
import { Disclaimer } from '@/components/Disclaimer'
import { USE_MOCK } from '@/config/api'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'

type LoginFields = components['schemas']['LoginRequest']

export function LoginPage() {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const setTokens = useSessionStore((state) => state.setTokens)
  const setCurrentUser = useSessionStore((state) => state.setCurrentUser)
  const setCurrentFamily = useSessionStore((state) => state.setCurrentFamily)
  const setCurrentMember = useSessionStore((state) => state.setCurrentMember)
  const clearSession = useSessionStore((state) => state.clearSession)
  const errorView = error ? toErrorViewModel(error) : null

  async function submit(values: LoginFields) {
    setSubmitting(true)
    setError(null)
    queryClient.clear()
    clearSession()
    try {
      const tokens = await login(values)
      setTokens(tokens.access_token, tokens.refresh_token)
      const user = await getMe()
      setCurrentUser(user)
      const familyPage = await listFamilies({ page: 1, page_size: 100 })
      const family = familyPage.items[0]
      if (family) {
        setCurrentFamily(family.family_id, family.name)
        const memberPage = await listMembers(family.family_id, {
          page: 1,
          page_size: 100,
        })
        const member =
          memberPage.items.find((item) => item.access_role === 'self') ??
          memberPage.items[0]
        if (member) setCurrentMember(member.member_id, member.name)
      }
      const from = (location.state as { from?: string } | null)?.from
      navigate(from?.startsWith('/') && from !== '/login' ? from : '/', {
        replace: true,
      })
    } catch (reason: unknown) {
      clearSession()
      queryClient.clear()
      setError(reason)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main id="main-content" className="login-shell" tabIndex={-1}>
      <section className="login-story" aria-label="康护家产品介绍">
        <div className="login-brand">
          <span className="brand__mark" aria-hidden="true">
            <HeartFilled />
          </span>
          <span>
            <strong>康护家</strong>
            <small>FamWell</small>
          </span>
        </div>
        <div className="login-story__content">
          <span className="login-story__kicker">家庭全周期健康管理</span>
          <h1>把关心，接续到每一个照护日常。</h1>
          <p>报告、用药、监测与随访，在家人授权的边界内清晰协作。</p>
          <div className="login-assurances">
            <div>
              <TeamOutlined aria-hidden="true" />
              <span>
                <strong>以家庭为单位</strong>
                <small>成员关系与照护职责清晰可见</small>
              </span>
            </div>
            <div>
              <SafetyCertificateOutlined aria-hidden="true" />
              <span>
                <strong>以授权为边界</strong>
                <small>每一项健康数据都有独立访问范围</small>
              </span>
            </div>
          </div>
        </div>
        <p className="login-story__note">健康管理辅助工具，不提供自动诊断、开药或调整医嘱。</p>
      </section>

      <section className="login-access" aria-labelledby="login-title">
        <div className="login-card">
          <div className="login-card__heading">
            <span className="auth-page__icon" aria-hidden="true">
              <LockOutlined />
            </span>
            <div>
              <p>欢迎回来</p>
              <h2 id="login-title">登录与家庭授权</h2>
            </div>
          </div>
          <p className="login-card__description">使用账号密码登录，进入你的家庭健康空间。</p>
          <Form<LoginFields>
            layout="vertical"
            requiredMark={false}
            size="large"
            onFinish={(values) => void submit(values)}
            disabled={submitting}
          >
            <Form.Item
              name="username"
              label="登录账号"
              rules={[{ required: true, whitespace: true, message: '请输入登录账号' }]}
            >
              <Input
                prefix={<UserOutlined aria-hidden="true" />}
                autoComplete="username"
                placeholder="请输入登录账号"
                aria-label="登录账号"
              />
            </Form.Item>
            <Form.Item
              name="password"
              label="登录口令"
              rules={[{ required: true, message: '请输入登录口令' }]}
            >
              <Input.Password
                prefix={<LockOutlined aria-hidden="true" />}
                autoComplete="current-password"
                placeholder="请输入登录口令"
                aria-label="登录口令"
              />
            </Form.Item>
            {errorView ? (
              <Alert
                className="auth-page__error"
                type="error"
                showIcon
                message={errorView.message}
                description={
                  errorView.requestId
                    ? `request_id：${errorView.requestId}`
                    : '请核对账号、口令或服务状态后重试。'
                }
              />
            ) : null}
            <Button
              type="primary"
              htmlType="submit"
              loading={submitting}
              aria-label={submitting ? '正在验证' : '登录'}
              block
            >
              {submitting ? '正在验证并载入家庭' : '登录'}
            </Button>
          </Form>
          <p className="auth-page__mode">
            {USE_MOCK
              ? '当前为 Mock 模式，仅验证合成会话与接口信封，不代表真实鉴权。'
              : '当前连接真实接口；未启用 Mock。登录状态仅保存在当前页面内存中。'}
          </p>
        </div>
        <Disclaimer />
      </section>
    </main>
  )
}
