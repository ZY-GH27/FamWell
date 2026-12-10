export function UncertaintyList({ items }: { items: string[] }) {
  if (items.length === 0) {
    return <p className="inline-empty">暂无不确定信息记录</p>
  }
  return (
    <ul className="uncertainty-list" aria-label="不确定信息">
      {items.map((item, index) => (
        <li key={`${index}-${item}`}>{item}</li>
      ))}
    </ul>
  )
}
