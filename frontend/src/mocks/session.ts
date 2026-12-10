export const mockSession = {
  accessToken: '__MOCK_ACCESS_TOKEN__',
  refreshToken: '__MOCK_REFRESH_TOKEN__',
  currentUser: {
    user_id: '00000000-0000-4000-8000-000000000003',
    username: 'demo-zhang-son',
    display_name: '张明',
    roles: ['caregiver' as const],
  },
  currentFamilyId: '00000000-0000-4000-8000-000000000001',
  currentFamilyName: '张家（合成）',
  currentMemberId: '00000000-0000-4000-8000-000000000002',
  currentMemberName: '张建国',
  currentReportId: '00000000-0000-4000-8000-000000000004',
  currentAgentTaskId: '00000000-0000-4000-8000-000000000013',
  currentVisitPackageId: '00000000-0000-4000-8000-000000000012',
}
