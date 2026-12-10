import { useEffect, useRef, useState } from 'react'

/**
 * 从后台、网络中断或浏览器页面缓存恢复时，先隐藏旧数据并主动复核。
 * 使用 ref 保持事件监听稳定，连续恢复事件只由最后一次请求结束等待状态。
 */
export function useAgentViewVerification(
  refetch: () => Promise<unknown>,
  enabled: boolean,
) {
  const refetchRef = useRef(refetch)
  refetchRef.current = refetch
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!enabled) {
      setChecking(false)
      return
    }
    let mounted = true
    let sequence = 0
    const verify = () => {
      const current = ++sequence
      setChecking(true)
      void Promise.resolve(refetchRef.current())
        .catch(() => undefined)
        .finally(() => {
          if (mounted && current === sequence) setChecking(false)
        })
    }
    const visibility = () => {
      if (document.visibilityState === 'visible') verify()
    }

    window.addEventListener('focus', verify)
    window.addEventListener('online', verify)
    window.addEventListener('pageshow', verify)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      mounted = false
      sequence += 1
      window.removeEventListener('focus', verify)
      window.removeEventListener('online', verify)
      window.removeEventListener('pageshow', verify)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [enabled])

  return checking
}
