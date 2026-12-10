import { BookOutlined, LinkOutlined } from '@ant-design/icons'
import { Collapse } from 'antd'
import type { EvidenceViewItem } from '@/types/views'

export function EvidenceList({
  items,
  emptyText = '暂无医学依据记录',
}: {
  items: EvidenceViewItem[]
  emptyText?: string
}) {
  if (items.length === 0) {
    return <p className="inline-empty">{emptyText}</p>
  }
  return (
    <Collapse
      className="evidence-collapse"
      ghost
      items={items.map((item, index) => ({
        key: `${item.source_id}-${item.section}-${index}`,
        label: (
          <span className="evidence-list__label">
            <BookOutlined aria-hidden="true" />
            <strong>{item.title}</strong>
          </span>
        ),
        children: (
          <div className="evidence-list__content">
            <p>
              来源标识：{item.source_id} · 章节：{item.section}
            </p>
            <blockquote>{item.excerpt}</blockquote>
            {item.url?.startsWith('https://') ? (
              <a href={item.url} target="_blank" rel="noreferrer">
                <LinkOutlined aria-hidden="true" /> 查看来源
              </a>
            ) : (
              <span>公开链接：未知</span>
            )}
          </div>
        ),
      }))}
    />
  )
}
