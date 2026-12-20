import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// 开发期把 /api 代理到常驻的 Python 后端（server/main.py）。
// 这样前端用相对路径发请求，同源、无 CORS、EventSource 也能直接用。
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const parsed = Number(env.VITE_PORT)
  const port = Number.isInteger(parsed) && parsed > 0 && parsed < 65536 ? parsed : 5173

  return {
    plugins: [react()],
    server: {
      // VITE_PORT 提供默认端口；命令行 --port 的优先级更高，由 Vite 处理。
      port,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:8765',
          changeOrigin: true,
          // SSE 不能被缓冲，否则日志流会一次全涌过来
          configure: (proxy) => {
            proxy.on('proxyRes', (proxyRes) => {
              if (String(proxyRes.headers['content-type'] || '').includes('text/event-stream')) {
                proxyRes.headers['cache-control'] = 'no-cache, no-transform'
                proxyRes.headers['x-accel-buffering'] = 'no'
              }
            })
          },
        },
      },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
    },
  }
})
