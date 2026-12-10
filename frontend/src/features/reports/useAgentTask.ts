import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { getAgentTask, streamAgentEvents, type AgentSseEvent } from '@/api/agent'
import { BusinessError } from '@/api/client'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import { toErrorViewModel } from '@/utils/errors'

type AgentTask = components['schemas']['AgentTask']
type AgentTaskPatch = Partial<AgentTask>

export const REPORT_STALL_NOTICE_MS = 45_000
export const AGENT_POLL_INTERVAL_MS = 4_000

function terminal(task: AgentTask | null): boolean {
  return Boolean(
    task && ['completed', 'failed', 'need_confirmation'].includes(task.status),
  )
}

function patchFromEvent(event: AgentSseEvent): AgentTaskPatch {
  if (event.event === 'progress') {
    return { status: event.data.status, progress: event.data.progress }
  }
  if (event.event === 'completed') {
    return {
      status: 'completed',
      progress: 100,
      result: event.data.result,
      failure: null,
    }
  }
  return { status: 'failed', failure: event.data.failure, result: null }
}

/** SSE 优先；断流后 GET 补齐 completion/subtasks，重连期间持续轮询同一 task_id。 */
export function useAgentTask(taskId: string | null | undefined, enabled = true) {
  const queryClient = useQueryClient()
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const [patch, setPatch] = useState<AgentTaskPatch>({})
  const [streamError, setStreamError] = useState<unknown>(null)
  const [connected, setConnected] = useState(false)
  const [polling, setPolling] = useState(false)
  const [stalled, setStalled] = useState(false)
  const [verificationError, setVerificationError] = useState<unknown>(null)
  const [attempt, setAttempt] = useState(0)
  const queryKey = ['report', 'agent-task', userId, memberId, taskId] as const
  const query = useQuery({
    queryKey,
    queryFn: () => getAgentTask(taskId!),
    enabled: Boolean(enabled && taskId),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    // 终态也每 4 秒复核权限；权限错误立即停止，避免撤权后继续展示旧结果。
    refetchInterval: (current) =>
      toErrorViewModel(current.state.error).permission ? false : AGENT_POLL_INTERVAL_MS,
  })
  const task = useMemo(
    () => (query.data ? { ...query.data, ...patch } : null),
    [patch, query.data],
  )
  const queryPermission = toErrorViewModel(query.error).permission

  useEffect(() => {
    setPatch({})
    setStreamError(null)
    setVerificationError(null)
    setConnected(false)
    setPolling(false)
    setStalled(false)
  }, [taskId, memberId, userId])

  useEffect(() => {
    if (query.data && !query.isError) setVerificationError(null)
  }, [query.data, query.isError])

  useEffect(() => {
    // 首次 GET 尚未返回时不知道任务状态；已完成／待确认任务不再建立无效 SSE，失败任务仍恢复原任务流。
    const settled = task && ['completed', 'need_confirmation'].includes(task.status)
    if (!enabled || !taskId || query.isLoading || queryPermission || (attempt === 0 && settled)) return
    const controller = new AbortController()
    let disposed = false
    let finished = false
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined
    let lastEventId = ''
    const stallTimer = setTimeout(() => {
      if (!disposed && !finished) setStalled(true)
    }, REPORT_STALL_NOTICE_MS)

    /** 心跳 EOF 与连接错误都立即查询原任务，确保补齐终态、部分完成和子任务。 */
    const recoverLatest = async (): Promise<boolean> => {
      try {
        const latest = await getAgentTask(taskId)
        if (disposed) return true
        queryClient.setQueryData(queryKey, latest)
        setPatch({})
        setVerificationError(null)
        if (terminal(latest)) {
          finished = true
          setStalled(false)
          setPolling(false)
          setStreamError(null)
          void queryClient.invalidateQueries({ queryKey: ['report', 'detail'] })
          void queryClient.invalidateQueries({ queryKey: ['report', 'trends'] })
          void queryClient.invalidateQueries({ queryKey: ['reports'] })
          if (latest.status === 'completed' || latest.status === 'failed') {
            void queryClient.invalidateQueries({ queryKey: ['followUps'] })
            void queryClient.invalidateQueries({ queryKey: ['contract-page'] })
          }
          return true
        }
      } catch (fallbackError) {
        if (disposed) return true
        setStreamError(fallbackError)
        setVerificationError(fallbackError)
        const permission = toErrorViewModel(fallbackError).permission
        setPolling(!permission)
        return permission
      }
      return false
    }

    const connect = async () => {
      let reconnectDelay = 1_500
      try {
        await streamAgentEvents(taskId, {
          signal: controller.signal,
          lastEventId,
          onEvent: (event) => {
            if (disposed) return
            if (event.id) lastEventId = event.id
            setConnected(true)
            setPolling(false)
            const nextPatch = patchFromEvent(event)
            setPatch((current) => ({ ...current, ...nextPatch }))
            setStreamError(null)
            if (event.event === 'completed' || event.event === 'failed') {
              finished = true
              setStalled(false)
              void queryClient.invalidateQueries({
                queryKey: ['report'],
                predicate: (trackedQuery) => trackedQuery.queryKey[1] !== 'agent-task',
              })
              void queryClient.invalidateQueries({ queryKey: ['reports'] })
              void queryClient.invalidateQueries({ queryKey: ['followUps'] })
              void queryClient.invalidateQueries({ queryKey: ['contract-page'] })
            }
            if (event.event === 'progress' && event.data.status === 'need_confirmation') {
              finished = true
              setStalled(false)
              void queryClient.invalidateQueries({
                queryKey: ['report'],
                predicate: (trackedQuery) => trackedQuery.queryKey[1] !== 'agent-task',
              })
              void queryClient.invalidateQueries({ queryKey: ['reports'] })
            }
          },
        })
        if (finished) {
          if (!disposed) {
            setConnected(false)
            setPolling(false)
            void query.refetch()
          }
          return
        }
        if (disposed) return
        setConnected(false)
        setPolling(true)
        setStreamError(new Error('事件流已结束，正在通过查询恢复'))
      } catch (error) {
        if (disposed || controller.signal.aborted) return
        reconnectDelay = 2_000
        setConnected(false)
        setPolling(true)
        setStreamError(error)
      }

      const shouldStop = await recoverLatest()
      if (!disposed && !finished && !shouldStop) {
        reconnectTimer = setTimeout(() => void connect(), reconnectDelay)
      }
    }

    void connect()
    return () => {
      disposed = true
      controller.abort()
      clearTimeout(stallTimer)
      if (reconnectTimer) clearTimeout(reconnectTimer)
    }
    // 权限错误、首次状态就绪、任务／账号／成员变化或显式重试时重建／关闭流。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskId, memberId, userId, enabled, attempt, query.isLoading, queryPermission])

  const error = query.error ?? streamError
  const permission = error ? toErrorViewModel(error).permission : false
  const hardError =
    error instanceof BusinessError && error.httpStatus && error.httpStatus >= 500
      ? null
      : permission
        ? error
        : null

  return {
    task,
    query,
    error: hardError,
    streamError,
    verificationError: query.error ?? verificationError,
    connected,
    polling: polling && !terminal(task),
    stalled: stalled && !terminal(task),
    retryStream: () => {
      setStreamError(null)
      setVerificationError(null)
      setStalled(false)
      setPolling(false)
      setAttempt((value) => value + 1)
      void query.refetch()
    },
  }
}
