import { create } from 'zustand'
import { persist } from 'zustand/middleware'

interface PreferencesState {
  elderMode: boolean
  setElderMode: (elderMode: boolean) => void
}

/** 仅持久化非敏感显示偏好，不保存任何健康信息。 */
export const usePreferencesStore = create<PreferencesState>()(
  persist(
    (set) => ({
      elderMode: false,
      setElderMode: (elderMode) => set({ elderMode }),
    }),
    {
      name: 'famwell:display-preferences',
      partialize: ({ elderMode }) => ({ elderMode }),
    },
  ),
)
