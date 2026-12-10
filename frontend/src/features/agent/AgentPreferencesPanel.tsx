import { SaveOutlined } from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button, Checkbox, Collapse, Input, Select } from 'antd'
import { useEffect, useState } from 'react'
import { getAgentPreferences, putAgentPreferences } from '@/api/agent'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'

type Preferences = components['schemas']['AgentPreferences']

/** 长期偏好只在本人明确勾选确认后保存；两项均允许清空。 */
export function AgentPreferencesPanel() {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const queryClient = useQueryClient()
  const [reminderTime, setReminderTime] = useState('')
  const [addressStyle, setAddressStyle] = useState<Preferences['address_style']>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [saved, setSaved] = useState(false)
  const queryKey = ['agent-preferences', userId, memberId] as const
  const query = useQuery({
    queryKey,
    queryFn: () => getAgentPreferences(memberId!),
    enabled: Boolean(memberId),
    staleTime: 0,
  })

  useEffect(() => {
    setReminderTime(query.data?.reminder_time ?? '')
    setAddressStyle(query.data?.address_style ?? null)
  }, [query.data])

  useEffect(() => {
    setConfirmed(false)
    setSaved(false)
  }, [memberId, userId])

  const mutation = useMutation({
    mutationFn: (body: Preferences) => putAgentPreferences(memberId!, body),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data)
      setConfirmed(false)
      setSaved(true)
    },
  })
  const error = query.error ?? mutation.error
  const errorView = error ? toErrorViewModel(error) : null

  return (
    <Collapse
      className="agent-preferences"
      ghost
      items={[
        {
          key: 'preferences',
          label: '长期展示偏好（可选）',
          children: (
            <div className="agent-preferences__body">
              <p>提醒时间按 Asia/Shanghai 保存，仅作为展示偏好，不修改既有提醒计划。</p>
              {errorView?.permission ? (
                <Alert type="warning" showIcon message="当前账号不能读取或修改该成员的长期偏好" />
              ) : null}
              {error && !errorView?.permission ? (
                <Alert type="error" showIcon message={errorView?.message} description={errorView?.requestId} />
              ) : null}
              <div className="agent-preferences__fields">
                <label>
                  <span>提醒时间</span>
                  <Input
                    aria-label="Agent 提醒时间"
                    type="time"
                    value={reminderTime}
                    disabled={query.isLoading || errorView?.permission}
                    onChange={(event) => {
                      setReminderTime(event.target.value)
                      setSaved(false)
                    }}
                  />
                </label>
                <label>
                  <span>称呼风格</span>
                  <Select
                    aria-label="Agent 称呼风格"
                    value={addressStyle}
                    allowClear
                    placeholder="未设置"
                    disabled={query.isLoading || errorView?.permission}
                    options={[
                      { value: 'polite', label: '礼貌' },
                      { value: 'neutral', label: '简洁中性' },
                    ]}
                    onChange={(value: Preferences['address_style']) => {
                      setAddressStyle(value ?? null)
                      setSaved(false)
                    }}
                  />
                </label>
              </div>
              <Checkbox
                checked={confirmed}
                disabled={errorView?.permission}
                onChange={(event) => setConfirmed(event.target.checked)}
              >
                我确认将以上称呼与时间保存为该成员的长期偏好
              </Checkbox>
              <div className="agent-preferences__actions">
                <Button
                  icon={<SaveOutlined />}
                  disabled={!confirmed || errorView?.permission}
                  loading={mutation.isPending}
                  onClick={() =>
                    mutation.mutate({
                      reminder_time: reminderTime || null,
                      address_style: addressStyle ?? null,
                    })
                  }
                >
                  保存偏好
                </Button>
                {saved ? <span role="status">偏好已保存</span> : null}
              </div>
            </div>
          ),
        },
      ]}
    />
  )
}
