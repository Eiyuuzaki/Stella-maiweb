// 全局状态：会话、日志流、主题、Snackbar。
// 用 Context 而不是 redux —— 状态面很窄，没必要引依赖。
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, subscribeLog, fmtTime } from './api.js'
import { logColors } from './theme.js'

const AppCtx = createContext(null)
const LogCtx = createContext(null)

const MAX_LOG = 800
const THEME_KEY = 'astral-webui-mode'
const PAGE_KEY = 'astral-webui-page'

function initialMode() {
  try {
    const saved = localStorage.getItem(THEME_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch { /* 隐私模式下 localStorage 不可用 */ }
  // 没有保存过就跟随系统
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  }
  return 'dark'
}

export function AppProvider({ children }) {
  const [mode, setMode] = useState(initialMode)
  const [session, setSession] = useState(null)
  const [health, setHealth] = useState(null)
  const [logs, setLogs] = useState([])
  const [streamState, setStreamState] = useState('connecting')
  const [toast, setToast] = useState(null)
  const [busy, setBusy] = useState(false)
  const [page, setPageState] = useState(() => {
    try { return localStorage.getItem(PAGE_KEY) || 'login' } catch { return 'login' }
  })
  const busyCount = useRef(0)
  const lockSet = useRef(new Set())
  const statusSeq = useRef(0)
  const healthSeq = useRef(0)
  const toastSeq = useRef(0)

  const toggleMode = useCallback(() => {
    setMode((m) => {
      const next = m === 'dark' ? 'light' : 'dark'
      try { localStorage.setItem(THEME_KEY, next) } catch { /* ignore */ }
      return next
    })
  }, [])

  const notify = useCallback((kind, text) => {
    toastSeq.current += 1
    setToast({ kind, text, id: toastSeq.current })
  }, [])

  const tryLock = useCallback((key) => {
    if (lockSet.current.has(key)) return false
    lockSet.current.add(key)
    return true
  }, [])

  const unlock = useCallback((key) => {
    lockSet.current.delete(key)
  }, [])

  // ---- 初始状态 ----
  const refreshStatus = useCallback(async () => {
    const seq = ++statusSeq.current

    try {
      const s = await api.status()
      if (seq !== statusSeq.current) return
      // req 已对 ok===false 抛业务错误；这里再防响应形状异常时把 session 置成 undefined
      setSession(s && typeof s === 'object' ? (s.session ?? null) : null)
    } catch (e) {
      if (seq !== statusSeq.current) return
      // network 类错误会由 BackendPanel 的常驻诊断展示，不在这里弹 toast 轰炸
      if (e.kind !== 'network') {
        notify('error', e.message)
      }
    }
  }, [notify])

  const refreshHealth = useCallback(async () => {
    const seq = ++healthSeq.current

    try {
      const result = await api.health()
      if (seq !== healthSeq.current) return
      setHealth(result)
    } catch (e) {
      if (seq !== healthSeq.current) return
      setHealth({ ok: false, error: e.message, kind: e.kind })
    }
  }, [])

  useEffect(() => {
    // 探测失败时保留错误信息，供 BackendPanel 精确诊断
    refreshHealth()
    refreshStatus()
  }, [refreshHealth, refreshStatus])

  // ★ 重新探测：「重新探测」按钮必须能真的刷新 health 状态 ——
  //   之前组件里只调了 api.health() 而没有 setter，点了界面上什么都不会变。
  const recheckHealth = useCallback(async () => {
    await refreshHealth()
  }, [refreshHealth])

  // ---- 日志流 ----
  useEffect(() => {
    const close = subscribeLog(
      (line) => {
        setLogs((prev) => {
          const next = prev.length >= MAX_LOG ? prev.slice(prev.length - MAX_LOG + 1) : prev.slice()
          next.push(line)
          return next
        })
      },
      (st) => setStreamState(st),
    )
    return close
  }, [])

  const clearLogs = useCallback(() => setLogs([]), [])

  const clearToast = useCallback(() => setToast(null), [])

  const setPage = useCallback((p) => {
    setPageState(p)
    try { localStorage.setItem(PAGE_KEY, p) } catch { /* ignore */ }
  }, [])

  // 统一的「跑一个后端动作」：自动置忙、自动刷新会话、错误弹 toast
  const act = useCallback(
    async (fn, { refresh = true, successText, lockKey } = {}) => {
      const hasLock = lockKey !== undefined && lockKey !== null
      if (hasLock && !tryLock(lockKey)) return null

      busyCount.current += 1
      setBusy(true)

      try {
        const out = await fn()

        if (
          out &&
          typeof out === 'object' &&
          out.ok === false
        ) {
          const err = new Error(out.message || '后端返回业务失败（ok=false）')
          err.kind = 'business'
          err.code = out.code
          err.payload = out
          throw err
        }

        if (successText) notify('success', successText)
        if (refresh) await refreshStatus()
        return out
      } catch (e) {
        notify('error', e.message || String(e))
        return null
      } finally {
        if (hasLock) unlock(lockKey)
        busyCount.current = Math.max(0, busyCount.current - 1)
        if (busyCount.current === 0) setBusy(false)
      }
    },
    [notify, refreshStatus, tryLock, unlock],
  )

  const value = useMemo(
    () => ({
      mode, toggleMode,
      session, health, toast, busy, page, setPage,
      refreshStatus, refreshHealth, recheckHealth, notify, clearToast, act,
      tryLock, unlock,
      logColors: logColors(mode),
    }),
    [mode, toggleMode, session, health, toast, busy, page, setPage,
      refreshStatus, refreshHealth, recheckHealth, notify, clearToast, act, tryLock, unlock],
  )

  const logValue = useMemo(
    () => ({ logs, streamState, clearLogs }),
    [logs, streamState, clearLogs],
  )

  return (
    <LogCtx.Provider value={logValue}>
      <AppCtx.Provider value={value}>{children}</AppCtx.Provider>
    </LogCtx.Provider>
  )
}

export function useApp() {
  const ctx = useContext(AppCtx)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}

export function useLogs() {
  const ctx = useContext(LogCtx)
  if (!ctx) throw new Error('useLogs 必须在 AppProvider 内使用')
  return ctx
}

export { fmtTime }
