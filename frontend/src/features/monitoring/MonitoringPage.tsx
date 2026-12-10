import { FundOutlined } from '@ant-design/icons'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

const links = [
  { to: '/metrics', label: '监测记录', end: true },
  { to: '/metrics/entry', label: '监测录入' },
  { to: '/metrics/trends', label: '监测趋势' },
  { to: '/metrics/abnormal', label: '异常记录' },
]

export function MonitoringPage({
  title,
  description,
  actions,
  children,
}: {
  title: string
  description: string
  actions?: ReactNode
  children: ReactNode
}) {
  return (
    <div className="business-page care-page">
      <header className="care-page-header">
        <div className="care-page-header__copy">
          <span className="care-page-header__eyebrow"><FundOutlined />连续监测 · 规则先行</span>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {actions ? <div className="care-page-header__actions">{actions}</div> : null}
      </header>
      <nav className="care-subnav" aria-label="健康监测页面">
        {links.map((link) => (
          <NavLink key={link.to} to={link.to} end={link.end} className={({ isActive }) => `care-subnav__link${isActive ? ' is-active' : ''}`}>
            {link.label}
          </NavLink>
        ))}
      </nav>
      {children}
    </div>
  )
}
