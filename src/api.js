// 后端 API 客户端 + SSE 日志订阅。
//
// ★ 后端是**可替换组件**。base 地址由 src/apibase.js 解析（查询参数 > localStorage
//   > 构建时变量 > 同源），本文件不假设任何特定后端。
//
// ★ 契约见 web/README.md「后端契约」一节。

import {
  resolveApiBase,
  LS_KEY,
  QUERY_KEY,
  SOURCE_LABELS,
  normalize,
  parseApiBase,
  hostOf,
  isLoopbackHost,
} from './apibase.js'

const PAGE_SEARCH = typeof location !== 'undefined' ? location.search : ''
const PAGE_STORAGE = typeof localStorage !== 'undefined' ? localStorage : null
const RESOLVED = resolveApiBase({
  search: PAGE_SEARCH,
  storage: PAGE_STORAGE,
  envBase: import.meta.env?.VITE_API_BASE || '',
})

export const API_SOURCE = RESOLVED.source
export const API_SOURCE_LABELS = SOURCE_LABELS[RESOLVED.source] || RESOLVED.source

// 记录被 usable() 拒绝的畸形/非 http(s) 首选地址：绝不用于 fetch（base 已回退），
// 但 API_FOREIGN 仍按外域处理（fail-closed），不把空 host 静默当同源。
function rejectedApiSource() {
  let raw
  try {
    raw = new URLSearchParams(PAGE_SEARCH).get(QUERY_KEY) || ''
  } catch {
    raw = ''
  }
  const candidates = [{ value: raw, source: 'query' }]
  try {
    candidates.push({ value: PAGE_STORAGE ? PAGE_STORAGE.getItem(LS_KEY) || '' : '', source: 'storage' })
  } catch {
    /* storage 不可用时忽略 */
  }
  for (const candidate of candidates) {
    const value = normalize(candidate.value)
    if (!value) continue
    // 只记录实际生效的最高优先级非空地址；低优先级残留不影响已选中的有效地址
    return parseApiBase(value).valid ? null : { value, source: candidate.source }
  }
  return null
}

const REJECTED_API = rejectedApiSource()
export const API_HOST = hostOf(RESOLVED.base)
  || (REJECTED_API ? (hostOf(REJECTED_API.value) || REJECTED_API.value) : '')

function readPageUrl() {
  if (typeof location === 'undefined') return null
  try {
    if (location.href) return new URL(location.href)
  } catch {
    /* 继续尝试用 host/protocol 拼出页面 URL */
  }
  try {
    const protocol = location.protocol || 'http:'
    const host = location.host || location.hostname
    if (host) return new URL(`${protocol}//${host}`)
  } catch {
    /* ignore */
  }
  return null
}

const PAGE_URL = readPageUrl()

// 外域判定 fail-closed：任何非同源、非白名单 loopback、非 http(s) 或
// 解析失败的非相对路径基址一律按外域处理，绝不把空 host 当成同源。
function isForeignApiBase(base, source) {
  if (source !== 'query' && source !== 'storage') return false
  if (!base) return false
  const parsed = parseApiBase(base, PAGE_URL?.href || undefined)
  if (parsed.relative) return false
  if (!parsed.valid || !parsed.http) return true
  if (!PAGE_URL) return true
  // loopback 仅在页面本身也是 loopback 时豁免：非本机页面被 ?api= 指向本机服务同样要确认
  if (isLoopbackHost(parsed.hostname) && isLoopbackHost(PAGE_URL.hostname)) return false
  return parsed.origin !== PAGE_URL.origin
}

export const API_FOREIGN = isForeignApiBase(RESOLVED.base, API_SOURCE)
  || Boolean(REJECTED_API)
// 旧名保留为别名：现有调用点的守卫自动覆盖 storage 来源
export const API_QUERY_FOREIGN = API_FOREIGN

let foreignAcked = false

// ★ API 前缀：所有请求路径都会拼上它。
//   - 指定了后端地址（query/storage/env）-> "http://host:port/api"
//   - 同源                              -> "/api"
//
// ★★ 这是本次多个诡异 bug 的总根因：旧版在同源时把 base 解析成空字符串，
//   fetch(API_BASE + '/status') 就变成了裸的 /status —— 丢了 /api 前缀。
//   表现：8765 上 404、5173 上被 SPA fallback 回 HTML（"响应不是 JSON"）、
//   能力探测拿到空括号、SSE 连不上。前缀必须无条件存在。
export const API_BASE = (RESOLVED.base || '') + '/api'

export const apiUrl = (path) => API_BASE + path

export function confirmForeignApi(actionLabel) {
  if (!API_FOREIGN || foreignAcked) return true
  if (typeof window === 'undefined' || typeof window.confirm !== 'function') {
    return false
  }

  const foreignSource = REJECTED_API?.source || API_SOURCE
  const sourceText = foreignSource === 'query'
    ? '由 URL 参数 ?api= 指定'
    : '由本机保存的后端地址设置指定'
  const confirmed = window.confirm(
    `当前后端地址${sourceText}，目标主机为 ${API_HOST}。${actionLabel}将发送到该主机，请确认这是你信任的后端。是否继续？`,
  )
  if (confirmed) foreignAcked = true
  return confirmed
}

export function clearQueryApi() {
  if (typeof location === 'undefined') return

  const url = new URL(location.href)
  url.searchParams.delete('api')
  // replace 而非 assign：不给历史栈留下带 ?api= 的旧地址，回退不会切回旧后端
  location.replace(url.toString())
}

export function setApiBase(url) {
  const v = normalize(url)
  // 只持久化可解析为 http(s) 地址/协议相对/根相对路径的值，畸形伪协议不入库
  const base = v && parseApiBase(v).valid ? v : ''
  if (base) localStorage.setItem(LS_KEY, base)
  else localStorage.removeItem(LS_KEY)
  clearQueryApi()
}

export function getApiBase() {
  return API_BASE
}

async function req(path, options = {}) {
  // 请求层外域强制：写操作与凭据类请求在未确认外域目标前一律拦截，
  // 不依赖各调用点记得加确认（DangerConfirm/预检已确认过则 foreignAcked 放行，不重复弹窗）
  const sensitivePaths = ['/login', '/authv1', '/delivery/list', '/upsert/verify']
  if (
    API_FOREIGN &&
    !foreignAcked &&
    (options.write === true || sensitivePaths.includes(path))
  ) {
    const actionNames = {
      '/login': '扫码登录凭据',
      '/authv1': 'Authv1 反查',
      '/delivery/list': '查询投递清单（携带 keychip）',
      '/upsert/verify': '回查成绩',
      '/logout': '登出',
      '/logout/force': '强制登出',
      '/upsert': '上传成绩',
      '/batch/progress': '更新批量进度',
      '/unlock': '解锁',
      '/charge/buy': '购买功能票',
      '/charge/use': '消耗功能票',
      '/reincarnate': '账号转生',
      '/config/write': '写入配置',
      '/delivery/download': '下载投递包',
    }
    if (!await confirmForeignApi(actionNames[path] || `请求 ${path}`)) {
      const err = new Error('已取消：未确认外域后端目标')
      err.kind = 'aborted'
      err.code = 'aborted'
      throw err
    }
  }

  const controller = new AbortController()
  const externalSignal = options.signal
  const timeoutMs = options.timeoutMs === undefined ? 30000 : Number(options.timeoutMs)
  let timer = null
  let timedOut = false
  let externallyAborted = false
  let listeningExternal = false

  const abortFromExternal = () => {
    externallyAborted = true
    controller.abort()
  }

  if (externalSignal) {
    if (externalSignal.aborted) {
      abortFromExternal()
    } else {
      externalSignal.addEventListener('abort', abortFromExternal)
      listeningExternal = true
    }
  }

  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      timedOut = true
      controller.abort()
    }, timeoutMs)
  }

  try {
    let res
    try {
      res = await fetch(API_BASE + path, {
        method: options.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        body: options.body ? JSON.stringify(options.body) : undefined,
        signal: controller.signal,
      })
    } catch (e) {
      if (timedOut) {
        const message = options.write
          ? `请求超时：${path}——结果未知，服务端可能已处理，请先核对状态再重试，切勿直接重复提交`
          : `请求超时：${path}`
        const err = new Error(message)
        err.kind = 'timeout'
        err.code = 'timeout'
        throw err
      }
      if (externallyAborted) {
        const err = new Error(`请求已取消：${path}`)
        err.kind = 'aborted'
        err.code = 'aborted'
        throw err
      }

      // fetch 抛 TypeError = 网络层失败（后端没起 / 地址错 / CORS 被拦）。
      // ★ 必须和 HTTP 错误区分开 —— 前者连服务器都没碰到。
      const unknownWrite = options.write
        ? '（写操作结果未知，服务端可能已处理，请先核对再重试）'
        : ''
      const err = new Error(
        '无法连接后端 ' + (API_BASE || '（同源）') + '：' + (e.message || e) + unknownWrite,
      )
      err.kind = 'network'
      err.code = 'network_error'
      throw err
    }

    let data = null
    let text
    try {
      text = await res.text()
    } catch {
      if (timedOut) {
        const message = options.write
          ? `请求超时：${path}——结果未知，服务端可能已处理，请先核对状态再重试，切勿直接重复提交`
          : `请求超时：${path}`
        const err = new Error(message)
        err.kind = 'timeout'
        err.code = 'timeout'
        throw err
      }
      if (externallyAborted) {
        const err = new Error(`请求已取消：${path}`)
        err.kind = 'aborted'
        err.code = 'aborted'
        throw err
      }

      const err = new Error(`响应读取中断：${path}`)
      err.kind = 'network'
      err.code = 'network_error'
      throw err
    }

    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = { raw: text }
      }
    }

    if (!res.ok) {
      // 后端统一错误格式：{ ok:false, code, message }
      let message = data?.message || `HTTP ${res.status}`
      // 404 基本意味着「打到了没有该路由的服务器」—— 最常见的原因是
      // 后端地址配错了（指向了前端自己 / 别的服务）。给一句可操作的提示。
      if (res.status === 404) {
        message += `（${API_BASE || '同源'} 上没有 ${path} —— 请检查后端地址）`
      }
      if (res.status >= 502) {
        message += `（无法连接到 ${API_BASE || '同源'}）`
      }
      const err = new Error(message)
      err.kind = 'http'
      err.code = data?.code
      err.status = res.status
      err.payload = data
      throw err
    }

    // 200 但不是预期 JSON => 大概率打到了一个返回 HTML 的服务（比如前端静态服务器）
    if (data?.raw !== undefined && !data?.ok) {
      const err = new Error(
        '响应不是 JSON —— ' + (API_BASE || '同源') + path +
        ' 返回的可能是 HTML 页面。这个地址上跑的不是 Astral 后端')
      err.kind = 'bad-response'
      err.status = res.status
      err.payload = data
      throw err
    }

    if (
      res.status >= 200 &&
      res.status < 300 &&
      data &&
      typeof data === 'object' &&
      data.ok === false
    ) {
      const err = new Error(data.message || '后端返回业务失败（ok=false）')
      err.kind = 'business'
      err.code = data.code
      err.status = res.status
      err.payload = data
      throw err
    }

    return data
  } finally {
    if (timer !== null) clearTimeout(timer)
    if (externalSignal && listeningExternal) {
      externalSignal.removeEventListener('abort', abortFromExternal)
    }
  }
}

export const api = {
  health: () => req('/health'),
  status: () => req('/status'),

  login: (qr, pullSnapshot = true) =>
    req('/login', {
      method: 'POST',
      body: { qr, pull_snapshot: pullSnapshot },
      timeoutMs: 0,
      write: true,
    }),
  logout: (continueSession = false) => req('/logout', { method: 'POST', body: { continue_session: continueSession }, timeoutMs: 0, write: true }),
  forceLogout: () => req('/logout/force', { method: 'POST', body: {}, timeoutMs: 0, write: true }),
  continueLogin: () =>
    req('/login', {
      method: 'POST',
      body: { qr: '', pull_snapshot: false, is_continue: true },
      timeoutMs: 0,
      write: true,
    }),

  upsert: (payload) => req('/upsert', { method: 'POST', body: payload, timeoutMs: 0, write: true }),
  verifyPlays: (plays, userId) => req('/upsert/verify', { method: 'POST', body: { plays, user_id: userId || 0 }, timeoutMs: 120000 }),
  batchProgress: () => req('/batch/progress'),
  updateBatchProgress: (progress) => req('/batch/progress', { method: 'POST', body: progress, timeoutMs: 0, write: true }),
  unlock: (payload) => req('/unlock', { method: 'POST', body: payload, timeoutMs: 0, write: true }),
  unlockPlan: (payload) => req('/unlock/plan', { method: 'POST', body: payload }),

  chargeList: () => req('/charge/list', { method: 'POST', body: {} }),
  chargeBuy: (payload) => req('/charge/buy', { method: 'POST', body: payload, timeoutMs: 0, write: true }),
  chargeUse: (payload) => req('/charge/use', { method: 'POST', body: payload, timeoutMs: 0, write: true }),

  snapshot: () => req('/snapshot', { timeoutMs: 60000 }),
  snapshots: () => req('/snapshots', { timeoutMs: 60000 }),
  savedSnapshot: (userId) => req('/snapshot/' + userId, { timeoutMs: 60000 }),

  reincarnate: (payload) => req('/reincarnate', { method: 'POST', body: payload, timeoutMs: 0, write: true }),

  getConfig: () => req('/config'),
  writeConfig: (payload) => req('/config/write', { method: 'POST', body: payload, timeoutMs: 0, write: true }),
  authv1: (keychip) => req('/authv1', { method: 'POST', body: { keychip }, timeoutMs: 0, write: true }),

  deriveScore: (payload) => req('/score/derive', { method: 'POST', body: payload, timeoutMs: 60000 }),
  chartInfo: (payload) => req('/score/chart', { method: 'POST', body: payload }),

  deliveryList: (payload) => req('/delivery/list', { method: 'POST', body: payload, timeoutMs: 60000 }),
  deliveryDownload: (payload) =>
    req('/delivery/download', { method: 'POST', body: payload, timeoutMs: 0, write: true }),
}

// ---- SSE 日志流 -----------------------------------------------------------
// 后端每条事件 data 是 {"ts":..,"level":..,"text":"..."}；另有 ": ping" 注释心跳
// 和 "event: hello" 握手。
//
// ★ 状态语义（重要）：
//   EventSource 断线时会**自动重连**（浏览器默认约 3s 重试），
//   且 onerror 在「连接建立过程中」也会触发（代理未就绪 / StrictMode 双挂载时
//   前一个连接被 close）。所以不能一收到 error 就永久置为断开 ——
//   否则会自动重连成功也显示"已断开"。
//
//   正确做法：以 es.readyState 为准
//      0 CONNECTING  正在连（含自动重连中）-> 'connecting'
//      1 OPEN        已连上                -> 'open'
//      2 CLOSED      被我们主动 close        -> 'closed'
//   onerror 只用来触发一次状态刷新，具体是什么状态看 readyState。
export function subscribeLog(onLine, onStatus, { openTimeoutMs = 12000 } = {}) {
  const es = new EventSource(API_BASE + '/stream')
  let closedByUs = false
  let settled = false   // 是否已经拿到过 open（之后的重连失败不报警）

  const sync = () => {
    if (closedByUs) return onStatus?.('closed')
    onStatus?.(es.readyState === 1 ? 'open' : 'connecting')
    if (es.readyState === 1) settled = true
  }

  // 连接超时：一直连不上（后端没起 / 地址错）要明确报错，
  // 不能永远显示"连接中"。已经成功过的话，后续重连失败只显示 connecting
  // （EventSource 会继续自动重试）。
  const timer = setTimeout(() => {
    if (!settled && !closedByUs && es.readyState !== 1) {
      onStatus?.('timeout')
    }
  }, openTimeoutMs)

  es.onopen = () => { clearTimeout(timer); sync() }
  es.onerror = sync
  es.addEventListener('hello', sync)

  es.onmessage = (ev) => {
    let line
    try {
      line = JSON.parse(ev.data)
    } catch {
      /* 忽略心跳注释等非 JSON */
      return
    }

    try {
      onLine?.(line)
    } catch (e) {
      console.error('日志行处理失败', e)
    }
  }

  return () => {
    closedByUs = true
    clearTimeout(timer)
    es.close()
  }
}

export function fmtTime(ts) {
  if (!ts) return ''
  const d = new Date(ts * 1000)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

export function fmtSize(n) {
  if (n == null) return '—'
  const u = ['B', 'KB', 'MB', 'GB']
  let i = 0
  let v = Number(n)
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024
    i += 1
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`
}
