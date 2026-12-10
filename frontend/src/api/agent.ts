import { AGENT_TIMEOUT, API_BASE_URL } from '@/config/api'
import { useSessionStore } from '@/stores/session'
import type { components } from '@/types/api'
import {
  BusinessError,
  createBusinessError,
  handleBusinessError,
  request,
} from './client'

export function createAgentTask(body: components['schemas']['AgentTaskCreateRequest']) {
  return request<components['schemas']['AgentTaskResponse']['data']>({
    url: '/agent/tasks',
    method: 'POST',
    data: body,
    timeout: AGENT_TIMEOUT,
  })
}

export function getAgentTask(taskId: string) {
  return request<components['schemas']['AgentTaskResponse']['data']>({
    url: `/agent/tasks/${encodeURIComponent(taskId)}`,
    method: 'GET',
    timeout: AGENT_TIMEOUT,
  })
}

export function getAgentTaskTrace(taskId: string) {
  return request<components['schemas']['TraceResponse']['data']>({
    url: `/agent/tasks/${encodeURIComponent(taskId)}/trace`,
    method: 'GET',
    timeout: AGENT_TIMEOUT,
  })
}

export function getAgentPreferences(memberId: string) {
  return request<components['schemas']['AgentPreferencesResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/agent-preferences`,
    method: 'GET',
  })
}

export function putAgentPreferences(
  memberId: string,
  body: components['schemas']['AgentPreferences'],
) {
  return request<components['schemas']['AgentPreferencesResponse']['data']>({
    url: `/members/${encodeURIComponent(memberId)}/agent-preferences`,
    method: 'PUT',
    data: body,
  })
}

export type AgentSseEvent = components['schemas']['SseEvent']

interface AgentEventStreamOptions {
  onEvent: (event: AgentSseEvent) => void | Promise<void>
  lastEventId?: string
  signal?: AbortSignal
}

function parseEventFrame(frame: string): AgentSseEvent | undefined {
  let event = 'message'
  let id = ''
  const data: string[] = []
  for (const line of frame.split(/\r?\n/)) {
    if (!line || line.startsWith(':')) continue
    const separator = line.indexOf(':')
    const field = separator >= 0 ? line.slice(0, separator) : line
    const value = separator >= 0 ? line.slice(separator + 1).replace(/^ /, '') : ''
    if (field === 'event') event = value
    if (field === 'id') id = value
    if (field === 'data') data.push(value)
  }
  if (data.length === 0) return undefined
  return { event, id, data: JSON.parse(data.join('\n')) } as AgentSseEvent
}

function isTerminalEvent(event: AgentSseEvent): boolean {
  if (event.event === 'completed' || event.event === 'failed') return true
  return event.event === 'progress' && event.data.status === 'need_confirmation'
}

/** 使用 fetch 携带 Authorization，支持 Last-Event-ID 恢复，并在业务终态主动关闭。 */
export async function streamAgentEvents(
  taskId: string,
  { onEvent, lastEventId, signal }: AgentEventStreamOptions,
): Promise<void> {
  const controller = new AbortController()
  let timedOut = false
  const abortFromOutside = () => controller.abort()
  signal?.addEventListener('abort', abortFromOutside, { once: true })
  const timeout = globalThis.setTimeout(() => {
    timedOut = true
    controller.abort()
  }, AGENT_TIMEOUT)
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined

  try {
    const token = useSessionStore.getState().accessToken
    const headers = new Headers({ Accept: 'text/event-stream' })
    if (token) headers.set('Authorization', `Bearer ${token}`)
    if (lastEventId) headers.set('Last-Event-ID', lastEventId)
    const response = await fetch(
      `${API_BASE_URL}/agent/tasks/${encodeURIComponent(taskId)}/events`,
      { headers, credentials: 'include', signal: controller.signal },
    )
    if (!response.ok) {
      const payload: unknown = await response.json().catch(() => undefined)
      const error = createBusinessError(
        payload,
        response.status,
        response.headers.get('x-request-id') ?? undefined,
      )
      if (error) {
        handleBusinessError(error)
        throw error
      }
      throw new Error(`事件流连接失败（HTTP ${response.status}）`)
    }
    if (!response.body) throw new Error('事件流响应为空')

    reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done }).replace(/\r\n/g, '\n')
      const frames = buffer.split('\n\n')
      buffer = frames.pop() ?? ''
      for (const frame of frames) {
        const event = parseEventFrame(frame)
        if (!event) continue
        await onEvent(event)
        if (isTerminalEvent(event)) return
      }
      if (done) return
    }
  } catch (error) {
    if (timedOut) throw new BusinessError(70002, 'Agent 任务超时', undefined, {}, 504)
    throw error
  } finally {
    globalThis.clearTimeout(timeout)
    signal?.removeEventListener('abort', abortFromOutside)
    if (reader) await reader.cancel().catch(() => undefined)
  }
}
