import {
  CheckCircleOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  HeartOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'

const stages = [
  { key: 'upload', label: '上传报告', icon: <UploadOutlined /> },
  { key: 'confirm', label: '核对指标', icon: <FileDoneOutlined /> },
  { key: 'interpretation', label: '查看解读', icon: <FileSearchOutlined /> },
  { key: 'follow-up', label: '接续复查', icon: <CheckCircleOutlined /> },
] as const

export function ReportPageHeader({
  eyebrow,
  title,
  description,
  stage,
  actions,
}: {
  eyebrow: string
  title: string
  description: string
  stage: (typeof stages)[number]['key']
  actions?: ReactNode
}) {
  const activeIndex = stages.findIndex((item) => item.key === stage)
  return (
    <section className="report-page-hero" aria-labelledby="report-page-title">
      <div className="report-page-hero__main">
        <span className="report-page-hero__eyebrow"><HeartOutlined />{eyebrow}</span>
        <h2 id="report-page-title">{title}</h2>
        <p>{description}</p>
        {actions ? <div className="report-page-hero__actions">{actions}</div> : null}
      </div>
      <ol className="report-flow" aria-label="报告解读流程">
        {stages.map((item, index) => (
          <li className={index === activeIndex ? 'is-active' : index < activeIndex ? 'is-done' : ''} key={item.key}>
            <span aria-hidden="true">{item.icon}</span>
            <small>0{index + 1}</small>
            <strong>{item.label}</strong>
          </li>
        ))}
      </ol>
    </section>
  )
}
