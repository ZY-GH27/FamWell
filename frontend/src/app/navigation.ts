import {
  CalendarOutlined,
  FileSearchOutlined,
  FileTextOutlined,
  FundOutlined,
  HomeOutlined,
  MedicineBoxOutlined,
  MessageOutlined,
  NodeIndexOutlined,
  SafetyCertificateOutlined,
  SolutionOutlined,
  TeamOutlined,
  UserOutlined,
} from '@ant-design/icons'

export interface NavigationItem {
  path: string
  label: string
  icon: typeof HomeOutlined
}

export const primaryNavigation: NavigationItem[] = [
  { path: '/', label: '家庭首页', icon: HomeOutlined },
  { path: '/family', label: '家庭成员', icon: TeamOutlined },
  { path: '/family/roles', label: '共享授权', icon: SafetyCertificateOutlined },
  { path: '/profile', label: '健康档案', icon: UserOutlined },
  { path: '/reports', label: '体检报告', icon: FileSearchOutlined },
  { path: '/medications', label: '用药管理', icon: MedicineBoxOutlined },
  { path: '/metrics', label: '健康监测', icon: FundOutlined },
  { path: '/follow-ups', label: '复查随访', icon: CalendarOutlined },
]

export const secondaryNavigation: NavigationItem[] = [
  { path: '/weekly', label: '健康周报', icon: FileTextOutlined },
  { path: '/visit-package', label: '就诊资料包', icon: SolutionOutlined },
  { path: '/agent', label: '健康助手', icon: MessageOutlined },
  { path: '/tech-view', label: '技术视图', icon: NodeIndexOutlined },
]

export const allNavigation = [...primaryNavigation, ...secondaryNavigation]
