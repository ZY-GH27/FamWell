import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntdApp, ConfigProvider } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import { useMemo, type PropsWithChildren } from 'react'
import { usePreferencesStore } from '@/stores/preferences'
import { getAntdTheme } from '@/styles/tokens'
import { toErrorViewModel } from '@/utils/errors'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 权限拒绝立即进入错误状态，避免重试期间继续显示已缓存的健康信息。
      retry: (failureCount, error) =>
        failureCount < 1 && !toErrorViewModel(error).permission,
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
})

export function AppProviders({ children }: PropsWithChildren) {
  const elderMode = usePreferencesStore((state) => state.elderMode)
  const theme = useMemo(() => getAntdTheme(elderMode), [elderMode])

  return (
    <ConfigProvider locale={zhCN} theme={theme}>
      <AntdApp>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </AntdApp>
    </ConfigProvider>
  )
}
