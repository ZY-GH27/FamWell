import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { toErrorViewModel } from '@/utils/errors'

export function QueryError({
  error,
  onRetry,
  permissionDescription,
}: {
  error: unknown
  onRetry?: () => void
  permissionDescription?: string
}) {
  const view = toErrorViewModel(error)
  if (view.permission) return <NoPermission description={permissionDescription} />
  return (
    <ErrorState
      message={view.message}
      requestId={view.requestId}
      timeout={view.timeout}
      onRetry={onRetry}
    />
  )
}
