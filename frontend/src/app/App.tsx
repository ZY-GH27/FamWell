import { lazy } from 'react'
import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { LoginPage } from '@/features/auth/LoginPage'
import { RequireAuth } from '@/features/auth/RequireAuth'
import { AppLayout } from './AppLayout'
import { AppProviders } from './AppProviders'
import { pageDefinitions } from './pageDefinitions'

const NoPermissionPage = lazy(() =>
  import('@/features/auth/NoPermissionPage').then((module) => ({ default: module.NoPermissionPage })),
)
const HomePage = lazy(() =>
  import('@/features/home/HomePage').then((module) => ({ default: module.HomePage })),
)
const GlobalErrorPage = lazy(() =>
  import('@/features/shared/GlobalErrorPage').then((module) => ({ default: module.GlobalErrorPage })),
)
const PrototypePage = lazy(() =>
  import('@/features/shared/PrototypePage').then((module) => ({ default: module.PrototypePage })),
)
const FamilyPage = lazy(() =>
  import('@/features/family/FamilyPage').then((module) => ({ default: module.FamilyPage })),
)
const SharedAuthorizationPage = lazy(() =>
  import('@/features/family/SharedAuthorizationPage').then((module) => ({
    default: module.SharedAuthorizationPage,
  })),
)
const HealthProfilePage = lazy(() =>
  import('@/features/profile/HealthProfilePage').then((module) => ({
    default: module.HealthProfilePage,
  })),
)
const OcrConfirmationPage = lazy(() =>
  import('@/features/reports/OcrConfirmationPage').then((module) => ({
    default: module.OcrConfirmationPage,
  })),
)
const ReportInterpretationPage = lazy(() =>
  import('@/features/reports/ReportInterpretationPage').then((module) => ({
    default: module.ReportInterpretationPage,
  })),
)
const ReportsPage = lazy(() =>
  import('@/features/reports/ReportsPage').then((module) => ({ default: module.ReportsPage })),
)
const ReportUploadPage = lazy(() =>
  import('@/features/reports/ReportUploadPage').then((module) => ({ default: module.ReportUploadPage })),
)
const MedicationAdherencePage = lazy(() =>
  import('@/features/medications/MedicationAdherencePage').then((module) => ({
    default: module.MedicationAdherencePage,
  })),
)
const MedicationCalendarPage = lazy(() =>
  import('@/features/medications/MedicationCalendarPage').then((module) => ({
    default: module.MedicationCalendarPage,
  })),
)
const MedicationCheckinsPage = lazy(() =>
  import('@/features/medications/MedicationCheckinsPage').then((module) => ({
    default: module.MedicationCheckinsPage,
  })),
)
const MedicationInstructionPage = lazy(() =>
  import('@/features/medications/MedicationInstructionPage').then((module) => ({
    default: module.MedicationInstructionPage,
  })),
)
const MedicationListPage = lazy(() =>
  import('@/features/medications/MedicationListPage').then((module) => ({
    default: module.MedicationListPage,
  })),
)
const AbnormalMetricsPage = lazy(() =>
  import('@/features/monitoring/AbnormalMetricsPage').then((module) => ({
    default: module.AbnormalMetricsPage,
  })),
)
const MetricEntryPage = lazy(() =>
  import('@/features/monitoring/MetricEntryPage').then((module) => ({ default: module.MetricEntryPage })),
)
const MetricListPage = lazy(() =>
  import('@/features/monitoring/MetricListPage').then((module) => ({ default: module.MetricListPage })),
)
const MetricTrendsPage = lazy(() =>
  import('@/features/monitoring/MetricTrendsPage').then((module) => ({
    default: module.MetricTrendsPage,
  })),
)
const VisitPackagePage = lazy(() =>
  import('@/features/monitoring/VisitPackagePage').then((module) => ({ default: module.VisitPackagePage })),
)
const WeeklyReportPage = lazy(() =>
  import('@/features/monitoring/WeeklyReportPage').then((module) => ({ default: module.WeeklyReportPage })),
)
const CaregiverTasksPage = lazy(() =>
  import('@/features/followups/CaregiverTasksPage').then((module) => ({
    default: module.CaregiverTasksPage,
  })),
)
const ChronicPlansPage = lazy(() =>
  import('@/features/followups/ChronicPlansPage').then((module) => ({ default: module.ChronicPlansPage })),
)
const FollowUpQuestionnairePage = lazy(() =>
  import('@/features/followups/FollowUpQuestionnairePage').then((module) => ({
    default: module.FollowUpQuestionnairePage,
  })),
)
const FollowUpSummaryPage = lazy(() =>
  import('@/features/followups/FollowUpSummaryPage').then((module) => ({
    default: module.FollowUpSummaryPage,
  })),
)
const FollowUpTasksPage = lazy(() =>
  import('@/features/followups/FollowUpTasksPage').then((module) => ({ default: module.FollowUpTasksPage })),
)
const MonitoringCalendarPage = lazy(() =>
  import('@/features/followups/MonitoringCalendarPage').then((module) => ({
    default: module.MonitoringCalendarPage,
  })),
)
const AgentPage = lazy(() =>
  import('@/features/agent/AgentPage').then((module) => ({ default: module.AgentPage })),
)
const AgentTaskPage = lazy(() =>
  import('@/features/agent/AgentTaskPage').then((module) => ({ default: module.AgentTaskPage })),
)
const TechViewPage = lazy(() =>
  import('@/features/agent/TechViewPage').then((module) => ({ default: module.TechViewPage })),
)
const NotFoundPage = lazy(() =>
  import('./NotFoundPage').then((module) => ({ default: module.NotFoundPage })),
)

const implementedPaths = new Set([
  '/family',
  '/family/roles',
  '/profile',
  '/reports',
  '/reports/upload',
  '/reports/:report_id/confirm',
  '/reports/:report_id/interpretation',
  '/metrics',
  '/metrics/entry',
  '/metrics/trends',
  '/metrics/abnormal',
  '/follow-ups',
  '/follow-ups/calendar',
  '/follow-ups/tasks',
  '/follow-ups/questionnaire',
  '/follow-ups/summary',
  '/caregiver/tasks',
  '/weekly',
  '/visit-package',
  '/medications',
  '/medications/instructions',
  '/medications/calendar',
  '/medications/checkins',
  '/medications/adherence',
  '/agent',
  '/agent/tasks/:task_id',
  '/tech-view',
])
const reservedPages = pageDefinitions.filter((definition) => !implementedPaths.has(definition.path))

export default function App() {
  return (
    <AppProviders>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route element={<RequireAuth />}>
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="/family" element={<FamilyPage />} />
              <Route path="/family/roles" element={<SharedAuthorizationPage />} />
              <Route path="/profile" element={<HealthProfilePage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/reports/upload" element={<ReportUploadPage />} />
              <Route path="/reports/confirm" element={<OcrConfirmationPage />} />
              <Route path="/reports/:report_id/confirm" element={<OcrConfirmationPage />} />
              <Route path="/reports/interpretation" element={<ReportInterpretationPage />} />
              <Route path="/reports/:report_id/interpretation" element={<ReportInterpretationPage />} />
              <Route path="/metrics" element={<MetricListPage />} />
              <Route path="/metrics/entry" element={<MetricEntryPage />} />
              <Route path="/metrics/trends" element={<MetricTrendsPage />} />
              <Route path="/metrics/abnormal" element={<AbnormalMetricsPage />} />
              <Route path="/follow-ups" element={<ChronicPlansPage />} />
              <Route path="/follow-ups/calendar" element={<MonitoringCalendarPage />} />
              <Route path="/follow-ups/tasks" element={<FollowUpTasksPage />} />
              <Route path="/follow-ups/questionnaire" element={<FollowUpQuestionnairePage />} />
              <Route path="/follow-ups/summary" element={<FollowUpSummaryPage />} />
              <Route path="/caregiver/tasks" element={<CaregiverTasksPage />} />
              <Route path="/weekly" element={<WeeklyReportPage />} />
              <Route path="/visit-package" element={<VisitPackagePage />} />
              <Route path="/medications" element={<MedicationListPage />} />
              <Route path="/medications/instructions" element={<MedicationInstructionPage />} />
              <Route path="/medications/calendar" element={<MedicationCalendarPage />} />
              <Route path="/medications/checkins" element={<MedicationCheckinsPage />} />
              <Route path="/medications/adherence" element={<MedicationAdherencePage />} />
              <Route path="/agent" element={<AgentPage />} />
              <Route path="/agent/result" element={<AgentTaskPage />} />
              <Route path="/agent/tasks/:task_id" element={<AgentTaskPage />} />
              <Route path="/tech-view" element={<TechViewPage />} />
              {reservedPages.flatMap((definition) => {
                const element = <PrototypePage definition={definition} />
                const routes = [
                  <Route key={definition.path} path={definition.path} element={element} />,
                ]
                if (definition.alias) {
                  routes.push(
                    <Route
                      key={definition.alias}
                      path={definition.alias}
                      element={element}
                    />,
                  )
                }
                return routes
              })}
              <Route path="/403" element={<NoPermissionPage />} />
              <Route path="/error" element={<GlobalErrorPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </BrowserRouter>
    </AppProviders>
  )
}
