import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createAgentTask, getAgentTask, getAgentTaskTrace } from '../../src/api/agent'
import { request } from '../../src/api/client'
import { createFamily, getFamilyDashboard } from '../../src/api/family'
import { createFollowUp, getFollowUps } from '../../src/api/followup'
import {
  createMedication,
  createMedicationCheckin,
  getMedicationPlans,
} from '../../src/api/medication'
import { createMetric, getMetricTrends } from '../../src/api/metric'
import { confirmReport, getReport, uploadReport } from '../../src/api/report'

vi.mock('../../src/api/client', () => ({ request: vi.fn() }))

const requestMock = vi.mocked(request)
const uuid = '123e4567-e89b-42d3-a456-426614174000'

beforeEach(() => {
  requestMock.mockReset()
  requestMock.mockResolvedValue(undefined as never)
})

describe('家庭接口', () => {
  it('创建家庭', async () => {
    const body = { name: '合成测试家庭' }
    await createFamily(body)
    expect(requestMock).toHaveBeenCalledWith({
      url: '/families',
      method: 'POST',
      data: body,
    })
  })

  it('读取家庭 Dashboard', async () => {
    await getFamilyDashboard(uuid)
    expect(requestMock).toHaveBeenCalledWith({
      url: `/families/${uuid}/dashboard`,
      method: 'GET',
    })
  })
})

describe('报告接口', () => {
  it('multipart 上传使用契约字段并返回首个独立任务', async () => {
    const file = new File(['synthetic'], 'synthetic-report.png', { type: 'image/png' })
    const task = { report_id: uuid, task_id: uuid, status: 'uploaded' as const }
    requestMock.mockResolvedValue({ items: [task] })
    await expect(uploadReport({ family_id: uuid, member_id: uuid, file })).resolves.toEqual(task)
    const config = requestMock.mock.calls[0]?.[0]
    expect(config?.url).toBe('/reports/upload')
    expect(config?.method).toBe('POST')
    expect(config?.data).toBeInstanceOf(FormData)
    const data = config?.data as FormData
    expect(data.get('family_id')).toBe(uuid)
    expect(data.get('member_id')).toBe(uuid)
    expect(data.getAll('files')).toEqual([file])
    expect(data.get('file')).toBeNull()
  })

  it('上传响应缺少任务时明确失败', async () => {
    requestMock.mockResolvedValue({ items: [] })
    const file = new File(['synthetic'], 'synthetic-report.png', { type: 'image/png' })
    await expect(uploadReport({ family_id: uuid, member_id: uuid, file })).rejects.toThrow('上传响应未返回报告任务')
  })

  it('读取与确认报告', async () => {
    await getReport(uuid)
    const confirmation = { report_date: '2026-01-01', fields: [] }
    await confirmReport(uuid, confirmation)
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: `/reports/${uuid}`,
      method: 'GET',
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: `/reports/${uuid}/confirm`,
      method: 'POST',
      data: confirmation,
    })
  })
})

describe('用药接口', () => {
  it('创建医嘱时要求用户确认', async () => {
    const body = {
      family_id: uuid,
      member_id: uuid,
      name: '合成药品',
      instruction_confirmed: true as const,
    }
    await createMedication(body)
    expect(requestMock).toHaveBeenCalledWith({
      url: '/medications',
      method: 'POST',
      data: body,
    })
  })

  it('读取计划并提交打卡', async () => {
    await getMedicationPlans(uuid)
    const body = {
      plan_id: uuid,
      scheduled_at: '2026-01-01T00:00:00Z',
      status: 'taken' as const,
    }
    await createMedicationCheckin(body)
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: `/medication-plans/${uuid}`,
      method: 'GET',
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: '/medication-checkins',
      method: 'POST',
      data: body,
    })
  })
})

describe('监测接口', () => {
  it('录入带单位与来源的数据并查询趋势', async () => {
    const body = {
      family_id: uuid,
      member_id: uuid,
      metric_name: 'synthetic_metric',
      value: 1,
      unit: 'mg',
      measured_at: '2026-01-01T00:00:00Z',
      source: 'simulated_device' as const,
    }
    await createMetric(body)
    const params = {
      member_id: uuid,
      metric_name: 'synthetic_metric',
      page: 1,
      page_size: 20,
    }
    await getMetricTrends(params)
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: '/metrics',
      method: 'POST',
      data: body,
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: '/metrics/trends',
      method: 'GET',
      params,
    })
  })
})

describe('随访接口', () => {
  it('创建并读取随访', async () => {
    const body = {
      family_id: uuid,
      member_id: uuid,
      title: '合成复查任务',
      due_at: '2026-01-01T00:00:00Z',
    }
    await createFollowUp(body)
    await getFollowUps()
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: '/follow-ups',
      method: 'POST',
      data: body,
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, { url: '/follow-ups', method: 'GET' })
  })
})

describe('Agent 接口', () => {
  it('创建任务、读取详情与脱敏 Trace', async () => {
    const body = {
      family_id: uuid,
      member_id: uuid,
      workflow: 'report_to_followup' as const,
      input: { synthetic: true },
    }
    await createAgentTask(body)
    await getAgentTask(uuid)
    await getAgentTaskTrace(uuid)
    expect(requestMock).toHaveBeenNthCalledWith(1, {
      url: '/agent/tasks',
      method: 'POST',
      data: body,
      timeout: 60_000,
    })
    expect(requestMock).toHaveBeenNthCalledWith(2, {
      url: `/agent/tasks/${uuid}`,
      method: 'GET',
      timeout: 60_000,
    })
    expect(requestMock).toHaveBeenNthCalledWith(3, {
      url: `/agent/tasks/${uuid}/trace`,
      method: 'GET',
      timeout: 60_000,
    })
  })
})
