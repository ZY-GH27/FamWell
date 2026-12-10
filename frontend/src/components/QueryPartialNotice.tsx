import { PartialSuccess } from './PartialSuccess'

export function QueryPartialNotice({
  total,
  itemCount,
  noun = '记录',
}: {
  total?: number
  itemCount: number
  noun?: string
}) {
  if (typeof total !== 'number' || total <= itemCount) return null
  return (
    <PartialSuccess
      description={`当前已加载 ${itemCount} / ${total} 条${noun}，其余${noun}尚未加载；页面不会用合成数据补齐。`}
    />
  )
}
