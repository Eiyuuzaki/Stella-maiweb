// B1 / B2 回归测试：外域地址守卫、AP 达成率边界与全量谱面不变量。
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  parseApiBase,
  hostOf,
  resolveApiBase,
} from '../src/apibase.js'
import { achievementJudgeErrors, aggregateJudges } from '../src/scoreValidate.js'
import {
  apPerfectCount,
  apJudgeMatrix,
  judgesForDx,
  starOfDx,
} from '../src/dxStars.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const apiFileUrl = pathToFileURL(path.join(repoRoot, 'src', 'api.js')).href
let apiCase = 0

async function importApiWith({ pageHref, storage = {} }) {
  const page = new URL(pageHref)
  const store = new Map(Object.entries(storage))
  const loc = {
    href: page.href,
    search: page.search,
    host: page.host,
    hostname: page.hostname,
    protocol: page.protocol,
    origin: page.origin,
    replace(next) {
      loc.href = next
      loc.search = new URL(next).search
    },
  }
  globalThis.location = loc
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
  }
  globalThis.window = { confirm: () => false }
  const fetchCalls = []
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url: String(url), init })
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true }),
    }
  }
  const mod = await import(`${apiFileUrl}?b1=${++apiCase}`)
  return { mod, store, loc, fetchCalls }
}

// ---- B1：畸形/非 http(s) 地址不得透传给 fetch，且仍按外域处理 ----

const MALFORMED = [
  ['https:evil.com', 'evil.com'],
  ['https:evil.com:8443', 'evil.com:8443'],
  ['http:evil.com', 'evil.com'],
  ['javascript:alert(1)', 'javascript:alert(1)'],
  ['127.0.0.1.evil.com', '127.0.0.1.evil.com'],
  ['localhost.evil.com', 'localhost.evil.com'],
]

for (const [value, expectedHost] of MALFORMED) {
  test(`B1 畸形地址 ${value} 被拦截且按外域处理`, async () => {
    assert.equal(parseApiBase(value).valid, false)
    assert.deepEqual(
      resolveApiBase({ search: `?api=${encodeURIComponent(value)}` }),
      { base: '', source: 'same-origin' },
    )

    const query = `?api=${encodeURIComponent(value)}`
    const { mod, fetchCalls } = await importApiWith({
      pageHref: `http://localhost:5173/${query}`,
    })
    assert.equal(mod.API_SOURCE, 'same-origin')
    assert.equal(mod.API_BASE, '/api')
    assert.equal(mod.API_FOREIGN, true)
    assert.equal(mod.API_HOST, expectedHost)

    const err = await mod.api.upsert({}).catch((e) => e)
    assert.equal(err.code, 'aborted')
    assert.equal(fetchCalls.length, 0)
  })
}

test('B1 storage 外域与畸形 storage 地址均按外域处理', async () => {
  const foreign = await importApiWith({
    pageHref: 'https://stella.example/',
    storage: { 'astral-api-base': 'https://evil.example:8443' },
  })
  assert.equal(foreign.mod.API_SOURCE, 'storage')
  assert.equal(foreign.mod.API_BASE, 'https://evil.example:8443/api')
  assert.equal(foreign.mod.API_FOREIGN, true)
  assert.equal(foreign.mod.API_HOST, 'evil.example:8443')
  const err = await foreign.mod.api.upsert({}).catch((e) => e)
  assert.equal(err.code, 'aborted')
  assert.equal(foreign.fetchCalls.length, 0)

  const malformed = await importApiWith({
    pageHref: 'https://stella.example/',
    storage: { 'astral-api-base': 'https:evil.com' },
  })
  assert.equal(malformed.mod.API_SOURCE, 'same-origin')
  assert.equal(malformed.mod.API_BASE, '/api')
  assert.equal(malformed.mod.API_FOREIGN, true)
  assert.equal(malformed.mod.API_HOST, 'evil.com')
})

test('B1 同源、根相对路径与 storage 同源豁免外域确认', async () => {
  const sameOrigin = await importApiWith({
    pageHref: `https://stella.example/app?api=${encodeURIComponent('https://stella.example')}`,
  })
  assert.equal(sameOrigin.mod.API_SOURCE, 'query')
  assert.equal(sameOrigin.mod.API_FOREIGN, false)
  assert.equal(sameOrigin.mod.API_BASE, 'https://stella.example/api')

  const relative = await importApiWith({
    pageHref: `https://stella.example/?api=${encodeURIComponent('/backend')}`,
  })
  assert.equal(relative.mod.API_SOURCE, 'query')
  assert.equal(relative.mod.API_FOREIGN, false)
  assert.equal(relative.mod.API_BASE, '/backend/api')

  const stored = await importApiWith({
    pageHref: 'https://stella.example/',
    storage: { 'astral-api-base': 'https://stella.example' },
  })
  assert.equal(stored.mod.API_SOURCE, 'storage')
  assert.equal(stored.mod.API_FOREIGN, false)

  // 已生效的同源 query 不应被低优先级残留的畸形 storage 误标为外域
  const queryWins = await importApiWith({
    pageHref: `https://stella.example/?api=${encodeURIComponent('https://stella.example')}`,
    storage: { 'astral-api-base': 'https:evil.com' },
  })
  assert.equal(queryWins.mod.API_SOURCE, 'query')
  assert.equal(queryWins.mod.API_FOREIGN, false)
  assert.equal(queryWins.mod.API_BASE, 'https://stella.example/api')
})

test('B1 loopback 仅在页面本身也是 loopback 时豁免', async () => {
  const localToLoopback = await importApiWith({
    pageHref: `http://localhost:5173/?api=${encodeURIComponent('http://127.0.0.1:8765')}`,
  })
  assert.equal(localToLoopback.mod.API_SOURCE, 'query')
  assert.equal(localToLoopback.mod.API_FOREIGN, false)
  assert.equal(localToLoopback.mod.API_HOST, '127.0.0.1:8765')
  assert.equal(localToLoopback.mod.API_BASE, 'http://127.0.0.1:8765/api')

  const loopbackToLocal = await importApiWith({
    pageHref: `http://127.0.0.1:5173/?api=${encodeURIComponent('http://localhost:8765')}`,
  })
  assert.equal(loopbackToLocal.mod.API_FOREIGN, false)

  const remoteToLoopback = await importApiWith({
    pageHref: `https://stella.example/?api=${encodeURIComponent('http://127.0.0.1:8765')}`,
  })
  assert.equal(remoteToLoopback.mod.API_FOREIGN, true)

  const loopbackToRemote = await importApiWith({
    pageHref: `http://localhost:5173/?api=${encodeURIComponent('https://evil.example')}`,
  })
  assert.equal(loopbackToRemote.mod.API_FOREIGN, true)
})

test('B1 setApiBase 不持久化畸形地址', async () => {
  const { mod, store } = await importApiWith({
    pageHref: 'https://stella.example/?api=https%3Aevil.com',
  })
  mod.setApiBase('https:evil.com')
  assert.equal(store.has('astral-api-base'), false)
  mod.setApiBase('https://back.example:9000/')
  assert.equal(store.get('astral-api-base'), 'https://back.example:9000')
  mod.setApiBase('javascript:alert(1)')
  assert.equal(store.has('astral-api-base'), false)
})

test('B1 hostOf 对相对/畸形值不返回占位主机', () => {
  assert.equal(hostOf('/backend'), '')
  assert.equal(hostOf('127.0.0.1.evil.com'), '')
  assert.equal(hostOf('https://evil.com/a'), 'evil.com')
  assert.equal(hostOf('https://evil.com:8443/a'), 'evil.com:8443')
})

// ---- B2：AP [100.5, 101] 边界与全量谱面不变量 ----

const BOUNDARY_PCT = [
  100.5, 100.5001, 100.501, 100.51, 100.75,
  100.999, 100.9995, 100.9999, 101,
]

function judgeTotal(matrix) {
  return Object.values(matrix).reduce((sum, row) => sum
    + row.CriticalPerfect + row.Perfect + row.Great + row.Good + row.Miss, 0)
}

function assertBoundaryMatrix(matrix, total, pct, label) {
  assert.equal(judgeTotal(matrix), total, `${label} @${pct} 判定总数守恒`)
  const aggregate = aggregateJudges(matrix)
  assert.deepEqual(
    achievementJudgeErrors(pct, aggregate, total),
    [],
    `${label} @${pct} 应通过 scoreValidate 校验`,
  )
  if (pct === 101) {
    assert.equal(aggregate.criticalPerfect, total, `${label} @101 应全 CP`)
  } else if (pct === 100.5) {
    assert.equal(aggregate.perfect, total, `${label} @100.5 应全 Perfect`)
  } else {
    assert.ok(aggregate.criticalPerfect >= 1, `${label} @${pct} 至少 1 个 CP`)
    assert.ok(aggregate.perfect >= 1, `${label} @${pct} 至少 1 个 Perfect`)
  }
}

test('B2 apPerfectCount 在 100.5-101 边界钳位到 [1, total-1]', () => {
  assert.equal(apPerfectCount(10, 100.5), 10)
  assert.equal(apPerfectCount(10, 100.5001), 9)
  assert.equal(apPerfectCount(10, 100.501), 9)
  assert.equal(apPerfectCount(10, 100.51), 9)
  assert.equal(apPerfectCount(10, 100.75), 5)
  assert.equal(apPerfectCount(10, 100.999), 1)
  assert.equal(apPerfectCount(10, 100.9995), 1)
  assert.equal(apPerfectCount(10, 100.9999), 1)
  assert.equal(apPerfectCount(2, 100.9999), 1)
  assert.equal(apPerfectCount(10, 101), null)
  assert.equal(apPerfectCount(10, 100.4), null)
  assert.equal(apPerfectCount(0, 100.75), null)

  const counts = { tap: 4, hold: 2, slide: 1, touch: 1, break: 2 }
  const matrix = apJudgeMatrix(counts, 100.9999)
  const aggregate = aggregateJudges(matrix)
  assert.equal(aggregate.criticalPerfect, 9)
  assert.equal(aggregate.perfect, 1)
  assert.equal(matrix.break.Perfect, 1)
})

test('B2 scoreValidate 100.9999 混合与全 CP 边界', () => {
  const mixed = { criticalPerfect: 99, perfect: 1, great: 0, good: 0, miss: 0 }
  const allCP = { criticalPerfect: 100, perfect: 0, great: 0, good: 0, miss: 0 }
  assert.deepEqual(achievementJudgeErrors(100.9999, mixed, 100), [])
  assert.deepEqual(achievementJudgeErrors(100.9999, allCP, 100), [])
  assert.ok(achievementJudgeErrors(100.99, allCP, 100).length > 0)
  assert.ok(achievementJudgeErrors(101, mixed, 100).length > 0)
  assert.deepEqual(
    achievementJudgeErrors(100.5001, { criticalPerfect: 1, perfect: 99, great: 0, good: 0, miss: 0 }, 100),
    [],
  )
  const allPerfect = { criticalPerfect: 0, perfect: 100, great: 0, good: 0, miss: 0 }
  assert.deepEqual(achievementJudgeErrors(100.5, allPerfect, 100), [])
  assert.deepEqual(achievementJudgeErrors(100.501, allPerfect, 100), [])
  assert.ok(achievementJudgeErrors(100.502, allPerfect, 100).length > 0)
})

test('B2 小物量 total=10 全边界不变量', () => {
  const counts = { tap: 4, hold: 2, slide: 1, touch: 1, break: 2 }
  const total = 10
  for (const pct of BOUNDARY_PCT) {
    const matrix = judgesForDx(counts, total * 3, 'dx', pct)
    assertBoundaryMatrix(matrix, total, pct, 'total=10')
  }
})

test('B2 全量 5554 谱在 [100.5, 101] 的边界不变量', () => {
  const catalog = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'src', 'data', 'version-charts.json'), 'utf8'),
  )
  assert.equal(catalog.charts.length, 5554)
  for (const chart of catalog.charts) {
    for (const pct of BOUNDARY_PCT) {
      const matrix = judgesForDx(chart.notes, chart.total * 3, chart.type, pct)
      assertBoundaryMatrix(matrix, chart.total, pct, `${chart.musicId}:${chart.level}`)
    }
  }
})

test('B2 starOfDx 与达成率推导的星级一致', () => {
  assert.equal(starOfDx(300, 100), 5)
  assert.equal(starOfDx(299, 100), 5)
  assert.equal(starOfDx(199, 100), 0)
  assert.equal(starOfDx(0, 100), 0)
})
