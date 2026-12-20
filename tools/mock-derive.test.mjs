// B2 回归测试：mock /api/score/derive 在 AP [100.5, 101] 区间返回的每一行
// 判定矩阵都必须通过 scoreValidate 校验器，并保持判定总数/达成率自洽。
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { achievementJudgeErrors, aggregateJudges } from '../src/scoreValidate.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BOUNDARY_PCT = [
  100.5, 100.5001, 100.501, 100.51, 100.75,
  100.999, 100.9995, 100.9999, 101,
]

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

function judgeTotal(matrix) {
  return Object.values(matrix).reduce((sum, row) => sum
    + row.CriticalPerfect + row.Perfect + row.Great + row.Good + row.Miss, 0)
}

async function derive(counts, pct) {
  const res = await fetch(`${baseUrl}/api/score/derive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      music_id: 1,
      level: 3,
      target_achievement_pct: pct,
      limit: 5,
      counts,
    }),
  })
  const payload = await res.json()
  assert.equal(res.status, 200, `HTTP ${res.status} @${pct}: ${JSON.stringify(payload)}`)
  assert.equal(payload.ok, true)
  return payload.result
}

const CASES = [
  ['total=10', { tap: 4, hold: 2, slide: 1, touch: 1, break: 2 }],
  ['total=52', { tap: 30, hold: 10, slide: 5, touch: 2, break: 5 }],
]

for (const [label, counts] of CASES) {
  test(`B2 mock /api/score/derive ${label} 全边界行均通过校验`, async () => {
    const total = Object.values(counts).reduce((sum, n) => sum + n, 0)
    for (const pct of BOUNDARY_PCT) {
      const result = await derive(counts, pct)
      assert.equal(result.total_notes, total)
      assert.ok(result.rows.length >= 1, `${label} @${pct} 至少一行`)
      for (const row of result.rows) {
        assert.equal(row.achievement_pct, pct)
        const matrix = row.judge_matrix
        assert.equal(judgeTotal(matrix), total, `${label} @${pct} 判定总数守恒`)
        const aggregate = aggregateJudges(matrix)
        assert.deepEqual(
          achievementJudgeErrors(pct, aggregate, total),
          [],
          `${label} @${pct} 行矩阵应通过 scoreValidate`,
        )
        const dx = Object.values(matrix).reduce((sum, cell) => sum
          + cell.CriticalPerfect * 3 + cell.Perfect * 2 + cell.Great, 0)
        assert.equal(row.dx, dx, `${label} @${pct} dx 与矩阵一致`)

        if (pct === 101) {
          assert.equal(aggregate.criticalPerfect, total, `${label} @101 全 CP`)
        } else if (pct === 100.5) {
          assert.equal(aggregate.perfect, total, `${label} @100.5 全 Perfect`)
        } else {
          assert.ok(aggregate.criticalPerfect >= 1, `${label} @${pct} 至少 1 CP`)
          assert.ok(aggregate.perfect >= 1, `${label} @${pct} 至少 1 Perfect`)
        }
      }
    }
  })
}
