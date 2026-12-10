import {
  AlertOutlined,
  CalendarOutlined,
  CheckSquareOutlined,
  ClockCircleOutlined,
  FileAddOutlined,
  FileDoneOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FundOutlined,
  HomeOutlined,
  LineChartOutlined,
  MedicineBoxOutlined,
  MessageOutlined,
  NodeIndexOutlined,
  ProfileOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  SolutionOutlined,
  TeamOutlined,
  UploadOutlined,
  UserOutlined,
} from '@ant-design/icons'

export type PageQueryKey =
  | 'dashboard'
  | 'family'
  | 'members'
  | 'reports'
  | 'report'
  | 'medications'
  | 'medicationPlans'
  | 'adherence'
  | 'metrics'
  | 'trends'
  | 'followUps'
  | 'weekly'
  | 'visitPackage'
  | 'agentTask'
  | 'trace'

export interface PageLink {
  label: string
  path: string
}

export interface PageDefinition {
  path: string
  alias?: string
  title: string
  description: string
  emptyTitle: string
  emptyDescription: string
  icon: typeof HomeOutlined
  query: PageQueryKey
  safetyNote?: string
  links?: PageLink[]
  emergencyPreview?: boolean
}

export const pageDefinitions: PageDefinition[] = [
  {
    path: '/family',
    title: '家庭与成员管理',
    description: '查看当前家庭、成员与照护关系，成员数据仅来自已授权范围。',
    emptyTitle: '尚未加入家庭',
    emptyDescription: '完成家庭创建或接受授权后，成员资料将在这里显示。',
    icon: TeamOutlined,
    query: 'family',
    links: [{ label: '查看角色与共享授权', path: '/family/roles' }],
  },
  {
    path: '/family/roles',
    title: '角色与共享授权',
    description: '核对本人、照护者和演示管理员的数据范围、有效期与撤销入口。',
    emptyTitle: '暂无成员授权信息',
    emptyDescription: '授权创建后，scopes、有效期与撤销状态将在这里展示。',
    icon: SafetyCertificateOutlined,
    query: 'members',
    safetyNote: '撤销授权后应清理受限数据；本页不提供绕过成员授权的入口。',
  },
  {
    path: '/profile',
    title: '成员健康档案',
    description: '汇集基础信息、报告、用药、指标和随访记录，保留来源与缺失项。',
    emptyTitle: '暂无健康档案',
    emptyDescription: '选择已获授权的成员后，可查看连续健康记录。',
    icon: UserOutlined,
    query: 'dashboard',
    links: [{ label: '查看报告列表', path: '/reports' }],
  },
  {
    path: '/reports',
    title: '体检报告',
    description: '查看报告状态，衔接上传、OCR 人工确认和客观解读。',
    emptyTitle: '暂无体检报告',
    emptyDescription: '上传合成或严格脱敏报告后，解析任务将在这里显示。',
    icon: FileSearchOutlined,
    query: 'reports',
    safetyNote: '指标异常仅表述为高于或低于参考范围，不作疾病诊断。',
    links: [{ label: '上传报告', path: '/reports/upload' }],
  },
  {
    path: '/reports/upload',
    title: '报告上传',
    description: '核对已授权成员与文件要求，展示上传和解析任务状态。',
    emptyTitle: '暂无可显示的报告任务',
    emptyDescription: '选择文件并上传后，可在这里跟踪原任务，不重复创建。',
    icon: UploadOutlined,
    query: 'reports',
    links: [{ label: '进入 OCR 确认壳页', path: '/reports/confirm' }],
  },
  {
    path: '/reports/:report_id/confirm',
    alias: '/reports/confirm',
    title: 'OCR 结果确认',
    description: '对照原文字段、数值、单位、置信度与来源位置；未知项明确标为未知。',
    emptyTitle: '暂无待确认报告',
    emptyDescription: '报告解析完成后，需由用户核对字段，未确认内容不入正式档案。',
    icon: FileDoneOutlined,
    query: 'report',
    safetyNote: '缺失单位、置信度或原文位置不得由前端补造。',
    links: [{ label: '查看报告解读', path: '/reports/interpretation' }],
  },
  {
    path: '/reports/:report_id/interpretation',
    alias: '/reports/interpretation',
    title: '报告解读',
    description: '展示摘要、发现、依据、行动、不确定项、风险与人工复核标记。',
    emptyTitle: '暂无解读结果',
    emptyDescription: '确认报告并启动任务后，结构化结果将在这里显示。',
    icon: FileTextOutlined,
    query: 'agentTask',
    links: [{ label: '前往复查任务', path: '/follow-ups/tasks' }],
  },
  {
    path: '/medications',
    title: '药品与医嘱清单',
    description: '查看既有药品、医嘱核对状态和人工复核要求。',
    emptyTitle: '暂无用药记录',
    emptyDescription: '录入既有药品或医嘱后，可在这里核对来源与状态。',
    icon: MedicineBoxOutlined,
    query: 'medications',
    safetyNote: '不提供调整剂量、停药、换药或续方建议。',
    links: [{ label: '核对医嘱', path: '/medications/instructions' }],
  },
  {
    path: '/medications/instructions',
    title: '医嘱录入与确认',
    description: '核对原医嘱、剂量和确认状态；缺失内容保持待确认，不做推断。',
    emptyTitle: '暂无待确认医嘱',
    emptyDescription: '既有医嘱录入后，需由用户核对并按要求转医生或药师确认。',
    icon: CheckSquareOutlined,
    query: 'medications',
    safetyNote: '该问题需要医生或药师确认，系统不会自动调整用药。',
  },
  {
    path: '/medications/calendar',
    title: '服药日历',
    description: '展示已确认医嘱形成的计划时间，保留原始医嘱依据。',
    emptyTitle: '暂无服药计划',
    emptyDescription: '只有已确认医嘱才能进入后续计划，本页不会自动生成治疗方案。',
    icon: CalendarOutlined,
    query: 'medicationPlans',
    links: [{ label: '查看今日打卡', path: '/medications/checkins' }],
  },
  {
    path: '/medications/checkins',
    title: '今日用药打卡',
    description: '预留已服、漏服和跳过记录视图，重复事件不重复计数。',
    emptyTitle: '暂无今日打卡计划',
    emptyDescription: '有已确认的服药计划后，可在这里查看对应打卡记录。',
    icon: CheckSquareOutlined,
    query: 'medicationPlans',
    links: [{ label: '查看用药依从性', path: '/medications/adherence' }],
  },
  {
    path: '/medications/adherence',
    title: '用药依从性',
    description: '展示原计划、已服记录和可复算比例；无计划时比例保持为空。',
    emptyTitle: '暂无依从性统计',
    emptyDescription: '存在服药计划和打卡记录后，统计结果将在这里显示。',
    icon: LineChartOutlined,
    query: 'adherence',
    links: [{ label: '查看健康周报', path: '/weekly' }],
  },
  {
    path: '/metrics',
    title: '日常健康监测',
    description: '查看测量数值、原单位、测量时间、来源和规则风险等级。',
    emptyTitle: '暂无监测记录',
    emptyDescription: '手动录入或模拟设备产生数据后，记录将在这里显示。',
    icon: FundOutlined,
    query: 'metrics',
    safetyNote: '模拟设备数据始终标注来源；单次异常不等于疾病诊断。',
    links: [{ label: '查看监测趋势', path: '/metrics/trends' }],
  },
  {
    path: '/metrics/entry',
    title: '监测录入',
    description: '预留指标、数值、单位、时间和来源校验；缺单位时阻止提交。',
    emptyTitle: '暂无监测录入记录',
    emptyDescription: '完成带单位的手工或模拟来源录入后，可在这里核对。',
    icon: FileAddOutlined,
    query: 'metrics',
    safetyNote: '不得静默补单位，不混合不同单位计算趋势。',
  },
  {
    path: '/metrics/trends',
    title: '监测趋势',
    description: '按同一指标与同一单位展示代码计算的时间趋势和数据缺口。',
    emptyTitle: '暂无趋势数据',
    emptyDescription: '选择时间范围与指标后，趋势将在这里显示；无历史时保持空态。',
    icon: LineChartOutlined,
    query: 'trends',
    links: [{ label: '查看异常记录', path: '/metrics/abnormal' }],
  },
  {
    path: '/metrics/abnormal',
    title: '异常记录与规则分级',
    description: '按后端规则结果展示四级风险；紧急状态优先中断普通页面操作。',
    emptyTitle: '暂无异常监测记录',
    emptyDescription: '当前没有可展示的规则分级记录，前端不自行推断风险。',
    icon: AlertOutlined,
    query: 'metrics',
    emergencyPreview: true,
  },
  {
    path: '/follow-ups',
    title: '慢病管理计划',
    description: '围绕既有管理计划查看随访事项，不由模型自动制定治疗方案。',
    emptyTitle: '暂无随访计划',
    emptyDescription: '专业人员确认的既有计划与任务将在这里显示。',
    icon: ScheduleOutlined,
    query: 'followUps',
    links: [{ label: '查看监测日历', path: '/follow-ups/calendar' }],
  },
  {
    path: '/follow-ups/calendar',
    title: '监测与复查日历',
    description: '展示计划日期和状态，提醒失败不得通过重复创建任务来恢复。',
    emptyTitle: '暂无日历事项',
    emptyDescription: '既有监测与复查安排将在这里显示。',
    icon: CalendarOutlined,
    query: 'followUps',
    links: [{ label: '查看复查任务', path: '/follow-ups/tasks' }],
  },
  {
    path: '/follow-ups/tasks',
    title: '复查任务',
    description: '查看任务标题、计划日期和状态，只有用户确认后才创建任务。',
    emptyTitle: '暂无复查任务',
    emptyDescription: '用户确认复查事项后，任务将在这里显示。',
    icon: CheckSquareOutlined,
    query: 'followUps',
    links: [{ label: '进入随访问卷', path: '/follow-ups/questionnaire' }],
  },
  {
    path: '/follow-ups/questionnaire',
    title: '随访问卷',
    description: '预留问题、未完成项和人工补充视图，不自动补答或写入长期病史。',
    emptyTitle: '暂无随访问卷',
    emptyDescription: '问卷契约与任务数据就绪后，可在这里逐项核对。',
    icon: ProfileOutlined,
    query: 'followUps',
    links: [{ label: '查看随访摘要', path: '/follow-ups/summary' }],
  },
  {
    path: '/follow-ups/summary',
    title: '随访摘要',
    description: '展示结构化摘要、原记录依据、不确定信息和人工复核状态。',
    emptyTitle: '暂无随访摘要',
    emptyDescription: '任务完成后，可在这里核对摘要及其依据。',
    icon: FileTextOutlined,
    query: 'agentTask',
    links: [{ label: '查看健康周报', path: '/weekly' }],
  },
  {
    path: '/caregiver/tasks',
    title: '照护者任务',
    description: '按成员授权范围查看待复查任务、近期监测与站内提醒，每个区块独立标明授权。',
    emptyTitle: '暂无可查看任务',
    emptyDescription: '获得成员对应资源授权后，可在这里协助跟进，不代表获得导出或写权限。',
    icon: TeamOutlined,
    query: 'followUps',
    safetyNote: '通知权限不代替源数据权限；资料包仍仅成员本人可预览和下载。',
  },
  {
    path: '/weekly',
    title: '家庭健康周报',
    description: '按上海时区的周一汇总监测与随访来源，缺失内容明确标出。',
    emptyTitle: '暂无健康周报',
    emptyDescription: '有真实健康记录后，周报将在这里显示，不生成虚构内容。',
    icon: FileTextOutlined,
    query: 'weekly',
    links: [{ label: '查看就诊资料包', path: '/visit-package' }],
  },
  {
    path: '/visit-package',
    title: '就诊资料包',
    description: '展示异步整理状态、报告来源和待咨询问题；失败原因清晰可见。',
    emptyTitle: '暂无就诊资料包',
    emptyDescription: '资料包任务创建后，可在这里查看处理状态和内容。',
    icon: SolutionOutlined,
    query: 'visitPackage',
    safetyNote: '下载和查看需重新鉴权；授权撤销后不得显示缓存资料。',
  },
  {
    path: '/agent',
    title: 'Agent 助手',
    description: '按当前成员与既定工作流展示任务状态和结构化结果。',
    emptyTitle: '暂无 Agent 任务',
    emptyDescription: '通过前置鉴权、数据和规则检查后，任务状态将在这里显示。',
    icon: MessageOutlined,
    query: 'agentTask',
    safetyNote: '不展示原始思维链，不提供自动诊断或调整医嘱入口。',
    links: [{ label: '查看任务结果', path: '/agent/result' }],
  },
  {
    path: '/agent/tasks/:task_id',
    alias: '/agent/result',
    title: 'Agent 任务结果',
    description: '按 summary、findings、evidence、actions、风险与不确定项完整呈现。',
    emptyTitle: '暂无任务结果',
    emptyDescription: '任务完成后展示结构化结果；失败时明确降级，不编造成功。',
    icon: MessageOutlined,
    query: 'agentTask',
  },
  {
    path: '/tech-view',
    title: '多智能体技术视图',
    description: '仅展示脱敏步骤、公开状态、耗时和 Trace 标识，不展示原始推理。',
    emptyTitle: '暂无技术调用记录',
    emptyDescription: '任务产生脱敏事件后，可在这里回查公开技术状态。',
    icon: NodeIndexOutlined,
    query: 'trace',
    safetyNote: '技术视图不包含报告原文、账号口令、令牌或原始思维链。',
  },
]

export function resolvePageDefinition(pathname: string): PageDefinition | undefined {
  return pageDefinitions.find((definition) => {
    if (definition.path === pathname || definition.alias === pathname) return true
    const pattern = definition.path.replace(/:[^/]+/g, '[^/]+')
    return new RegExp(`^${pattern}$`).test(pathname)
  })
}

export const utilityPageTitles: Record<string, string> = {
  '/': '家庭首页',
  '/login': '登录与授权',
  '/403': '无权限',
  '/error': '全局错误',
}

export const pageIcons = {
  home: HomeOutlined,
  waiting: ClockCircleOutlined,
}
