// 后端地址解析 —— 纯函数，不碰任何浏览器 API，便于单测。
//
// 前端与后端是**两个独立的项目**。前端不应该知道后端是谁、在哪里，
// 只需要知道「怎么找到一个后端」。解析顺序（第一个非空者生效）：
//
//   1. URL 查询参数  ?api=http://host:port   便于分享「自带后端」的链接
//   2. localStorage  astral-api-base         用户在界面里手动填的
//   3. 构建时变量    VITE_API_BASE           部署时烧进产物
//   4. 空字符串                              同源，由 Vite 代理 / 反代转发 /api
//
// 任何一级都能把前端指向另一个后端实现 —— 只要它实现了同样的 HTTP 契约
// （见 web/README.md「后端契约」）。
//
// ★ normalize() 除了去首尾空白和尾斜杠，还会 decodeURIComponent ——
//   否则 "?api=%20" 这种值会被当成非空字符串，请求打到 http://%20/... 上，
//   表现为莫名其妙的 404。

export const LS_KEY = 'astral-api-base'
export const QUERY_KEY = 'api'

export const SOURCE_LABELS = {
  query: 'URL 参数指定',
  storage: '手动设置',
  env: '构建时配置',
  'same-origin': '同源（/api）',
}

export function normalize(url) {
  let s = String(url == null ? '' : url).trim()

  // URL 参数可能是百分号编码的（?api=http%3A%2F%2Fhost%3A8765）
  if (s.includes('%')) {
    try {
      s = decodeURIComponent(s).trim()
    } catch {
      /* 非法百分号序列就按原文走 */
    }
  }

  return s.replace(/\/+$/, '')
}

const PLACEHOLDER_BASE = 'http://placeholder.invalid/'

function parseUrl(value, baseHref = PLACEHOLDER_BASE) {
  try {
    return new URL(value, baseHref)
  } catch {
    return null
  }
}

function parseAbsoluteUrl(value) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

// 仅允许根相对路径（单前导斜杠）；双斜杠是协议相对地址，不能当同源路径。
function isRootRelative(value) {
  return value.startsWith('/') && !value.startsWith('//')
}

// 统一按浏览器真实 URL 解析规则识别后端地址：
// - 空串 / 根相对路径视为同源（relative=true）
// - 只接受带 :// 的绝对 http(s) 地址，或 //host 的协议相对地址
// - https:evil.com、javascript:... 等无 // 的伪协议 / 畸形值 valid=false；
//   同时保留真实解析出的协议与 host，供外域判定 fail-closed。
export function parseApiBase(base, baseHref = PLACEHOLDER_BASE) {
  const value = String(base == null ? '' : base).trim()
  const invalid = {
    valid: false,
    relative: false,
    http: false,
    protocol: '',
    host: '',
    hostname: '',
    origin: '',
    href: '',
  }
  if (!value) {
    return { ...invalid, valid: true, relative: true, http: true }
  }
  const baseUrl = parseUrl(baseHref) || parseUrl(PLACEHOLDER_BASE)
  if (isRootRelative(value) && !value.includes('\\')) {
    const url = parseUrl(value, baseHref)
    if (url && baseUrl && url.origin === baseUrl.origin) {
      return {
        valid: true,
        relative: true,
        http: url.protocol === 'http:' || url.protocol === 'https:',
        protocol: url.protocol,
        host: '',
        hostname: '',
        origin: url.origin,
        href: url.href,
      }
    }
    return invalid
  }

  const explicit = /^[a-z][a-z\d+.-]*:\/\//i.test(value)
    || (value.startsWith('//') && !value.startsWith('///'))
  const schemeOrUrl = /^[a-z][a-z\d+.-]*:/i.test(value)
    ? parseAbsoluteUrl(value)
    : null
  const url = schemeOrUrl || parseUrl(value, baseHref)
  if (!url) return invalid
  const http = url.protocol === 'http:' || url.protocol === 'https:'
  const valid = explicit && !value.includes('\\') && http && Boolean(url.host)
  return {
    valid,
    relative: false,
    http,
    protocol: url.protocol,
    host: url.host,
    hostname: url.hostname,
    origin: url.origin,
    href: url.href,
  }
}

export function hostOf(base) {
  const value = String(base == null ? '' : base).trim()
  if (!value) return ''
  if (isRootRelative(value) && !value.includes('\\')) return ''

  const schemePrefixed = /^[a-z][a-z\d+.-]*:/i.test(value)
  const url = schemePrefixed ? parseAbsoluteUrl(value) : parseUrl(value, PLACEHOLDER_BASE)
  if (!url) return ''
  // 无协议/无 // 的普通字符串会被解析到占位主机，不能把它当成有效后端地址。
  const explicit = /^[a-z][a-z\d+.-]*:\/\//i.test(value) || value.startsWith('//')
  if (!schemePrefixed && !explicit && url.host === 'placeholder.invalid') return ''
  return url.host
}

export function isLoopbackHost(hostname) {
  let value = String(hostname == null ? '' : hostname).trim().toLowerCase()
  if (value.startsWith('[') && value.endsWith(']')) {
    value = value.slice(1, -1)
  }
  if (value.endsWith('.')) value = value.slice(0, -1)

  return value === 'localhost' ||
    value === '127.0.0.1' ||
    value === '::1' ||
    value.endsWith('.localhost')
}

// 只接受看起来像后端地址的值：空 / 单斜杠 / 纯空白都视为「未指定」，
// 让它继续往下回落，而不是变成一个畸形的 base。
function usable(url) {
  const n = normalize(url)
  if (!n) return ''
  // 只放行可解析为 http(s) 绝对地址 / 协议相对地址 / 根相对路径的值；
  // 畸形伪协议（https:evil.com、javascript:...）在这里直接拦截，绝不透传给 fetch。
  return parseApiBase(n).valid ? n : ''
}

export function resolveApiBase({ search = '', storage = null, envBase = '' } = {}) {
  // 1) ?api=
  let q = ''
  try {
    q = new URLSearchParams(search).get(QUERY_KEY) || ''
  } catch {
    q = ''
  }
  q = usable(q)
  if (q) return { base: q, source: 'query' }

  // 2) localStorage
  let ls = ''
  try {
    ls = storage ? storage.getItem(LS_KEY) || '' : ''
  } catch {
    ls = ''
  }
  ls = usable(ls)
  if (ls) return { base: ls, source: 'storage' }

  // 3) 构建时环境变量
  const env = usable(envBase)
  if (env) return { base: env, source: 'env' }

  // 4) 同源
  return { base: '', source: 'same-origin' }
}
