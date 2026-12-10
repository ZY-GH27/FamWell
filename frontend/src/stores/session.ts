import { create } from 'zustand'
import type { components } from '@/types/api'

type CurrentUser = components['schemas']['CurrentUser']

interface SessionState {
  accessToken: string | null
  refreshToken: string | null
  currentUser: components['schemas']['CurrentUser'] | null
  currentFamilyId: string | null
  currentFamilyName: string | null
  currentMemberId: string | null
  currentMemberName: string | null
  currentReportId: string | null
  currentAgentTaskId: string | null
  currentVisitPackageId: string | null
  setTokens: (accessToken: string, refreshToken: string) => void
  setCurrentUser: (user: CurrentUser | null) => void
  setCurrentFamily: (familyId: string | null, familyName?: string | null) => void
  setCurrentMember: (memberId: string | null, memberName?: string | null) => void
  setCurrentAgentTaskId: (taskId: string | null) => void
  clearSession: () => void
}

const emptySession = {
  accessToken: null,
  refreshToken: null,
  currentUser: null,
  currentFamilyId: null,
  currentFamilyName: null,
  currentMemberId: null,
  currentMemberName: null,
  currentReportId: null,
  currentAgentTaskId: null,
  currentVisitPackageId: null,
}

/** 身份、令牌与家庭上下文仅保存在内存中，不写入持久化存储。 */
export const useSessionStore = create<SessionState>((set) => ({
  ...emptySession,
  setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
  setCurrentUser: (currentUser) => set({ currentUser }),
  setCurrentFamily: (currentFamilyId, currentFamilyName = null) =>
    set({
      currentFamilyId,
      currentFamilyName,
      currentMemberId: null,
      currentMemberName: null,
      currentReportId: null,
      currentAgentTaskId: null,
      currentVisitPackageId: null,
    }),
  setCurrentMember: (currentMemberId, currentMemberName = null) =>
    set({
      currentMemberId,
      currentMemberName,
      currentReportId: null,
      currentAgentTaskId: null,
      currentVisitPackageId: null,
    }),
  setCurrentAgentTaskId: (currentAgentTaskId) => set({ currentAgentTaskId }),
  clearSession: () => set(emptySession),
}))
