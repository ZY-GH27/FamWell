import type { ReactNode } from 'react'
import { EmptyState } from './EmptyState'
import { ErrorState } from './ErrorState'
import { NoPermission } from './NoPermission'
import { PageLoading } from './PageLoading'
import { PartialSuccess } from './PartialSuccess'
import { TimeoutState } from './TimeoutState'

export type DataState =
  'loading' | 'empty' | 'error' | 'no-permission' | 'timeout' | 'partial' | 'success'

interface DataStateBoundaryProps {
  state: DataState
  children?: ReactNode
  emptyTitle?: string
  emptyDescription?: string
  errorMessage?: string
  requestId?: string
  missingItems?: string[]
  onRetry?: () => void
}

export function DataStateBoundary({
  state,
  children,
  emptyTitle = '暂无数据',
  emptyDescription,
  errorMessage,
  requestId,
  missingItems,
  onRetry,
}: DataStateBoundaryProps) {
  if (state === 'loading') return <PageLoading />
  if (state === 'empty') {
    return <EmptyState title={emptyTitle} description={emptyDescription} />
  }
  if (state === 'error') {
    return <ErrorState message={errorMessage} requestId={requestId} onRetry={onRetry} />
  }
  if (state === 'timeout') {
    return <TimeoutState message={errorMessage} requestId={requestId} onRetry={onRetry} />
  }
  if (state === 'no-permission') return <NoPermission />
  return (
    <>
      {state === 'partial' ? <PartialSuccess missingItems={missingItems} /> : null}
      {children}
    </>
  )
}
