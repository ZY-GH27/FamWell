import type { components, operations } from '@/types/api'
import { request } from './client'

export function createMetric(body: components['schemas']['MetricCreateRequest']) {
  return request<components['schemas']['Metric']>({
    url: '/metrics',
    method: 'POST',
    data: body,
  })
}

export function listMetrics(params: operations['list_metrics']['parameters']['query']) {
  return request<components['schemas']['MetricPage']>({
    url: '/metrics',
    method: 'GET',
    params,
  })
}

export function getMetricTrends(
  params: operations['get_metric_trends']['parameters']['query'],
) {
  return request<components['schemas']['MetricTrend']>({
    url: '/metrics/trends',
    method: 'GET',
    params,
  })
}

export type SimulationRequest =
  operations['preview_simulated_metrics']['requestBody']['content']['application/json']

export function previewSimulatedMetrics(body: SimulationRequest) {
  return request<components['schemas']['DeviceSimulation']>({
    url: '/metrics/simulation',
    method: 'POST',
    data: body,
  })
}

export type MonitorAgentRequest =
  operations['create_monitor_agent_task']['requestBody']['content']['application/json']

export function explainMetric(body: MonitorAgentRequest) {
  return request<components['schemas']['AgentResult']>({
    url: '/monitoring/agent',
    method: 'POST',
    data: body,
    timeout: 60_000,
  })
}
