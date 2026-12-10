import { Button } from 'antd'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { DataStateBoundary, type DataState } from '@/components/DataStateBoundary'
import { EmergencyAlert } from '@/components/EmergencyAlert'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import type { PageDefinition } from '@/app/pageDefinitions'
import { USE_MOCK } from '@/config/api'
import { toErrorViewModel } from '@/utils/errors'
import { ContractDataView } from './ContractDataView'
import { sectionLabels } from './dashboardSections'
import { getEmergencyInterruption } from './emergency'
import { usePageQuery } from './usePageQuery'

interface PrototypePageProps {
  definition: PageDefinition
}

export function PrototypePage({ definition }: PrototypePageProps) {
  const [emergencyOpen, setEmergencyOpen] = useState(false)
  const query = usePageQuery(definition.query)
  const error = toErrorViewModel(query.error)
  // 复核授权或重取失败时均不展示缓存，避免撤销后闪现旧健康数据。
  const data = query.isError || query.isFetching ? undefined : query.data
  const unavailableSections =
    definition.query === 'dashboard' && data && 'members' in data
      ? data.unavailable_sections
      : []
  const state: DataState = query.isLoading || query.isFetching
    ? 'loading'
    : query.isError
      ? error.permission
        ? 'no-permission'
        : error.timeout
          ? 'timeout'
          : 'error'
      : !data
        ? 'empty'
        : unavailableSections.length > 0
          ? 'partial'
          : 'success'
  const Icon = definition.icon
  // 权限拒绝优先；其他复核阶段保留既有急症组件，避免卸载后重复弹窗。
  const emergency =
    query.isError && error.permission
      ? null
      : query.data
        ? getEmergencyInterruption(definition.query, query.data)
        : null

  if (emergency) {
    return (
      <div className="prototype-page">
        <section className="state-surface contract-surface">
          <EmergencyInterruption
            emergencyKey={emergency.emergencyKey}
            needHumanReview={emergency.needHumanReview}
          />
        </section>
      </div>
    )
  }

  return (
    <div className="prototype-page">
      <section className="page-heading" aria-labelledby="page-heading-title">
        <div className="page-heading__icon" aria-hidden="true">
          <Icon />
        </div>
        <div>
          <div className="page-heading__title-row">
            <h2 id="page-heading-title">{definition.title}</h2>
            <span className="status-chip">
              {USE_MOCK ? 'Mock 合成数据' : '契约页面壳'}
            </span>
          </div>
          <p>{definition.description}</p>
        </div>
      </section>
      {definition.safetyNote ? (
        <p className="page-safety-note">{definition.safetyNote}</p>
      ) : null}
      {definition.links ? (
        <nav className="page-actions" aria-label={`${definition.title}相关页面`}>
          {definition.links.map((link) => (
            <Link className="secondary-action" key={link.path} to={link.path}>
              {link.label}
            </Link>
          ))}
        </nav>
      ) : null}
      <section
        className="state-surface contract-surface"
        aria-label={`${definition.title}内容`}
      >
        <DataStateBoundary
          state={state}
          emptyTitle={definition.emptyTitle}
          emptyDescription={definition.emptyDescription}
          errorMessage={error.message}
          requestId={error.requestId}
          missingItems={unavailableSections.map((item) => sectionLabels[item])}
          onRetry={() => void query.refetch()}
        >
          {data ? (
            <ContractDataView
              query={definition.query}
              data={data}
              onRetry={() => void query.refetch()}
            />
          ) : null}
        </DataStateBoundary>
      </section>
      {definition.emergencyPreview ? (
        <section className="gallery-section emergency-preview">
          <div>
            <h3>紧急中断验证</h3>
            <p>此按钮仅验证组件；实际风险等级由后端规则确定。</p>
          </div>
          <Button danger onClick={() => setEmergencyOpen(true)}>
            验证紧急提示
          </Button>
        </section>
      ) : null}
      <EmergencyAlert open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
    </div>
  )
}
