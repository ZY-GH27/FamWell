import { ScheduleOutlined } from '@ant-design/icons'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

const links = [
  { to: '/follow-ups', label: '慢病计划', end: true },
  { to: '/follow-ups/calendar', label: '监测日历' },
  { to: '/follow-ups/tasks', label: '复查任务' },
  { to: '/follow-ups/questionnaire', label: '随访问卷' },
  { to: '/follow-ups/summary', label: '随访摘要' },
  { to: '/caregiver/tasks', label: '照护者任务' },
]

export function FollowUpPage({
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
      <header className="care-page-header care-page-header--followup">
        <div className="care-page-header__copy">
          <span className="care-page-header__eyebrow"><ScheduleOutlined />长期照护 · 人工确认</span>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        {actions ? <div className="care-page-header__actions">{actions}</div> : null}
      </header>
      <nav className="care-subnav care-subnav--six" aria-label="复查随访页面">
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
