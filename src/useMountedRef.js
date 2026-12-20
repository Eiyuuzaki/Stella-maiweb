import { useEffect, useRef } from 'react'

// React 18 StrictMode 开发模式会执行 setup → cleanup → setup：
// 若只在 cleanup 置 false，第二次 setup 不恢复，组件会永久被当成已卸载。
// 这里在每次 setup 开头显式置 true，cleanup 再置 false，供异步回调用。
export function useMountedRef() {
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])
  return mountedRef
}
