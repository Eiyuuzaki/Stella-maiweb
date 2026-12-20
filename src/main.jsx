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

// 捕获 React 之外的错误（模块加载失败、异步抛错等）
// —— 这些不会触发 ErrorBoundary，但同样会导致白屏。
window.addEventListener('error', (e) => {
  console.error('[window.onerror]', e.message, e.error?.stack || '')
  renderFatal('运行时错误', e.error || e.message)
})
window.addEventListener('unhandledrejection', (e) => {
  console.error('[unhandledrejection]', e.reason?.message || e.reason)
  renderFatal('未处理的异步错误', e.reason)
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
