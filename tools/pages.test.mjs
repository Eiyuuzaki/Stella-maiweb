// B3/B4/B5 回归测试：在 jsdom + React 18 StrictMode 下直接挂载真实页面组件。
import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { JSDOM } from 'jsdom'
import { loadPage } from './pageHarness.mjs'
import { useMountedRef } from '../src/useMountedRef.js'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pagePath = (name) => path.join(repoRoot, 'src', name)

const dom = new JSDOM('<!doctype html><html><body></body></html>', {
  url: 'http://localhost:5173/',
})
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.HTMLElement = dom.window.HTMLElement
globalThis.HTMLInputElement = dom.window.HTMLInputElement
globalThis.Node = dom.window.Node
globalThis.Event = dom.window.Event
globalThis.localStorage = dom.window.localStorage
globalThis.IS_REACT_ACT_ENVIRONMENT = true

const { createRoot } = await import('react-dom/client')
const act = React.act

const storeStub = `
export function useApp() {
  return globalThis.__pageStore || {}
}
`

const apiStub = `
export const API_QUERY_FOREIGN = false
export const API_FOREIGN = false
export const API_BASE = '/api'
export const API_HOST = ''
export const API_SOURCE = 'same-origin'
export const API_SOURCE_LABELS = ''
export async function confirmForeignApi() { return true }
export function clearQueryApi() {}
export function setApiBase() {}
export const api = new Proxy({}, {
  get(_target, prop) {
    return (...args) => {
      const impl = globalThis.__pageApi && globalThis.__pageApi[prop]
      if (typeof impl !== 'function') {
        throw new Error('测试未配置 API: ' + String(prop))
      }
      return impl(...args)
    }
  },
})
export function fmtSize(n) {
  if (n == null) return '-'
  if (n < 1024) return n + ' B'
  return (n / 1024).toFixed(1) + ' KB'
}
export function fmtTime(ts) { return ts ? String(ts) : '' }
`

const componentsStub = `
import React from 'react'
export function Section({ title, subtitle, right, children }) {
  return React.createElement(
    'section',
    null,
    title ? React.createElement('h2', null, title) : null,
    subtitle ? React.createElement('p', null, subtitle) : null,
    right || null,
    children,
  )
}
export function StatusChip({ children }) {
  return React.createElement('span', { 'data-testid': 'status' }, children)
}
export function JsonBox({ data }) {
  return React.createElement('pre', { 'data-testid': 'json' }, JSON.stringify(data))
}
export function NumField({ label, value, onChange }) {
  return React.createElement('input', {
    'aria-label': label,
    value: value == null ? '' : String(value),
    onChange: (event) => onChange && onChange(event.target.value),
  })
}
export function DangerConfirm({ open, children }) {
  return open ? React.createElement('div', { 'data-testid': 'confirm' }, children) : null
}
`

const upsertStub = `
export function NeedLogin() { return null }
`

const versionChartsStub = `
export const VERSIONS = [{ id: 1, title: '测试版本' }]
export const CHART_LEVELS = [
  { id: 0, label: 'Basic' },
  { id: 1, label: 'Advanced' },
  { id: 2, label: 'Expert' },
  { id: 3, label: 'Master' },
  { id: 4, label: 'Re:Master' },
]
export function chartsForVersion(versionId, opts) {
  const levels = (opts && opts.levels) || [0, 1, 2, 3, 4]
  const type = (opts && opts.type) || 'all'
  if (versionId !== 1 || levels.indexOf(3) === -1) return []
  if (type !== 'all' && type !== 'dx') return []
  return [{
    musicId: 101,
    level: 3,
    total: 100,
    type: 'dx',
    title: '测试曲',
    notes: { tap: 80, hold: 10, slide: 5, touch: 5, break: 0 },
  }]
}
export function versionLogo() { return '' }
`

function makeStore(session) {
  return {
    session,
    busy: false,
    notify: () => {},
    refreshStatus: async () => {},
    logColors: { panelBg: '', panelBorder: '' },
    act: async (fn) => {
      try {
        return await fn()
      } catch {
        return null
      }
    },
  }
}

function resetPageGlobals(store, api) {
  globalThis.__pageStore = store
  globalThis.__pageApi = api
}

async function mountPage(Component, props) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => {
    root.render(
      React.createElement(
        React.StrictMode,
        null,
        React.createElement(Component, props),
      ),
    )
  })
  return {
    container,
    unmount: async () => {
      await act(async () => { root.unmount() })
      container.remove()
    },
  }
}

async function flush(ms = 0) {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms))
  })
}

async function waitFor(check, message = '等待条件超时', timeout = 3000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (check()) return
    await flush(10)
  }
  assert.fail(message)
}

async function setInputValue(container, label, value) {
  const input = container.querySelector(`input[aria-label="${label}"]`)
  assert.ok(input, `找不到输入框 ${label}`)
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
  await act(async () => {
    setter.call(input, String(value))
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
}

async function click(el) {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }))
  })
}

function starButton(container, star) {
  return [...container.querySelectorAll('button')]
    .find((btn) => btn.textContent.trim() === `${star} 星`)
}

// ---- B5：useMountedRef ----

test('B5 useMountedRef 在 StrictMode 双挂载后保持 true，卸载后置 false', async () => {
  function Probe({ holder }) {
    const mountedRef = useMountedRef()
    holder.ref = mountedRef
    return React.createElement('span', null, String(mountedRef.current))
  }
  const holder = {}
  const view = await mountPage(Probe, { holder })
  await flush(0)
  assert.equal(holder.ref.current, true)
  assert.equal(view.container.textContent, 'true')
  await view.unmount()
  assert.equal(holder.ref.current, false)
})

// ---- B4：SnapshotPage 未登录挂载即加载存档 ----

test('B4 SnapshotPage 未登录挂载即调用 snapshots 并展示存档', async () => {
  let savedCalls = 0
  resetPageGlobals(makeStore({ logged_in: false, user_id: null }), {
    snapshots: async () => {
      savedCalls += 1
      return { ok: true, result: [{ user_id: 9001, size: 2048, mtime: 1766000000 }] }
    },
    snapshot: async () => { throw new Error('未登录不应刷新当前会话快照') },
    savedSnapshot: async () => { throw new Error('未触发查看存档') },
  })
  const mod = await loadPage(pagePath('SnapshotPage.jsx'), {
    './store.jsx': storeStub,
    './api.js': apiStub,
    './components.jsx': componentsStub,
    './UpsertPage.jsx': upsertStub,
  })
  const view = await mountPage(mod.default)
  await waitFor(
    () => view.container.textContent.includes('9001'),
    'SnapshotPage 未登录挂载后未加载存档列表',
  )
  assert.ok(savedCalls >= 1)
  assert.match(view.container.textContent, /2\.0 KB/)
  assert.doesNotMatch(view.container.textContent, /还没有任何存档/)
  await view.unmount()
})

// ---- B5：ChargePage / CollectionPage 在 StrictMode 双挂载后仍可刷新/提交 ----

test('B5 ChargePage StrictMode 双挂载后刷新票券仍落地', async () => {
  let calls = 0
  resetPageGlobals(makeStore({ logged_in: true, user_id: 7 }), {
    chargeList: async () => {
      calls += 1
      return {
        ok: true,
        result: {
          list: [{ chargeId: 5, stock: 1, purchaseDate: '2026-01-01', validDate: '2026-02-01' }],
          held: [{ chargeId: 5, stock: 1 }],
          guard: { has_fresh_read: true, fresh_sec: 60, last_read_age: 0, purchased: [] },
        },
      }
    },
  })
  const mod = await loadPage(pagePath('ChargePage.jsx'), {
    './store.jsx': storeStub,
    './api.js': apiStub,
    './components.jsx': componentsStub,
    './UpsertPage.jsx': upsertStub,
  })
  const view = await mountPage(mod.default)
  await waitFor(
    () => view.container.textContent.includes('持有 1 张')
      || view.container.textContent.includes('加载失败'),
    'ChargePage 刷新未完成',
  )
  const text = view.container.textContent
  assert.match(text, /持有 1 张/)
  assert.match(text, /5倍チケット/)
  assert.doesNotMatch(text, /加载中…/)
  assert.ok(calls >= 2, `StrictMode 下应双调用刷新，实际 ${calls}`)
  await view.unmount()
})

test('B5 CollectionPage StrictMode 双挂载后预检结果仍落地', async () => {
  let upserts = 0
  resetPageGlobals(makeStore({ logged_in: true, user_id: 7 }), {
    snapshot: async () => ({
      ok: true,
      result: {
        nodes: {
          userItemList: [
            { itemKind: 3, itemId: 1001, stock: 1 },
            { itemKind: 3, itemId: 1002, stock: 0 },
          ],
        },
      },
    }),
    upsert: async (payload) => {
      upserts += 1
      return { ok: true, result: { dry_run: true, payload } }
    },
  })
  const mod = await loadPage(pagePath('CollectionPage.jsx'), {
    './store.jsx': storeStub,
    './api.js': apiStub,
    './components.jsx': componentsStub,
  })
  const view = await mountPage(mod.default)
  await waitFor(
    () => view.container.textContent.includes('1 条'),
    'CollectionPage 基线未加载',
  )
  assert.match(view.container.textContent, /已登录/)

  await setInputValue(view.container, '收藏品编号', '1001')
  await waitFor(
    () => view.container.textContent.includes('编号 1001 已拥有'),
    '收藏品编号输入未生效',
  )
  const precheck = [...view.container.querySelectorAll('button')]
    .find((btn) => btn.textContent.trim() === '预检')
  assert.ok(precheck, '未找到预检按钮')
  assert.equal(precheck.disabled, false)
  await click(precheck)
  await waitFor(
    () => Boolean(view.container.querySelector('[data-testid="json"]')),
    'CollectionPage 预检结果未渲染',
  )
  assert.equal(upserts, 1)
  assert.match(view.container.textContent, /dry_run/)
  await view.unmount()
})

// ---- B3：VersionPresetPage 冲突星级选择禁用并提示 ----

test('B3 VersionPresetPage 禁用冲突星级并提示，选择匹配星级后提示一致', async () => {
  resetPageGlobals(makeStore({ logged_in: true, user_id: 7 }), {
    snapshot: async () => ({ ok: true, result: { nodes: {} } }),
  })
  const mod = await loadPage(pagePath('VersionPresetPage.jsx'), {
    './store.jsx': storeStub,
    './api.js': apiStub,
    './components.jsx': componentsStub,
    './versionCharts.js': versionChartsStub,
  })
  const view = await mountPage(mod.default)
  await waitFor(() => Boolean(starButton(view.container, 5)), '星级按钮未渲染')

  // 固定达成率 101 -> 全 CP -> 5★，与默认所选 5★ 一致
  await setInputValue(view.container, '最高达成率', '101')
  await setInputValue(view.container, '最低达成率', '101')
  await waitFor(
    () => view.container.textContent.includes('当前实际为 5★（与所选一致）'),
    '101 一致提示未出现',
  )
  assert.equal(starButton(view.container, 5).disabled, false)
  for (let star = 0; star < 5; star += 1) {
    assert.equal(starButton(view.container, star).disabled, true)
  }
  assert.doesNotMatch(view.container.textContent, /冲突/)

  // 切到 99-100.4 -> 非 AP 区间 -> 0★，与所选 5★ 冲突
  await setInputValue(view.container, '最低达成率', '99')
  await setInputValue(view.container, '最高达成率', '100.4')
  await waitFor(
    () => view.container.textContent.includes('实际星级为 0★'),
    '冲突提示未出现',
  )
  assert.match(view.container.textContent, /与所选 5★ 冲突/)
  assert.equal(starButton(view.container, 0).disabled, false)
  for (let star = 1; star <= 5; star += 1) {
    assert.equal(starButton(view.container, star).disabled, true)
  }

  // 选择匹配的 0★ 后冲突提示消失
  await click(starButton(view.container, 0))
  await waitFor(
    () => view.container.textContent.includes('当前实际为 0★（与所选一致）'),
    '选择 0★ 后一致提示未出现',
  )
  assert.equal(starButton(view.container, 0).disabled, false)
  assert.doesNotMatch(view.container.textContent, /冲突/)
  await view.unmount()
})
