// 机台预设（Profile）管理。
//
// ★ 设计原则：预设只存在浏览器 localStorage，**不依赖后端**。
//   这样即使后端完全摘离、换成别的实现，预设依然可用。
//   后端只负责两件「必须服务端做」的事：
//     1) 读 Astral/config.py 当前生效的值
//     2) 把选中的预设写进 config.py（并热加载）
//   这两件事能力探测失败时（后端不是 Python 参考实现），
//   前端降级为「导出 config.py 片段让用户自己粘贴」。
//
// 数据结构：
//   { id, name, client_id, region_id, place_id, place_name, region_name,
//     note, created_at, updated_at }

import { useCallback, useEffect, useRef, useState } from 'react'
import { api, API_BASE } from './api.js'

export const LS_KEY = 'astral-machine-profiles'
export const ACTIVE_KEY = 'astral-machine-active'
export const CONFIG_FIELDS = [
  { key: 'client_id', label: 'CLIENT_ID', hint: 'Keychip 短值：15 位 Keychip 去掉连字符取前 11 位，形如 A63E01ABCDE' },
  { key: 'region_id', label: 'REGION_ID', hint: '你所在区域 ID' },
  { key: 'place_id', label: 'PLACE_ID', hint: '你所在店铺 ID' },
  { key: 'place_name', label: 'PLACE_NAME', hint: '店铺名（开机时由 ALL.Net 认证下发，可用下面的「反查」自动获取）' },
  { key: 'region_name', label: 'REGION_NAME', hint: '区域名（同上）' },
]

export function blankProfile() {
  return { client_id: '', region_id: 0, place_id: 0, place_name: '', region_name: '' }
}

// 统一输入类型，避免异常值进入预设状态。
export function coerceProfileString(v) {
  if (typeof v === 'string') return v
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : null
  if (typeof v === 'boolean') return String(v)
  if (v === null || v === undefined) return ''
  return null
}

// 统一 ID 数字格式，避免配置片段出现 NaN。
export function parseProfileInt(v) {
  if (v === undefined || v === null) return 0
  if (typeof v === 'number') {
    return v >= 0 && Number.isSafeInteger(v) ? v : null
  }
  if (typeof v === 'string') {
    const text = v.trim()
    if (!text) return 0
    if (!/^\d+$/.test(text)) return null
    const number = Number(text)
    return Number.isSafeInteger(number) ? number : null
  }
  return null
}

// 只保留已知字段，阻断对象、数组等异常值。
export function sanitizeProfile(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null
  const proto = Object.getPrototypeOf(raw)
  if (proto !== Object.prototype && proto !== null) return null
  if (Object.keys(raw).length === 0) return null

  const clientId = coerceProfileString(raw.client_id)
  const placeName = coerceProfileString(raw.place_name)
  const regionName = coerceProfileString(raw.region_name)
  const name = coerceProfileString(raw.name)
  const note = coerceProfileString(raw.note)
  const regionId = parseProfileInt(raw.region_id)
  const placeId = parseProfileInt(raw.place_id)

  if (clientId === null || placeName === null || regionName === null
      || name === null || note === null || regionId === null || placeId === null) {
    return null
  }

  const now = Date.now()
  const createdAt = typeof raw.created_at === 'number'
    && Number.isFinite(raw.created_at) && raw.created_at > 0
    ? Math.floor(raw.created_at) : now
  const updatedAt = typeof raw.updated_at === 'number'
    && Number.isFinite(raw.updated_at) && raw.updated_at > 0
    ? Math.floor(raw.updated_at) : now

  return {
    id: typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : undefined,
    name,
    client_id: clientId,
    region_id: regionId,
    place_id: placeId,
    place_name: placeName,
    region_name: regionName,
    note,
    created_at: createdAt,
    updated_at: updatedAt,
  }
}

function createProfileId() {
  return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

// 清洗导入和存储列表，并为缺失或重复的 ID 生成唯一值。
export function sanitizeProfileList(list) {
  const profiles = []
  const seen = new Set()
  let dropped = 0

  for (const raw of list) {
    const clean = sanitizeProfile(raw)
    if (!clean) {
      dropped += 1
      continue
    }

    let profile = clean
    if (!profile.id || seen.has(profile.id)) {
      let id = createProfileId()
      while (seen.has(id)) id = createProfileId()
      profile = { ...profile, id }
    }

    seen.add(profile.id)
    profiles.push(profile)
  }

  return { profiles, dropped }
}

export function deriveKeychip(p) {
  const clientId = coerceProfileString(p?.client_id)
  if (!clientId) return ''
  const placeId = parseProfileInt(p?.place_id)
  return clientId.slice(0, 4) + '-' + clientId.slice(4) + String(placeId === null ? 0 : placeId)
}

function load() {
  try {
    const raw = localStorage.getItem(LS_KEY)
    if (!raw) return []
    const arr = JSON.parse(raw)
    return Array.isArray(arr) ? sanitizeProfileList(arr).profiles : []
  } catch {
    return []
  }
}

function save(list) {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式 / 配额满：预设功能不可用，但不该让页面崩 */
  }
}

function loadActive() {
  try { return localStorage.getItem(ACTIVE_KEY) || '' } catch { return '' }
}

export function useProfiles() {
  const [profiles, setProfiles] = useState(load)
  const profilesRef = useRef(profiles)
  const [activeId, setActiveId] = useState(loadActive)

  useEffect(() => { save(profiles) }, [profiles])

  const setActive = useCallback((id) => {
    setActiveId(id || '')
    try {
      if (id) localStorage.setItem(ACTIVE_KEY, id)
      else localStorage.removeItem(ACTIVE_KEY)
    } catch { /* ignore */ }
  }, [])

  const upsert = useCallback((profile) => {
    const clean = sanitizeProfile(profile)
    if (!clean) return null

    const current = profilesRef.current
    const now = Date.now()
    let result
    let next

    if (clean.id) {
      const existing = current.find((p) => p.id === clean.id)
      result = existing
        ? { ...existing, ...clean, id: clean.id, created_at: existing.created_at, updated_at: now }
        : { ...clean, created_at: clean.created_at || now, updated_at: now }
      next = existing
        ? current.map((p) => p.id === clean.id ? result : p)
        : [...current, result]
    } else {
      result = {
        ...clean,
        id: createProfileId(),
        created_at: now,
        updated_at: now,
      }
      next = [...current, result]
    }

    profilesRef.current = next
    setProfiles(next)
    return result
  }, [])

  const remove = useCallback((id) => {
    const next = profilesRef.current.filter((p) => p.id !== id)
    profilesRef.current = next
    setProfiles(next)

    let active = ''
    try { active = localStorage.getItem(ACTIVE_KEY) || '' } catch { /* ignore */ }
    if (active === id) {
      try { localStorage.removeItem(ACTIVE_KEY) } catch { /* ignore */ }
    }
    // localStorage 不可用时也要清状态，避免 activeId 指向已删预设
    setActiveId((cur) => (cur === id ? '' : cur))
  }, [])

  const active = profiles.find((p) => p.id === activeId) || null

  return { profiles, activeId, active, setActive, upsert, remove }
}

// ---- 导入 / 导出 -----------------------------------------------------------

export function exportProfiles(profiles) {
  const blob = new Blob([JSON.stringify({ app: 'astral-webui', version: 1, profiles }, null, 2)],
    { type: 'application/json' })
  const a = document.createElement('a')
  const url = URL.createObjectURL(blob)
  a.href = url
  a.download = 'astral-machine-profiles.json'
  document.body.appendChild(a)
  a.click()
  a.remove()
  // ★ revoke 不能紧跟 click：部分浏览器在下载还没真正开始时就会失效
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}

export async function importProfiles(file) {
  const text = await file.text()
  const data = JSON.parse(text)
  const list = Array.isArray(data) ? data : data?.profiles
  if (!Array.isArray(list)) throw new Error('文件里没有 profiles 数组')

  const prepared = list.map((p) => (
    p !== null && typeof p === 'object' && !Array.isArray(p)
      ? { ...p, id: undefined }
      : p
  ))
  const result = sanitizeProfileList(prepared)
  const now = Date.now()

  return {
    profiles: result.profiles.map((p) => ({
      ...p,
      created_at: now,
      updated_at: now,
    })),
    dropped: result.dropped,
  }
}

// ---- 生成 config.py 片段（后端不支持写盘时的降级方案）-----------------------

export function toConfigSnippet(p) {
  const q = (s) => JSON.stringify(coerceProfileString(s) ?? '')
  const regionId = parseProfileInt(p?.region_id)
  const placeId = parseProfileInt(p?.place_id)

  return [
    '# ---- 第二节「机台与店铺标识」----',
    'CLIENT_ID = ' + q(p?.client_id),
    'REGION_ID = ' + (regionId === null ? 0 : regionId),
    'PLACE_ID = ' + (placeId === null ? 0 : placeId),
    'PLACE_NAME = ' + q(p?.place_name),
    'REGION_NAME = ' + q(p?.region_name),
    '# KEYCHIP_ID 由上面两个值推导，不要手改：',
    '# KEYCHIP_ID = ' + JSON.stringify(deriveKeychip(p)),
  ].join('\n')
}

// ---- 后端能力探测 ----------------------------------------------------------

export function useConfigCapability() {
  const [cap, setCap] = useState({ checked: false, supported: false, reason: '' })

  const probe = useCallback(async () => {
    try {
      const r = await api.getConfig()
      // 响应不是预期的 JSON 结构 => 打到的不是 Astral 后端
      // （HTML 页面 / 别的服务返回了 200 + 非 JSON）
      if (!r?.result || typeof r.result !== 'object') {
        setCap({
          checked: true, supported: false,
          reason: '响应不是预期的 JSON —— 这个地址上跑的不是 Astral 后端'
                + '（当前地址：' + (API_BASE === '/api' ? '同源 /api' : API_BASE) + '）',
        })
        return
      }
      setCap({ checked: true, supported: true, reason: '', current: r.result })
    } catch (e) {
      // 网络层失败 = 后端根本没起
      if (e.kind === 'network') {
        setCap({
          checked: true, supported: false,
          reason: '无法连接后端（' + (API_BASE === '/api' ? '同源 /api' : API_BASE) + '）—— 请确认 uvicorn 已启动',
        })
        return
      }
      const unsupported = e.status === 404 || /未知路径/.test(e.message || '')
      setCap({
        checked: true,
        supported: false,
        reason: unsupported
          ? '当前后端（' + (API_BASE === '/api' ? '同源 /api' : API_BASE) + '）未提供 config 接口 —— 不是 Python 参考实现'
          : (e.message || '探测失败'),
      })
    }
  }, [])

  useEffect(() => { probe() }, [probe])
  return { ...cap, probe }
}
