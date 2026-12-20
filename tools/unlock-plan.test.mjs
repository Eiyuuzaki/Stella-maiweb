// R1 回归测试：mock 新增的 /api/unlock/plan 与 /api/score/chart 契约。
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

let child = null
let baseUrl = ''
let serverLog = ''

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer()
    srv.once('error', reject)
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address()
      srv.close(() => resolve(port))
    })
  })
}

async function waitForServer(url, timeoutMs = 8000) {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`)
      if (res.ok) return
    } catch {
      /* 服务尚未就绪 */
    }
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`mock server 未在 ${timeoutMs}ms 内就绪\n${serverLog}`)
}

before(async () => {
  const port = await freePort()
  baseUrl = `http://127.0.0.1:${port}`
  child = spawn(
    process.execPath,
    [path.join(repoRoot, 'mock', 'server.mjs'), '--port', String(port)],
    { cwd: repoRoot, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', (chunk) => { serverLog += chunk })
  child.stderr.on('data', (chunk) => { serverLog += chunk })
  await waitForServer(baseUrl)
})

after(async () => {
  if (!child) return
  const proc = child
  child = null
  const exited = new Promise((resolve) => proc.once('exit', resolve))
  proc.kill()
  await Promise.race([
    exited,
    new Promise((resolve) => setTimeout(() => {
      try { proc.kill('SIGKILL') } catch { /* 已退出 */ }
      resolve()
    }, 3000)),
  ])
})

async function post(pathname, body) {
  const res = await fetch(`${baseUrl}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { res, payload: await res.json() }
}

async function ensureLoggedIn() {
  const status = await (await fetch(`${baseUrl}/api/status`)).json()
  if (status?.session?.logged_in) return
  const { res, payload } = await post('/api/login', { qr: 'mock-qr' })
  assert.equal(res.status, 200, JSON.stringify(payload))
  assert.equal(payload.ok, true)
}

test('R1 mock /api/unlock/plan 未登录被拒（needLogin 拒绝 not_logged_in）', async () => {
  const forced = await post('/api/logout/force', {})
  assert.equal(forced.res.status, 200, JSON.stringify(forced.payload))
  const status = await (await fetch(`${baseUrl}/api/status`)).json()
  assert.equal(status?.session?.logged_in, false)

  const { res, payload } = await post('/api/unlock/plan', { music_ids: [1001, 1002] })
  // mock 的 needLogin() 统一以 409 not_logged_in 拒绝未登录请求（与其它登录态端点一致）。
  assert.equal(res.status, 409, JSON.stringify(payload))
  assert.equal(payload.ok, false)
  assert.equal(payload.code, 'not_logged_in')
})

test('R1 mock /api/unlock/plan 登录后合法参数返回完整字段', async () => {
  await ensureLoggedIn()

  const { res, payload } = await post('/api/unlock/plan', {
    music_ids: [1001, 1002, 1003],
    unlock_master: true,
    unlock_remaster: false,
  })
  assert.equal(res.status, 200, JSON.stringify(payload))
  assert.equal(payload.ok, true)
  const result = payload.result
  assert.equal(result.input_ids, 3)
  assert.deepEqual(result.gap_ids, [])
  assert.equal(result.will_add, 0)
  assert.deepEqual(result.skipped_ids, [1001, 1002, 1003])
  assert.equal(result.unlock_master, true)
  assert.equal(result.unlock_remaster, false)
})

test('R1 mock /api/unlock/plan 非法参数返回 400 bad_request', async () => {
  await ensureLoggedIn()

  const cases = [
    [{ music_ids: '1001' }, 'music_ids 非数组'],
    [{ music_ids: [1001], unlock_master: 'yes' }, 'unlock_master 非布尔'],
    [{ music_ids: [1001], unlock_remaster: 1 }, 'unlock_remaster 非布尔'],
  ]
  for (const [body, label] of cases) {
    const { res, payload } = await post('/api/unlock/plan', body)
    assert.equal(res.status, 400, `${label}: ${JSON.stringify(payload)}`)
    assert.equal(payload.ok, false, label)
    assert.equal(payload.code, 'bad_request', label)
  }
})

test('R1 mock /api/score/chart 返回 base_id/chart_type/level_text/counts/total', async () => {
  const cases = [
    { music_id: 11001, level: 5, base_id: 1001, chart_type: 'dx', level_text: '5' },
    { music_id: 1234, level: 7, base_id: 1234, chart_type: 'standard', level_text: '7' },
  ]
  for (const item of cases) {
    const { res, payload } = await post('/api/score/chart', {
      music_id: item.music_id,
      level: item.level,
    })
    assert.equal(res.status, 200, JSON.stringify(payload))
    assert.equal(payload.ok, true)
    const result = payload.result
    assert.equal(result.base_id, item.base_id)
    assert.equal(result.chart_type, item.chart_type)
    assert.equal(result.level_text, item.level_text)
    for (const key of ['tap', 'hold', 'slide', 'touch', 'break']) {
      assert.ok(Number.isInteger(result.counts[key]) && result.counts[key] >= 0, `${item.music_id} counts.${key}`)
    }
    assert.equal(
      result.total,
      Object.values(result.counts).reduce((sum, value) => sum + value, 0),
    )
  }
})
