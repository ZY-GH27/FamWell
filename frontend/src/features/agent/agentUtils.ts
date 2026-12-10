import type { components } from '@/types/api'

export type AgentWorkflow = components['schemas']['AgentTaskCreateRequest']['workflow']
export type AgentTask = components['schemas']['AgentTask']
export type AgentTrace = components['schemas']['Trace']
export type TraceEvent = components['schemas']['TraceEvent']

export interface WorkflowDefinition {
  value: AgentWorkflow
  label: string
  shortLabel: string
  description: string
  referenceLabel: string
  referenceEmpty: string
  specialist: string
}

export const workflowDefinitions: Record<AgentWorkflow, WorkflowDefinition> = {
  report_to_followup: {
    value: 'report_to_followup',
    label: '报告解读与复查准备',
    shortLabel: '报告到复查',
    description: '解读已确认报告，整理异常发现、医学依据与待咨询问题。',
    referenceLabel: '选择已确认报告',
    referenceEmpty: '当前成员暂无已确认报告，请先完成 OCR 核对。',
    specialist: '体检解读 Agent · 慢病管理 Agent',
  },
  instruction_to_medication: {
    value: 'instruction_to_medication',
    label: '用药安全说明',
    shortLabel: '医嘱到服药',
    description: '解释既有医嘱与安全初筛结果，不调整剂量、停药或续方。',
    referenceLabel: '选择已有医嘱',
    referenceEmpty: '当前成员暂无医嘱记录，请先录入并核对医嘱。',
    specialist: '用药安全 Agent',
  },
  metric_to_visit_prep: {
    value: 'metric_to_visit_prep',
    label: '监测分析与就诊准备',
    shortLabel: '监测到就诊',
    description: '结合测量记录与前置规则，整理趋势解释和就诊准备事项。',
    referenceLabel: '选择监测记录',
    referenceEmpty: '当前成员暂无监测记录，请先完成一次带单位的测量。',
    specialist: '监测预警 Agent · 慢病管理 Agent',
  },
}

export const workflowOrder = Object.keys(workflowDefinitions) as AgentWorkflow[]

export function workflowLabel(workflow: AgentTask['workflow']): string {
  if (workflow === 'followup_to_visit_prep') return '随访到就诊准备'
  return workflowDefinitions[workflow].shortLabel
}

export const traceStepLabels: Record<TraceEvent['step'], string> = {
  authorization: '核验成员与授权',
  rules: '执行前置安全规则',
  tool: '调用确定性工具',
  retrieval: '检索知识依据',
  model: '专科 Agent 分析',
  summary: '汇总结构化结果',
}

const toolLabels: Record<string, string> = {
  check_access: '权限核验工具',
  medication_screening: '用药初筛工具',
  screen_medication: '用药初筛工具',
  compute_trend: '趋势计算工具',
  create_follow_up_draft: '复查草稿工具',
}

export function traceEventTitle(event: TraceEvent): string {
  if (event.step === 'tool' && event.tool_name) {
    const label = toolLabels[event.tool_name] ?? event.tool_name
    return event.status === 'started' ? `正在调用${label}` : label
  }
  if (event.step === 'model' && event.agent_name) return `${event.agent_name} 结构化分析`
  return traceStepLabels[event.step]
}

export const traceStatusLabels: Record<TraceEvent['status'], string> = {
  started: '进行中',
  completed: '已完成',
  failed: '失败',
  skipped: '已跳过',
}

export const subtaskLabels: Record<components['schemas']['AgentSubtask']['name'], string> = {
  report_agent: '体检解读 Agent',
  medication_agent: '用药安全 Agent',
  monitor_agent: '监测预警 Agent',
  chronic_agent: '慢病管理 Agent',
}

export function unknownIfNull(value: string | number | null | undefined): string | number {
  return value === null || value === undefined || value === '' ? '未知' : value
}
