import { fileURLToPath, URL } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig(({ command }) => ({
  // Worker 只在开发服务器暴露；生产构建不复制 MSW 或其他开发静态资源。
  publicDir: command === 'serve' ? 'public' : false,
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    host: '0.0.0.0',
    port: 7100,
    fs: {
      allow: [fileURLToPath(new URL('..', import.meta.url))],
    },
  },
  build: {
    rollupOptions: {
      output: {
        onlyExplicitManualChunks: true,
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router/') ||
            id.includes('/react-router-dom/') ||
            id.includes('/scheduler/') ||
            id.includes('/@remix-run/router/')
          ) {
            return 'react-vendor'
          }
          if (id.includes('/@ant-design/icons')) return 'icons-vendor'
          // 该组是表单控件及其 Ant Design 内部依赖闭包，避免与通用组件互拆成循环 chunk。
          if (/\/antd\/es\/(_util|button|calendar|checkbox|collapse|color-picker|config-provider|date-picker|empty|form|grid|input|input-number|locale|modal|radio|select|skeleton|space|style|theme|time-picker|tooltip|version|watermark)\//.test(id)) {
            return 'antd-form-vendor'
          }
          if (id.includes('/antd/')) return 'antd-vendor'
          if (
            id.includes('/@ant-design/') ||
            id.includes('/rc-') ||
            id.includes('/@rc-component/')
          ) {
            return 'rc-vendor'
          }
          if (id.includes('/zrender/')) return 'zrender-vendor'
          if (id.includes('/@tanstack/') || id.includes('/zustand/')) {
            return 'query-vendor'
          }
          return undefined
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
    include: ['./tests/**/*.test.{ts,tsx}'],
    css: true,
    restoreMocks: true,
  },
}))
