import { useEffect, useState } from 'react'
import type { AgentResultView } from '@/types/views'
import { EmergencyAlert } from './EmergencyAlert'
import { EvidenceList } from './EvidenceList'
import { HumanReviewBanner } from './HumanReviewBanner'
import { RiskTag } from './RiskTag'
import { UncertaintyList } from './UncertaintyList'

interface AgentResultCardProps {
  result: AgentResultView
  evidenceEmptyText?: string
}

export function AgentResultCard({ result, evidenceEmptyText }: AgentResultCardProps) {
  const [emergencyOpen, setEmergencyOpen] = useState(result.risk_level === 'emergency')

  useEffect(() => {
    if (result.risk_level === 'emergency') setEmergencyOpen(true)
  }, [result.risk_level, result.trace_id])

  if (result.risk_level === 'emergency') {
    return (
      <>
        <section
          className="agent-result-card agent-result-card--emergency"
          aria-label="紧急任务结果"
        >
          <RiskTag level="emergency" />
          <p>紧急流程已中断普通操作，请优先采取紧急行动。</p>
          <HumanReviewBanner needHumanReview={result.need_human_review} />
        </section>
        <EmergencyAlert open={emergencyOpen} onClose={() => setEmergencyOpen(false)} />
      </>
    )
  }

  return (
    <article className="agent-result-card" aria-label="Agent 结构化结果">
      <header className="agent-result-card__header">
        <div>
          <span className="agent-result-card__eyebrow">结构化任务结果</span>
          <h3>{result.summary}</h3>
        </div>
        <RiskTag level={result.risk_level} />
      </header>
      <HumanReviewBanner needHumanReview={result.need_human_review} />
      <div className="agent-result-card__grid">
        <section>
          <h4>发现</h4>
          {result.findings.length > 0 ? (
            <ul>
              {result.findings.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="inline-empty">暂无发现记录</p>
          )}
        </section>
        <section>
          <h4>建议行动（不会自动执行）</h4>
          {result.actions.length > 0 ? (
            <ul>
              {result.actions.map((item, index) => (
                <li key={`${index}-${item}`}>{item}</li>
              ))}
            </ul>
          ) : (
            <p className="inline-empty">暂无行动建议</p>
          )}
        </section>
      </div>
      <section>
        <h4>依据</h4>
        <EvidenceList items={result.evidence} emptyText={evidenceEmptyText} />
      </section>
      <section>
        <h4>不确定项</h4>
        <UncertaintyList items={result.uncertainties} />
      </section>
      <footer className="agent-result-card__trace">
        trace_id：<code>{result.trace_id}</code>
      </footer>
    </article>
  )
}
