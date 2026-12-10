import { Alert, Tag } from 'antd'
import type { components } from '@/types/api'

export function FollowUpSummaryCard({ result }: { result: components['schemas']['FollowUpQuestionnaireResult'] }) {
  const summary = result.summary
  return (
    <article className="followup-summary-card" aria-label="随访摘要">
      <div className="followup-summary-card__heading"><div><span>服务端结构化摘要</span><h3>随访问卷已完成</h3></div><Tag color="success">{result.status}</Tag></div>
      <dl>
        <div><dt>是否按计划监测</dt><dd>{summary.monitored_as_planned ? '是' : '否'}</dd></div>
        <div><dt>是否已安排复查</dt><dd>{summary.review_scheduled ? '是' : '否'}</dd></div>
      </dl>
      <section><h4>待咨询医生问题</h4>{summary.concerns_for_doctor.length ? <ul>{summary.concerns_for_doctor.map((concern) => <li key={concern}>{concern}</li>)}</ul> : <p>暂无待咨询问题</p>}</section>
      {summary.need_human_review ? <Alert type="warning" showIcon message="需要人工复核" description={summary.review_note || '医学决策需由医生确认'} /> : <Alert type="info" showIcon message={summary.review_note || '摘要已记录'} />}
      <small>follow_up_id：{result.follow_up_id}</small>
    </article>
  )
}
