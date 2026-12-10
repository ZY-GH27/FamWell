import { CompassOutlined, RightOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import { Alert, Button, Drawer, Tag } from 'antd'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

const steps = [
  {
    path: '/reports',
    title: '报告确认与依据',
    duration: '约 60 秒',
    description: '选择合成报告，核对 OCR 字段、原文位置与置信度；确认后再查看真实趋势和任务状态。',
  },
  {
    path: '/medications/instructions',
    title: '既有医嘱与打卡',
    duration: '约 60 秒',
    description: '核对明确标注为演示的既有医嘱与安全初筛，再进入服药计划和今日打卡。缺项保持待确认。',
  },
  {
    path: '/metrics/entry',
    title: '模拟监测与趋势',
    duration: '约 50 秒',
    description: '预览明确标注为模拟设备的数据，由本人确认写入；随后到趋势页核对原值、单位和规则来源。',
  },
  {
    path: '/weekly',
    title: '周报与就诊准备',
    duration: '约 50 秒',
    description: '回查周报的来源标识，再按既有复查任务整理就诊资料包；空栏目不补造健康记录。',
  },
]

export function DemoGuide() {
  const [open, setOpen] = useState(false)
  const { pathname } = useLocation()
  return (
    <>
      <Button
        className="demo-guide-trigger"
        type="primary"
        icon={<CompassOutlined />}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
      >
        演示引导
      </Button>
      <Drawer
        className="demo-guide"
        title="3～5 分钟主演示路径"
        width={440}
        open={open}
        onClose={() => setOpen(false)}
      >
        <Alert
          type="info"
          showIcon
          icon={<SafetyCertificateOutlined />}
          message="仅使用合成或严格脱敏演示数据"
          description="模拟设备会明确标注“模拟”。Agent 不可用时只展示上传确认、规则与任务等确定性流程，不宣称完成在线智能解读。"
        />
        <ol className="demo-guide__steps">
          {steps.map((step, index) => {
            const active = pathname === step.path
            return (
              <li key={step.path} className={active ? 'is-active' : undefined}>
                <span className="demo-guide__number">{String(index + 1).padStart(2, '0')}</span>
                <div>
                  <div className="demo-guide__heading">
                    <h3>{step.title}</h3>
                    <Tag>{step.duration}</Tag>
                  </div>
                  <p>{step.description}</p>
                  <Link to={step.path} onClick={() => setOpen(false)}>
                    {active ? '当前步骤' : '前往此步'}<RightOutlined />
                  </Link>
                </div>
              </li>
            )
          })}
        </ol>
        <div className="demo-guide__safety">
          <strong>急症分支单独演示</strong>
          <p>仅载入已审定的合成用例，固定提示“立即拨打 120 或前往急诊”；不会自动拨号，也不会进入模型长链推理。</p>
          <Link to="/metrics/abnormal" onClick={() => setOpen(false)}>查看规则异常页<RightOutlined /></Link>
        </div>
      </Drawer>
    </>
  )
}
