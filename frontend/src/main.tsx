import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './app/App'
import { useSessionStore } from './stores/session'
import './styles/tokens.css'
import './styles/global.css'
import './styles/agent.css'

dayjs.locale('zh-cn')

async function enableMocking() {
  if (!import.meta.env.DEV || import.meta.env.VITE_USE_MOCK !== 'true') return
  const [{ mockWorker }, { mockSession }] = await Promise.all([
    import('./mocks/browser'),
    import('./mocks/session'),
  ])
  await mockWorker.start({
    onUnhandledRequest(request, print) {
      if (new URL(request.url).pathname.startsWith('/api/v1/')) print.error()
    },
    serviceWorker: { url: '/mockServiceWorker.js' },
    quiet: true,
  })
  useSessionStore.setState(mockSession)
}

function renderApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  )
}

if (import.meta.env.DEV && import.meta.env.VITE_USE_MOCK === 'true') {
  void enableMocking()
    .catch((error: unknown) => {
      console.error('Mock 服务启动失败，请检查开发配置。', error)
    })
    .finally(renderApp)
} else {
  renderApp()
}
