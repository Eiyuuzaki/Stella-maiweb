import React from 'react'
import ReactDOM from 'react-dom/client'
import CssBaseline from '@mui/material/CssBaseline'
import { ThemeProvider } from '@mui/material/styles'
import { makeTheme } from './theme.js'
import { AppProvider, useApp } from './store.jsx'
import App from './App.jsx'
import ErrorBoundary from './ErrorBoundary.jsx'
import './ui-font.css'

function showFatal(host, title, error) {
  const target = host || document.body
  if (!target) return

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
  const stack = error?.stack ? `\n\n${String(error.stack).split('\n').slice(0, 12).join('\n')}` : ''
  pre.textContent = `${title}\n${error?.name || 'Error'}: ${error?.message || String(error)}${stack}`
  target.replaceChildren(pre)
}

function Root() {
  const { mode } = useApp()
  const theme = React.useMemo(() => makeTheme(mode), [mode])
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <App />
    </ThemeProvider>
  )
}

export function start() {
  const container = document.getElementById('root')
  if (!container) {
    showFatal(document.body, '#root 不存在 —— index.html 被改坏了？')
    return
  }

  try {
    ReactDOM.createRoot(container).render(
      <React.StrictMode>
        <ErrorBoundary>
          <AppProvider>
            <Root />
          </AppProvider>
        </ErrorBoundary>
      </React.StrictMode>,
    )
  } catch (err) {
    // 同步挂载失败：把错误直接写进页面，别白屏
    showFatal(container, '挂载失败：', err)
  }
}

start()
