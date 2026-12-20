function errorMessage(error) {
  const name = error?.name || 'Error'
  const message = error?.message || String(error || '未知错误')
  const stack = error?.stack ? `\n\n${String(error.stack)}` : ''
  return `${name}: ${message}${stack}`
}

function renderFatal(title, error) {
  const root = document.getElementById('root')
  if (root && root.childNodes.length > 0) return

  const host = root || document.body
  if (!host) return

  const pre = document.createElement('pre')
  pre.style.cssText = [
    'color:#ffb4ab',
    'background:#410002',
    'margin:0',
    'padding:24px',
    'font:13px Consolas,monospace',
    'white-space:pre-wrap',
    'word-break:break-word',
  ].join(';')
  pre.textContent = `${title}\n${errorMessage(error)}`
  host.replaceChildren(pre)
}

let runtimeNoticeHost = null
const runtimeNoticeTexts = new Set()

function isBenignGlobalError(error) {
  const name = error?.name || ''
  const message = error?.message || String(error || '')
  return name === 'AbortError' || /ResizeObserver loop/i.test(message)
}

function showRuntimeNotice(title, error) {
  const message = error?.message || String(error || '未知错误')
  const text = `${title}：${message}`
  if (runtimeNoticeTexts.has(text) || !document.body) return

  if (!runtimeNoticeHost) {
    runtimeNoticeHost = document.createElement('div')
    runtimeNoticeHost.style.cssText = [
      'position:fixed',
      'top:12px',
      'left:12px',
      'right:12px',
      'z-index:2147483647',
      'display:flex',
      'flex-direction:column',
      'gap:8px',
      'pointer-events:none',
    ].join(';')
    document.body.appendChild(runtimeNoticeHost)
  }

  runtimeNoticeTexts.add(text)
  const notice = document.createElement('div')
  notice.style.cssText = [
    'display:flex',
    'align-items:center',
    'justify-content:space-between',
    'gap:16px',
    'padding:12px 16px',
    'color:#ffb4ab',
    'background:#410002',
    'border:1px solid #ffb4ab',
    'border-radius:8px',
    'font:14px system-ui,sans-serif',
    'box-shadow:0 4px 16px #0006',
    'pointer-events:auto',
  ].join(';')
  notice.setAttribute('role', 'alert')

  const label = document.createElement('span')
  label.textContent = text
  notice.appendChild(label)

  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '×'
  close.setAttribute('aria-label', '关闭错误提示')
  close.style.cssText = [
    'flex:none',
    'border:0',
    'padding:0 4px',
    'color:inherit',
    'background:transparent',
    'font:22px system-ui,sans-serif',
    'cursor:pointer',
  ].join(';')
  close.addEventListener('click', () => {
    runtimeNoticeTexts.delete(text)
    notice.remove()
    if (runtimeNoticeHost && runtimeNoticeHost.childNodes.length === 0) {
      runtimeNoticeHost.remove()
      runtimeNoticeHost = null
    }
  })
  notice.appendChild(close)
  runtimeNoticeHost.appendChild(notice)
}

function handleGlobalError(title, error) {
  if (isBenignGlobalError(error)) return

  const root = document.getElementById('root')
  if (root && root.childNodes.length > 0) {
    showRuntimeNotice(title, error)
    return
  }
  renderFatal(title, error)
}

// 捕获 React 之外的错误（模块加载失败、异步抛错等）
// —— 这些不会触发 ErrorBoundary，但同样会导致白屏。
// React 已挂载时只弹非破坏横幅（良性错误直接忽略）；仅挂载前/同步挂载失败
// （root 仍为空）才接管整页，模块加载失败由下方 bootstrap catch 接管。
window.addEventListener('error', (e) => {
  console.error('[window.onerror]', e.message, e.error?.stack || '')
  handleGlobalError('运行时错误', e.error || e.message)
})
window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandledrejection]', e.reason?.message || e.reason)
  handleGlobalError('未处理的异步错误', e.reason)
})

import('./bootstrap.jsx').catch((err) => {
  console.error('[bootstrap]', err)
  renderFatal('模块加载失败', err)
})

// main.jsx 持有入口生命周期，Fast Refresh 无法安全地半更新它 ——
// 任何改动都整页 reload，避免「模块更新了但 React 树还是旧的」这种半死状态。
if (import.meta.hot) {
  import.meta.hot.invalidate()
}
