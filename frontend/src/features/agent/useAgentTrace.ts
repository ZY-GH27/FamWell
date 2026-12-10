import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { getAgentTaskTrace } from '@/api/agent'
import { useSessionStore } from '@/stores/session'
import { toErrorViewModel } from '@/utils/errors'

/** Trace 仅按当前账号、成员和任务缓存；失权后立即移除，避免投屏残留。 */
export function useAgentTrace(taskId: string | null | undefined, active = false) {
  const memberId = useSessionStore((state) => state.currentMemberId)
  const userId = useSessionStore((state) => state.currentUser?.user_id)
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: ['agent-trace', userId, memberId, taskId],
    queryFn: () => getAgentTaskTrace(taskId!),
    enabled: Boolean(taskId && memberId),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchInterval: active
      ? (current) => toErrorViewModel(current.state.error).permission ? false : 4_000
      : false,
    retry: (failureCount, error) =>
      failureCount < 1 && !toErrorViewModel(error).permission,
  })
  const permission = toErrorViewModel(query.error).permission

  useEffect(() => {
    if (!permission) return
    queryClient.removeQueries({ queryKey: ['agent-trace'], type: 'inactive' })
    queryClient.removeQueries({ queryKey: ['report', 'agent-task'], type: 'inactive' })
  }, [permission, queryClient])

  return query
}
