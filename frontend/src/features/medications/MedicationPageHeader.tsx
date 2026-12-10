import {
  CalendarOutlined,
  CheckSquareOutlined,
  FileDoneOutlined,
  LineChartOutlined,
  MedicineBoxOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'

const navigation = [
  { path: '/medications', label: '药品清单', icon: MedicineBoxOutlined, end: true },
  { path: '/medications/instructions', label: '医嘱录入', icon: FileDoneOutlined },
  { path: '/medications/calendar', label: '服药日历', icon: CalendarOutlined },
  { path: '/medications/checkins', label: '今日打卡', icon: CheckSquareOutlined },
  { path: '/medications/adherence', label: '依从性', icon: LineChartOutlined },
]

export function MedicationNavigation() {
  return (
    <nav className="medication-navigation" aria-label="用药管理页面">
      {navigation.map(({ path, label, icon: Icon, end }) => (
        <NavLink
          key={path}
          to={path}
          end={end}
          className={({ isActive }) =>
            `medication-navigation__link${isActive ? ' is-active' : ''}`
          }
        >
          <Icon aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  )
}

export function MedicationPageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description: string
  actions?: ReactNode
}) {
  return (
    <section className="medication-page-header" aria-labelledby="medication-page-title">
      <div className="medication-page-header__copy">
        <span className="medication-page-header__eyebrow">
          <SafetyCertificateOutlined aria-hidden="true" />
          既有医嘱 · 人工核对 · 安全执行
        </span>
        <h2 id="medication-page-title">{title}</h2>
        <p>{description}</p>
      </div>
      {actions ? <div className="medication-page-header__actions">{actions}</div> : null}
    </section>
  )
}
