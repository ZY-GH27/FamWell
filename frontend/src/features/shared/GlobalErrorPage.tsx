import { useLocation, useNavigate } from 'react-router-dom'
import { ErrorState } from '@/components/ErrorState'
import { toErrorViewModel } from '@/utils/errors'

export function GlobalErrorPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const routeError = (location.state as { error?: unknown } | null)?.error
  const error = toErrorViewModel(routeError)

  return (
    <section className="state-surface auth-page" aria-label="全局错误">
      <ErrorState
        message={error.message}
        requestId={error.requestId}
        timeout={error.timeout}
        onRetry={() => void navigate(0)}
      />
    </section>
  )
}
