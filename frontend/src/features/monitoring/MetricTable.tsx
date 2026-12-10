import { Button, Table, type TableColumnsType } from 'antd'
import { RiskTag } from '@/components/RiskTag'
import { SimulatedBadge } from '@/components/SimulatedBadge'
import { UnitValue } from '@/components/UnitValue'
import { formatDateTime } from '@/utils/time'
import { formatMeasurementCondition, type Metric } from './monitoringUtils'

export function MetricTable({
  items,
  loading = false,
  onExplain,
  explainingId,
}: {
  items: Metric[]
  loading?: boolean
  onExplain?: (metric: Metric) => void
  explainingId?: string
}) {
  const columns: TableColumnsType<Metric> = [
    {
      title: '测量时间',
      dataIndex: 'measured_at',
      width: 168,
      render: (value: string) => formatDateTime(value),
    },
    {
      title: '指标与原值',
      key: 'value',
      width: 180,
      render: (_, metric) => (
        <div className="metric-value-cell">
          <strong>{metric.metric_name}</strong>
          <UnitValue value={metric.value} unit={metric.unit} />
        </div>
      ),
    },
    {
      title: '测量条件',
      key: 'condition',
      width: 150,
      render: (_, metric) => formatMeasurementCondition(metric),
    },
    {
      title: '来源',
      dataIndex: 'source',
      width: 118,
      render: (source: Metric['source']) =>
        source === 'simulated_device' ? <SimulatedBadge /> : '手动录入',
    },
    {
      title: '规则风险与质量',
      key: 'risk',
      width: 280,
      render: (_, metric) => (
        <div className="metric-risk-cell">
          <RiskTag level={metric.risk_level} />
          {metric.risk_alert?.message ? <span>{metric.risk_alert.message}</span> : null}
          {metric.quality?.warnings?.map((warning) => <span key={warning}>{warning}</span>)}
          {metric.duplicate ? <span>5 分钟内存在相同记录，已合并，未重复写入</span> : null}
        </div>
      ),
    },
  ]

  if (onExplain) {
    columns.push({
      title: '操作',
      key: 'action',
      fixed: 'right',
      width: 142,
      render: (_, metric) => (
        <Button
          size="small"
          disabled={metric.risk_level === 'emergency'}
          loading={explainingId === metric.metric_id}
          onClick={() => onExplain(metric)}
        >
          解释规则结果
        </Button>
      ),
    })
  }

  return (
    <Table
      className="care-table"
      rowKey="metric_id"
      columns={columns}
      dataSource={items}
      loading={loading}
      pagination={false}
      scroll={{ x: 1060 }}
      locale={{ emptyText: '当前页暂无记录' }}
    />
  )
}
