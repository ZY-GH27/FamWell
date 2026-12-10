import { CheckCircleFilled, SearchOutlined } from '@ant-design/icons'
import { Alert, Button, Input, Tag } from 'antd'
import type { DrugCandidate } from '@/api/medication'
import { ErrorState } from '@/components/ErrorState'
import { toErrorViewModel } from '@/utils/errors'

export function DrugCandidatePicker({
  query,
  onQueryChange,
  onSearch,
  candidates,
  selectedDrugId,
  onSelect,
  searching = false,
  searched = false,
  error,
  disabled = false,
  currentSelectionLabel,
}: {
  query: string
  onQueryChange: (value: string) => void
  onSearch: () => void
  candidates: DrugCandidate[]
  selectedDrugId: string | null
  onSelect: (candidate: DrugCandidate) => void
  searching?: boolean
  searched?: boolean
  error?: unknown
  disabled?: boolean
  currentSelectionLabel?: string
}) {
  return (
    <div className="drug-candidate-picker">
      <div className="drug-search-row">
        <Input
          aria-label="药品名称"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onPressEnter={() => {
            if (query.trim()) onSearch()
          }}
          placeholder="输入药名，查找通用名、商品名与规格"
          disabled={disabled}
          maxLength={100}
        />
        <Button
          icon={<SearchOutlined />}
          onClick={onSearch}
          loading={searching}
          disabled={disabled || !query.trim()}
        >
          查找候选药品
        </Button>
      </div>
      <p className="field-help">即使只有一个候选，也必须由你点击选择；系统不会自动选定药品或规格。</p>
      {selectedDrugId && !candidates.some((item) => item.drug_id === selectedDrugId) ? (
        <Alert
          type="success"
          showIcon
          message="已保留当前手工选择的药品"
          description={`${currentSelectionLabel ?? '当前药品'} · drug_id：${selectedDrugId}`}
        />
      ) : null}
      {error ? (
        <ErrorState
          message={toErrorViewModel(error).message}
          requestId={toErrorViewModel(error).requestId}
          timeout={toErrorViewModel(error).timeout}
          onRetry={onSearch}
        />
      ) : null}
      {!error && searched && candidates.length === 0 ? (
        <Alert
          type="info"
          showIcon
          message="未找到匹配候选"
          description="可以先保存不含 drug_id 的医嘱草稿；确认前仍需重新查找并手工选择药品。"
        />
      ) : null}
      {candidates.length > 0 ? (
        <div className="drug-candidate-list" role="group" aria-label="药品候选列表">
          {candidates.map((candidate) => {
            const selected = candidate.drug_id === selectedDrugId
            const name = `${candidate.generic_name} ${candidate.strength}`
            return (
              <button
                type="button"
                className={`drug-candidate${selected ? ' is-selected' : ''}`}
                key={candidate.drug_id}
                aria-pressed={selected}
                aria-label={`选择 ${name}，商品名 ${candidate.brand_name}`}
                onClick={() => onSelect(candidate)}
                disabled={disabled}
              >
                <span className="drug-candidate__top">
                  <span>
                    <strong>{name}</strong>
                    <small>{candidate.brand_name}</small>
                  </span>
                  {selected ? <Tag icon={<CheckCircleFilled />} color="success">已手工选择</Tag> : <Tag>待选择</Tag>}
                </span>
                <span className="drug-candidate__facts">
                  <span><b>规格</b>{candidate.strength}</span>
                  <span><b>剂型</b>{candidate.dosage_form}</span>
                  <span><b>成分</b>{candidate.ingredients.join('、') || '未知'}</span>
                </span>
                <span className="drug-candidate__source">
                  来源：{candidate.evidence.title} · 第 {candidate.evidence.section} 节
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
