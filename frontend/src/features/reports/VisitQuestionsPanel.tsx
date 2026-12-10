import { CheckOutlined, DeleteOutlined, PlusOutlined, QuestionCircleOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, App as AntdApp, Button, Input, Tag } from 'antd'
import { useEffect, useState } from 'react'
import { getVisitQuestions, updateVisitQuestions } from '@/api/report'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { PageLoading } from '@/components/PageLoading'
import { toErrorViewModel } from '@/utils/errors'

export function VisitQuestionsPanel({
  reportId,
  memberId,
  canWrite,
}: {
  reportId: string
  memberId: string
  canWrite: boolean
}) {
  const queryClient = useQueryClient()
  const { message } = AntdApp.useApp()
  const [items, setItems] = useState<string[]>([])
  const [confirmed, setConfirmed] = useState(false)
  const query = useQuery({
    queryKey: ['report', 'visit-questions', memberId, reportId],
    queryFn: () => getVisitQuestions(reportId),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useEffect(() => {
    if (!query.data) return
    setItems(query.data.items)
    setConfirmed(query.data.confirmed)
  }, [query.data])
  const mutation = useMutation({
    mutationFn: () => updateVisitQuestions(reportId, {
      items: items.map((item) => item.trim()).filter(Boolean),
      confirmed: true,
    }),
    onSuccess: async (data) => {
      setItems(data.items)
      setConfirmed(true)
      await queryClient.invalidateQueries({ queryKey: ['report', 'visit-questions', memberId, reportId] })
      message.success('就诊问题清单已确认')
    },
  })

  return (
    <section className="visit-questions-panel" aria-label="就诊问题清单">
      <div className="surface-heading">
        <div><h3><QuestionCircleOutlined /> 就诊问题清单</h3><p>系统生成的问题只是草稿，可增删编辑；确认不代表自动向医生发送。</p></div>
        {confirmed ? <Tag color="success" icon={<CheckOutlined />}>已确认</Tag> : <Tag>待确认</Tag>}
      </div>
      {query.isLoading || query.isFetching ? <PageLoading label="正在读取就诊问题" /> : query.isError ? (
        <ErrorState message={toErrorViewModel(query.error).message} requestId={toErrorViewModel(query.error).requestId} timeout={toErrorViewModel(query.error).timeout} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {items.length === 0 ? <EmptyState compact title="暂无就诊问题草稿" description="可以按实际就诊需要手动添加，系统不会虚构症状或病史。" /> : null}
          <div className="visit-question-list">
            {items.map((item, index) => (
              <div className="visit-question-row" key={`${index}-${query.dataUpdatedAt}`}>
                <span>{String(index + 1).padStart(2, '0')}</span>
                {canWrite ? (
                  <>
                    <Input.TextArea
                      aria-label={`就诊问题 ${index + 1}`}
                      value={item}
                      maxLength={200}
                      autoSize={{ minRows: 1, maxRows: 3 }}
                      onChange={(event) => {
                        setItems((current) => current.map((value, itemIndex) => itemIndex === index ? event.target.value : value))
                        setConfirmed(false)
                      }}
                    />
                    <Button type="text" danger icon={<DeleteOutlined />} aria-label={`删除就诊问题 ${index + 1}`} onClick={() => {
                      setItems((current) => current.filter((_, itemIndex) => itemIndex !== index))
                      setConfirmed(false)
                    }} />
                  </>
                ) : <p>{item}</p>}
              </div>
            ))}
          </div>
          {canWrite ? (
            <div className="visit-question-actions">
              <Button icon={<PlusOutlined />} disabled={items.length >= 30} onClick={() => {
                setItems((current) => [...current, ''])
                setConfirmed(false)
              }}>添加问题</Button>
              <Button type="primary" icon={<CheckOutlined />} loading={mutation.isPending} disabled={items.some((item) => !item.trim())} onClick={() => mutation.mutate()}>
                确认问题清单{items.length ? `（${items.length}）` : ''}
              </Button>
            </div>
          ) : null}
        </>
      )}
      {mutation.error ? <Alert type="error" showIcon message={toErrorViewModel(mutation.error).message} /> : null}
    </section>
  )
}
