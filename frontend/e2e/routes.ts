export const reportId = '00000000-0000-4000-8000-000000000004'
export const taskId = '00000000-0000-4000-8000-000000000013'

export interface RouteCase {
  path: string
  heading: string
  slug: string
}

export const routeCases: RouteCase[] = [
  { path: '/', heading: '让每一份健康记录，都接续到下一步照护', slug: 'home' },
  { path: '/family', heading: '家庭与成员管理', slug: 'family' },
  { path: '/family/roles', heading: '角色与共享授权', slug: 'family-roles' },
  { path: '/profile', heading: '成员健康档案', slug: 'profile' },
  { path: '/reports', heading: '体检报告', slug: 'reports' },
  { path: '/reports/upload', heading: '上传体检报告', slug: 'reports-upload' },
  { path: '/reports/confirm', heading: 'OCR 结果确认', slug: 'reports-confirm' },
  {
    path: `/reports/${reportId}/confirm`,
    heading: 'OCR 结果确认',
    slug: 'reports-confirm-dynamic',
  },
  {
    path: '/reports/interpretation',
    heading: '报告解读',
    slug: 'reports-interpretation',
  },
  {
    path: `/reports/${reportId}/interpretation`,
    heading: '报告解读',
    slug: 'reports-interpretation-dynamic',
  },
  { path: '/medications', heading: '药品与医嘱清单', slug: 'medications' },
  {
    path: '/medications/instructions',
    heading: '医嘱录入与确认',
    slug: 'medications-instructions',
  },
  { path: '/medications/calendar', heading: '服药日历', slug: 'medications-calendar' },
  {
    path: '/medications/checkins',
    heading: '今日用药打卡',
    slug: 'medications-checkins',
  },
  {
    path: '/medications/adherence',
    heading: '用药依从性',
    slug: 'medications-adherence',
  },
  { path: '/metrics', heading: '暂无访问权限', slug: 'metrics' },
  // 默认 Mock 为张明只读报告授权，metrics/follow_ups=unshared，应显式验证无权限页。
  { path: '/metrics/entry', heading: '暂无访问权限', slug: 'metrics-entry' },
  { path: '/metrics/trends', heading: '趋势不止一条线，也有依据', slug: 'metrics-trends' },
  { path: '/metrics/abnormal', heading: '异常记录与规则解释', slug: 'metrics-abnormal' },
  { path: '/follow-ups', heading: '暂无访问权限', slug: 'follow-ups' },
  {
    path: '/follow-ups/calendar',
    heading: '暂无访问权限',
    slug: 'follow-ups-calendar',
  },
  { path: '/follow-ups/tasks', heading: '暂无访问权限', slug: 'follow-ups-tasks' },
  {
    path: '/follow-ups/questionnaire',
    heading: '暂无访问权限',
    slug: 'follow-ups-questionnaire',
  },
  { path: '/follow-ups/summary', heading: '暂无访问权限', slug: 'follow-ups-summary' },
  { path: '/caregiver/tasks', heading: '照护者任务与授权边界', slug: 'caregiver-tasks' },
  { path: '/weekly', heading: '健康周报', slug: 'weekly' },
  { path: '/visit-package', heading: '就诊资料包', slug: 'visit-package' },
  { path: '/agent', heading: 'Agent 助手', slug: 'agent' },
  { path: '/agent/result', heading: 'Agent 任务结果', slug: 'agent-result' },
  {
    path: `/agent/tasks/${taskId}`,
    heading: 'Agent 任务结果',
    slug: 'agent-result-dynamic',
  },
  { path: '/tech-view', heading: '多智能体技术视图', slug: 'tech-view' },
  { path: '/states', heading: '页面不存在', slug: 'states-removed' },
  { path: '/login', heading: '登录与家庭授权', slug: 'login' },
  { path: '/403', heading: '暂无访问权限', slug: '403' },
  { path: '/error', heading: '暂时无法加载', slug: 'error' },
  { path: '/not-a-route', heading: '页面不存在', slug: '404' },
]
