import { useMutation, useQuery } from '@tanstack/react-query'
import { Alert, Pagination, Select } from 'antd'
import { useMemo, useState } from 'react'
import { explainMetric, listMetrics } from '@/api/metric'
import { AgentResultCard } from '@/components/AgentResultCard'
import { EmergencyInterruption } from '@/components/EmergencyInterruption'
import { EmptyState } from '@/components/EmptyState'
import { PageLoading } from '@/components/PageLoading'
import { QueryError } from '@/features/shared/QueryError'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'
import type { components } from '@/types/api'
import { MetricTable } from './MetricTable'
import { MonitoringPage } from './MonitoringPage'
import { getMetricEmergency, type Metric, type RiskLevel } from './monitoringUtils'

export function AbnormalMetricsPage() {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const [page, setPage] = useState(1)
  const [riskLevel, setRiskLevel] = useState<RiskLevel | 'all'>('all')
  const [selectedId, setSelectedId] = useState<string>()
  const [results, setResults] = useState<Record<string, components['schemas']['AgentResult']>>({})
  const query = useQuery({
    queryKey: ['metrics', memberId, page, 'abnormal'],
    queryFn: () => listMetrics({ member_id: memberId!, page, page_size: 20 }),
    enabled: Boolean(memberId),
  })
  const explanation = useMutation({
    mutationFn: (metric: Metric) => explainMetric({ member_id: metric.member_id, metric_id: metric.metric_id }),
    onSuccess: (result, metric) => {
      setResults((current) => ({ ...current, [metric.metric_id]: result }))
      setSelectedId(metric.metric_id)
    },
  })

  const emergencyKey = query.data ? getMetricEmergency(query.data.items) : null
  const filtered = useMemo(
    () => (query.data?.items ?? []).filter((metric) =>
      (riskLevel === 'all' ? metric.risk_level !== 'info' : metric.risk_level === riskLevel),
    ),
    [query.data, riskLevel],
  )
  const selectedResult = selectedId ? results[selectedId] : undefined

  function explain(metric: Metric) {
    setSelectedId(metric.metric_id)
    explanation.reset()
    explanation.mutate(metric)
  }

  return (
    <MonitoringPage title="异常记录与规则解释" description="风险只来自后端规则与证据；模型仅解释非急症结果，服务失败不影响已保存记录。">
      <section className="business-surface care-surface">
        {!memberId ? <EmptyState title="请先选择家庭与成员" /> : null}
        {memberId && query.isLoading ? <PageLoading label="正在读取规则分级" /> : null}
        {memberId && query.isError ? <QueryError error={query.error} onRetry={() => void query.refetch()} /> : null}
        {query.isSuccess && emergencyKey ? (
          <EmergencyInterruption emergencyKey={emergencyKey} needHumanReview={query.data.items.some((item) => item.need_human_review)} />
        ) : null}
        {query.isSuccess && !emergencyKey ? (
          <>
            <div className="surface-heading care-filter-heading">
              <div><h3>当前页异常记录</h3><p>仅过滤已读取的第 {query.data.page} 页，不代表服务端已筛完全部记录。</p></div>
              <Select
                aria-label="按风险等级过滤"
                value={riskLevel}
                onChange={setRiskLevel}
                options={[
                  { value: 'all', label: '全部非一般信息' },
                  { value: 'attention', label: '建议关注' },
                  { value: 'urgent', label: '建议尽快就医' },
                  { value: 'emergency', label: '紧急' },
                ]}
              />
            </div>
            {filtered.length ? <MetricTable items={filtered} onExplain={explain} explainingId={explanation.isPending ? selectedId : undefined} /> : (
              <EmptyState title="当前过滤条件下暂无异常记录" description="可调整风险等级或翻页核对其他已读记录。" />
            )}
            <Pagination className="care-pagination" current={query.data.page} pageSize={query.data.page_size} total={query.data.total} showSizeChanger={false} onChange={setPage} />
            {explanation.isError ? (
              <Alert
                type="warning"
                showIcon
                message="规则解释暂不可用，监测记录与规则提示仍已保留"
                description={`${toErrorViewModel(explanation.error).message}（${toErrorViewModel(explanation.error).requestId ?? '无 request_id'}）`}
              />
            ) : null}
            {selectedResult ? (
              <div className="agent-explanation-result">
                {selectedResult.agent_skipped ? <Alert type="info" showIcon message="本次未调用模型，以下为规则与证据摘要。" /> : null}
                <AgentResultCard result={selectedResult} />
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </MonitoringPage>
  )
}
