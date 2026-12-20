// 版本预设。每个版本一张带 logo 的卡片；支持把多组配置排成长队列依次上传。
import React from 'react'
import { Alert, Box, Button, LinearProgress, Stack, Tooltip, Typography } from '@mui/material'
import { NumField, Section } from './components.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { useApp } from './store.jsx'
import { CHART_LEVELS, VERSIONS, chartsForVersion, versionLogo } from './versionCharts.js'
import { apPerfectCount, judgesForDx, starOfDx } from './dxStars.js'
import { ensureNotifyPermission, pushNotify } from './notify.js'
import { aggregateJudges, badgeJudgeErrors, achievementJudgeErrors } from './scoreValidate.js'

const TYPES = [
  { id: 'standard', label: '标准谱' },
  { id: 'dx', label: 'DX 谱' },
]
const COMBOS = ['无', 'FC', 'FC+', 'AP', 'AP+']
const SYNCS = ['单人', 'FS', 'FS+', 'FDX', 'FDX+', 'SYNC']
const STARS = [0, 1, 2, 3, 4, 5]
const QUEUE_KEY = 'stella-version-queue-v1'
const STATUS_LABEL = { pending: '待跑', running: '上传中', done: '已完成', error: '失败' }
const STATUS_COLOR = { pending: 'text.secondary', running: 'primary.main', done: 'success.main', error: 'error.main' }

// 模块级防并发：同一时间只允许一个批量上传流程
let activeRunToken = null
function acquireRun() {
  if (activeRunToken) return null
  activeRunToken = {}
  return activeRunToken
}
function releaseRun(token) {
  if (activeRunToken === token) activeRunToken = null
}

// 达成率 -> 评级编号（协议值，13=SSS+ 为上限）
// ★ 不传的话后端走 config 默认 PLAY_SCORE_RANK=0（D）、PLAY_IS_CLEAR=false，
//   成绩 101% 但评级显示 D —— 2026-10-29 实测踩过
function rankOf(pct) {
  if (pct >= 100.5) return 13
  if (pct >= 100) return 12
  if (pct >= 99.5) return 11
  if (pct >= 99) return 10
  if (pct >= 98) return 9
  if (pct >= 97) return 8
  if (pct >= 94) return 7
  if (pct >= 90) return 6
  if (pct >= 80) return 5
  if (pct >= 75) return 4
  if (pct >= 70) return 3
  if (pct >= 65) return 2
  if (pct >= 60) return 1
  return 0
}

// 归零用：全部判为 Miss，总数守恒（判定和 = 物量），服务端自检才过
function zeroJudges(notes, type) {
  const names = ['tap', 'hold', 'slide', 'touch', 'break']
  return Object.fromEntries(names.map((name) => {
    const n = name === 'touch' && type !== 'dx' ? 0 : Number(notes?.[name]) || 0
    return [name, { CriticalPerfect: 0, Perfect: 0, Great: 0, Good: 0, Miss: n }]
  }))
}

function Choice({ label, selected, onClick, disabled = false }) {
  return (
    <Box
      component="button" type="button" onClick={onClick} disabled={disabled}
      sx={{
        px: 1.5, height: 36, borderRadius: '999px',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.45 : 1,
        border: '1px solid', borderColor: selected ? 'primary.main' : 'outlineVariant',
        bgcolor: selected ? 'primary.main' : 'transparent',
        color: selected ? 'primary.contrastText' : 'text.primary', font: 'inherit',
      }}
    >
      {label}
    </Box>
  )
}

function clampAchievement(v) {
  const n = Number(v)
  if (!Number.isFinite(n)) return 0
  return Math.min(101, Math.max(0, n))
}

function toInt(value, min, max, fallback = 0) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

function randomAchievement(min, max) {
  const a = clampAchievement(min)
  const b = clampAchievement(max)
  const low = Math.round(Math.min(a, b) * 10000)
  const high = Math.round(Math.max(a, b) * 10000)
  return (low + Math.floor(Math.random() * (high - low + 1))) / 10000
}

// ★ 分批：服务端会拒绝「恰好 2 首」的包（实测；ToolsPage 的 per_packet 只允许 1/3/4），
//   而行一局最多 4 首。所以末尾剩 2 首时并进前一包再二等分（4+2 → 3+3）。
function splitBatches(items, size = 4) {
  const n = items.length
  if (!n) return []
  if (n === 1) return [items.slice()]
  if (n === 2) return [[items[0]], [items[1]]]        // 2 首包必被拒 → 拆成 1 + 1
  const out = []
  for (let i = 0; i < n; i += size) out.push(items.slice(i, i + size))
  if (out.length >= 2 && out[out.length - 1].length === 2) {
    // ★ 顺序敏感：先弹尾巴、再弹前一包，合并时前一包在前（写反会把尾巴接前面）
    const tail = out.pop()                            // 最后一包 2 首
    const prev = out.pop()                            // 前一包 4 首
    const merged = prev.concat(tail)                  // 4 + 2 = 6，顺序不变
    const half = Math.ceil(merged.length / 2)         // 3
    out.push(merged.slice(0, half), merged.slice(half))
  }
  return out
}

// 异常成绩判定：达成率和评级/徽章互相矛盾 = 大概率是批量发送时漏传字段造成的
// 典型症状：101% 却是 D 评级（scoreRank=0），或 101% 却没有 AP+
// ★ 只认"高达成率配低评级"的矛盾 —— 低达成率的 D 是正常游玩，不能误伤
// ★ 宴谱（musicId >= 100000）官方就没有评级，scoreRank=0 是正常的，必须排除
function anomalyReason(row) {
  if (!row) return null
  const mid = Number(row.musicId) || 0
  if (mid >= 100000) return null
  const achv = Number(row.achievement) || 0
  const rank = Number(row.scoreRank) || 0
  const combo = Number(row.comboStatus) || 0
  if (achv <= 0) return null
  const pct = achv / 10000
  const expect = rankOf(pct)
  if (pct >= 97 && rank === 0) return `达成率 ${pct.toFixed(4)}% 却是 D 评级`
  if (pct >= 97 && rank !== expect) {
    return `评级不符：达成率 ${pct.toFixed(4)}% 应为 ${expect}，实际 ${rank}`
  }
  if (pct >= 101 && combo !== 4) return `达成率 101% 但徽章不是 AP+`
  if (combo === 4 && pct < 101) return `徽章为 AP+ 但达成率不足 101%`
  if (combo === 3 && pct < 100.5) return `徽章为 AP 但达成率不足 100.5%`
  return null
}

function musicRows(snapshot) {
  const music = snapshot?.userMusicDetailList
  const rows = music?.userMusicList || music || []
  const flat = []
  for (const row of Array.isArray(rows) ? rows : []) {
    if (Array.isArray(row?.userMusicDetailList)) flat.push(...row.userMusicDetailList)
    else if (row && typeof row === 'object') flat.push(row)
  }
  return flat
}

function effectiveComboStatus(target, combo, zero) {
  if (zero) return 0
  if (target >= 101) return 4
  return Math.min(Math.max(0, Math.trunc(Number(combo) || 0)), 3)
}

// 达成率是判定与 DX 的唯一真源（B3）：星级选择不参与推导；
// 给 planRow 的非 AP 分支一个与达成率一致的 DX 上限占位，AP 区间由达成率直接重算。
function dxFromAchievement(total) {
  const n = Number(total) || 0
  return n > 0 ? n * 2 - 1 : 0
}

function planRow(chart, { target, dx, combo, sync, zero }) {
  // 达成率量化到 4 位小数：提交整数 achievement 与 rank/is_clear/徽章派生统一口径，
  // 避免 79.99996 提交 800000 却 is_clear=false 这类量化不一致（6666api DS1214 核对）
  const t = zero ? 0 : Math.round(clampAchievement(target) * 10000) / 10000
  const theory = chart.total * 3
  let d = zero ? 0 : Math.min(theory, Math.max(0, Math.trunc(Number(dx) || 0)))
  if (!zero && t >= 101) d = theory
  if (!zero && t >= 100.5 && t < 101) {
    const perfects = apPerfectCount(chart.total, t) ?? 0
    d = theory - perfects
  } else if (!zero && t < 100.5 && chart.total > 0) {
    d = Math.min(d, Math.max(0, chart.total * 2 - 1))
  }
  const comboStatus = effectiveComboStatus(t, combo, zero)
  const syncStatus = zero ? 0 : Math.min(5, Math.max(0, Math.trunc(Number(sync) || 0)))
  const judges = zero
    ? zeroJudges(chart.notes, chart.type)
    : judgesForDx(chart.notes, d, chart.type, t)
  if (!zero) {
    d = Object.values(judges).reduce((sum, row) => sum
      + row.CriticalPerfect * 3 + row.Perfect * 2 + row.Great, 0)
  }
  const aggJudges = aggregateJudges(judges)
  const errors = [
    ...badgeJudgeErrors(aggJudges, comboStatus),
    ...achievementJudgeErrors(t, aggJudges, chart.total),
  ]
  return { ...chart, target: t, dx: d, comboStatus, syncStatus, judges, errors, zeroOut: !!zero }
}

function buildPlay(row, offset) {
  return {
    music_id: row.musicId,
    music_level: row.level,
    achievement: Math.round(row.target * 10000),
    score_rank: rankOf(row.target),
    is_clear: row.target >= 80,
    combo_status: row.comboStatus,
    sync_status: row.syncStatus,
    deluxscore: row.dx,
    total_combo: row.total,
    max_combo: row.zeroOut ? 0 : row.total,
    max_sync: row.zeroOut ? 0 : row.total,
    total_sync: row.zeroOut ? 0 : row.total,
    track_no: offset + 1,
    judge_counts: row.judges,
  }
}

async function safeBatchProgress(progress) {
  try {
    await api.updateBatchProgress(progress)
  } catch {
    /* 进度上报失败不阻断上传 */
  }
}

function loadQueue() {
  try {
    const saved = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]')
    if (!Array.isArray(saved)) return []
    // 上次中断的"上传中"任务回到待跑 —— 跳过逻辑会自动补传剩余的
    return saved.map((t) => {
      if (!t || typeof t !== 'object' || Array.isArray(t)) return null
      if (!Number.isFinite(t.versionId) || !Number.isFinite(t.level)) return null
      if (t.type !== 'standard' && t.type !== 'dx') return null

      const minAchievement = clampAchievement(t.minAchievement)
      const maxAchievement = clampAchievement(t.maxAchievement)
      const stars = toInt(t.stars, 0, 5, 0)
      const combo = toInt(t.combo, 0, 4, 0)
      const sync = toInt(t.sync, 0, 5, 0)
      const status = t.status === 'running'
        ? 'pending'
        : (['pending', 'done', 'error'].includes(t.status) ? t.status : 'pending')
      const id = typeof t.id === 'string'
        ? t.id
        : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
      const versionTitle = typeof t.versionTitle === 'string' ? t.versionTitle : ''
      const typeLabel = typeof t.typeLabel === 'string' ? t.typeLabel : ''
      const levelLabel = typeof t.levelLabel === 'string' ? t.levelLabel : ''
      const estNum = Number(t.estBatches)
      const estBatches = Number.isFinite(estNum) && estNum > 0 ? estNum : 0
      const onlyAnomaly = Boolean(t.onlyAnomaly)
      const zeroOut = Boolean(t.zeroOut) || onlyAnomaly
      const overwrite = Boolean(t.overwrite)

      let planned = null
      if (Array.isArray(t.planned)) {
        const rows = t.planned.map((r) => {
          if (!r || typeof r !== 'object' || Array.isArray(r)) return null
          if (!Number.isFinite(r.musicId) || !Number.isFinite(r.level)
            || !Number.isFinite(r.target) || !Number.isFinite(r.dx)) return null
          // 恢复的行不可信：重跑 planRow 重算 judges/errors/徽章/dx 钳制，
          // 不直接信任存储的派生字段（6666api DS1214 核对）
          const notes = r.notes
          const total = Number(r.total)
          if (!notes || typeof notes !== 'object' || !Number.isFinite(total) || total <= 0) return null
          const type = r.type === 'dx' ? 'dx' : 'standard'
          const chart = { ...r, notes, total, type }
          return planRow(chart, {
            target: r.target,
            dx: r.dx,
            combo: toInt(r.comboStatus, 0, 4, combo),
            sync: toInt(r.syncStatus, 0, 5, sync),
            zero: Boolean(r.zeroOut) || zeroOut,
          })
        }).filter(Boolean)
        planned = rows.length ? rows : null
      }

      const userId = Number.isFinite(t.userId) ? t.userId : null

      return {
        versionId: t.versionId,
        level: t.level,
        type: t.type,
        minAchievement,
        maxAchievement,
        stars,
        combo,
        sync,
        status,
        id,
        versionTitle,
        typeLabel,
        levelLabel,
        estBatches,
        zeroOut,
        overwrite,
        onlyAnomaly,
        planned,
        userId,
      }
    }).filter(Boolean)
  } catch {
    return []
  }
}

export default function VersionPresetPage() {
  const { session, refreshStatus, notify, setPage } = useApp()
  const [versionId, setVersionId] = React.useState(VERSIONS.at(-1)?.id || 0)
  const [level, setLevel] = React.useState(3)
  const [type, setType] = React.useState('dx')
  const [minAchievement, setMinAchievement] = React.useState(100.5)
  const [maxAchievement, setMaxAchievement] = React.useState(100.9999)
  const [combo, setCombo] = React.useState(0)
  const [sync, setSync] = React.useState(0)
  const [stars, setStars] = React.useState(5)
  const [snapshot, setSnapshot] = React.useState(null)
  const [previewError, setPreviewError] = React.useState('')
  const [running, setRunning] = React.useState(false)
  const [progress, setProgress] = React.useState('')
  const [doneCount, setDoneCount] = React.useState(0)
  const [runTotal, setRunTotal] = React.useState(0)
  const [queue, setQueue] = React.useState(loadQueue)
  const [queueRunning, setQueueRunning] = React.useState(false)
  // 覆盖模式：忽略"已有成绩更好"的跳过判断，全部重传（修复评级/徽章这类元数据）
  const [overwrite, setOverwrite] = React.useState(false)
  // 归零模式（伪清除）：全部发 0 分 —— 记录仍在、数值清零，游戏里显示 0.0000% D
  const [zeroOut, setZeroOut] = React.useState(false)
  // 只处理异常成绩：仅对"评级与达成率矛盾"的谱面归零，正常成绩不动
  const [onlyAnomaly, setOnlyAnomaly] = React.useState(false)
  // 任务完成系统推送（浏览器通知，切后台才弹）
  const [pushOn, setPushOn] = React.useState(() => {
    try {
      return localStorage.getItem('stella-notify') === '1'
    } catch {
      return false
    }
  })
  const setPush = async (on) => {
    if (on && !(await ensureNotifyPermission())) {
      notify('error', '浏览器拒绝了通知权限，请在地址栏权限设置里允许')
      return
    }
    try {
      localStorage.setItem('stella-notify', on ? '1' : '0')
    } catch {
      // 忽略存储失败
    }
    setPushOn(on)
  }

  // 快照状态机
  const [snapshotStatus, setSnapshotStatus] = React.useState('idle')
  const [snapshotError, setSnapshotError] = React.useState('')
  const [snapshotUserId, setSnapshotUserId] = React.useState(null)
  const snapshotReqRef = React.useRef(0)
  const snapshotUserIdRef = React.useRef(null)
  const cancelledRef = React.useRef(false)

  React.useEffect(() => {
    cancelledRef.current = false
    return () => { cancelledRef.current = true }
  }, [])

  const selected = VERSIONS.find((v) => v.id === versionId) || VERSIONS[0]
  const charts = chartsForVersion(versionId, { type, levels: [level] })
  const levelLabel = CHART_LEVELS.find((item) => item.id === level)?.label || ''

  // 钳制派生
  const clampedMin = clampAchievement(minAchievement)
  const clampedMax = clampAchievement(maxAchievement)
  const effectiveHigh = Math.max(clampedMin, clampedMax)
  const maxAllowsApp = effectiveHigh >= 101
  const rangeAdjusted = Number(minAchievement) !== clampedMin || Number(maxAchievement) !== clampedMax || clampedMin > clampedMax

  React.useEffect(() => {
    if (combo === 4 && !maxAllowsApp) setCombo(3)
  }, [combo, maxAllowsApp])

  React.useEffect(() => {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(queue))
    } catch {
      // 忽略存储失败
    }
  }, [queue])

  const loadSnapshot = React.useCallback(async (userId) => {
    if (!userId) {
      // 作废在途请求：登出后旧账号快照晚到不得复活（6666api DS1214 核对）
      snapshotReqRef.current += 1
      setSnapshot(null)
      setSnapshotStatus('idle')
      setSnapshotUserId(null)
      setSnapshotError('')
      return
    }
    const req = ++snapshotReqRef.current
    // 换账号时先清旧账号快照，避免旧成绩残留参与预览
    if (snapshotUserIdRef.current !== userId) setSnapshot(null)
    snapshotUserIdRef.current = userId
    setSnapshotStatus('loading')
    setSnapshotError('')
    setSnapshotUserId(userId)
    try {
      const out = await api.snapshot()
      if (cancelledRef.current || snapshotReqRef.current !== req) return
      setSnapshot(out.result?.nodes || null)
      setSnapshotStatus('ready')
      setSnapshotError('')
    } catch (err) {
      if (cancelledRef.current || snapshotReqRef.current !== req) return
      setSnapshotStatus('error')
      setSnapshotError(err.message || '没有读到账号快照')
    }
  }, [])

  React.useEffect(() => {
    if (!session?.user_id) {
      // 登出清快照，并作废在途请求防旧账号快照晚到复活
      snapshotReqRef.current += 1
      snapshotUserIdRef.current = null
      setSnapshot(null)
      setSnapshotStatus('idle')
      setSnapshotUserId(null)
      setSnapshotError('')
      return
    }
    loadSnapshot(session.user_id)
  }, [session?.user_id, loadSnapshot])

  const snapshotReady = snapshotStatus === 'ready' && snapshotUserId === session?.user_id && !!session?.user_id

  // 存整条记录（达成率 + scoreRank 等），异常检查要用
  const existingRows = React.useMemo(() => {
    const map = new Map()
    for (const row of musicRows(snapshot)) map.set(`${row.musicId}:${row.level}`, row)
    return map
  }, [snapshot])
  const existing = React.useMemo(() => {
    const map = new Map()
    for (const [key, row] of existingRows) map.set(key, Number(row.achievement) || 0)
    return map
  }, [existingRows])

  // 模式切换
  const toggleZeroOut = () => {
    const next = !zeroOut
    setZeroOut(next)
    if (!next) setOnlyAnomaly(false)
  }
  const toggleOnlyAnomaly = () => {
    const next = !onlyAnomaly
    setOnlyAnomaly(next)
    if (next) setZeroOut(true)
  }

  // 两段式预览：先算随机目标与动作，再套 combo/sync 生成 planRow
  const baseRows = React.useMemo(() => charts.map((chart) => {
    const key = `${chart.musicId}:${chart.level}`
    const row = existingRows.get(key)
    const anomaly = anomalyReason(row)
    const zero = zeroOut || onlyAnomaly
    const target = zero ? 0 : randomAchievement(clampedMin, clampedMax)
    const dx = zero ? 0 : dxFromAchievement(chart.total)
    const stored = existing.get(key)
    let action = zero || overwrite || stored == null || stored < Math.round(target * 10000) ? '上传' : '跳过'
    if (onlyAnomaly) action = anomaly ? '上传' : '跳过'
    return { ...chart, target, dx, action, stored, anomaly }
    // 随机值只在筛选或分数范围变化时重新生成，普通重绘不能改变它。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [versionId, type, level, clampedMin, clampedMax, existing, existingRows, overwrite, zeroOut, onlyAnomaly])

  const preview = React.useMemo(() => baseRows.map((row) => ({
    ...planRow(row, { target: row.target, dx: row.dx, combo, sync, zero: zeroOut || onlyAnomaly }),
    action: row.action,
    stored: row.stored,
    anomaly: row.anomaly,
  })), [baseRows, combo, sync, zeroOut, onlyAnomaly])

  const anomalyCount = preview.filter((row) => row.anomaly).length
  const uploads = snapshotReady ? preview.filter((row) => row.action === '上传') : []
  const uploadCount = uploads.length
  const invalidUploads = uploads.filter((row) => row.errors.length > 0)
  const canSubmit = snapshotReady && uploadCount > 0 && invalidUploads.length === 0
  // B3：达成率决定判定与 DX 星级。由实际生成的 DX 反推星级，
  // 与达成率结果冲突的星级选项禁用并给出提示，不再保留“选 5★ 实际 0★”的假控件。
  const derivedStarRows = uploads.length ? uploads : preview
  const derivedStars = Array.from(new Set(derivedStarRows.map((row) => starOfDx(row.dx, row.total))))
    .sort((a, b) => a - b)
  const starConflictFor = (star) => derivedStarRows.some((row) => starOfDx(row.dx, row.total) !== star)
  const selectedStarConflict = starConflictFor(stars)
  const derivedStarText = derivedStars.length === 0
    ? '—'
    : derivedStars.length === 1
      ? `${derivedStars[0]}★`
      : `${derivedStars[0]}★–${derivedStars[derivedStars.length - 1]}★`
  const pendingCount = queue.filter((task) => task.status === 'pending').length
  // 单曲/单版本立即上传（不走队列）
  async function startUpload() {
    if (!session?.logged_in || !canSubmit || running || queueRunning) return
    // ?api= 指向第三方主机时，写操作前二次确认目标（MF-01）
    if (API_QUERY_FOREIGN && !(await confirmForeignApi('批量上传成绩'))) return
    // 确认框期间状态可能变化（登出/快照失效/卸载），重新校验（6666api DS1214 核对）
    if (!session?.logged_in || !canSubmit || running || queueRunning || cancelledRef.current) return
    const token = acquireRun()
    if (!token) {
      setPreviewError('上一轮上传尚未结束，请稍候再试')
      return
    }
    let continued = false
    let logoutAttempted = false
    let uploadedAny = false
    let previous = []
    setRunning(true)
    setDoneCount(0)
    setRunTotal(uploads.length)
    try {
      // ★ 用 splitBatches 重排，保证每一包都是 1/3/4 首（不会出现被拒的 2 首包）
      let doneOffset = 0
      for (const batch of splitBatches(uploads)) {
        if (cancelledRef.current) return
        const message = `正在上传 ${doneOffset + 1}–${doneOffset + batch.length} / ${uploads.length}`
        setProgress(message)
        await safeBatchProgress({ running: true, done: doneOffset, total: uploads.length, message })
        if (cancelledRef.current) return
        await api.upsert({
          plays: batch.map((row, offset) => buildPlay(row, offset)),
          confirm: true,
          verify_landing: false,
          overwrite_scores: overwrite || zeroOut || onlyAnomaly,
        })
        uploadedAny = true
        if (cancelledRef.current) return
        if (previous.length) {
          // 回查是尽力而为：失败（如已登出）不阻断收尾上报
          try { await api.verifyPlays(previous, session?.user_id) } catch { /* 忽略 */ }
        }
        previous = batch.map((row) => ({
          music_id: row.musicId,
          music_level: row.level,
          achievement: Math.round(row.target * 10000),
        }))
        if (cancelledRef.current) return
        // 每批结束都 type1 登出 + 续关（回查需要活动会话）；运行结束后统一 type4 释放
        logoutAttempted = true
        await api.logout(true)
        continued = true
        await new Promise((resolve) => setTimeout(resolve, 3000))
        if (cancelledRef.current) return
        await api.continueLogin()
        if (cancelledRef.current) return
        await refreshStatus().catch(() => {})
        if (cancelledRef.current) return
        doneOffset += batch.length
        setDoneCount(doneOffset)
      }
      if (cancelledRef.current) return
      // 最后一局的延迟回查：在续关后的新会话里查（Get 需要活动会话）
      if (previous.length) {
        try { await api.verifyPlays(previous, session?.user_id) } catch { /* 忽略 */ }
      }
      setDoneCount(uploads.length)
      setProgress(`完成 ${uploads.length} 首`)
      pushNotify('Stella 上传完成', `${selected?.title || ''} ${uploads.length} 首`)
      await safeBatchProgress({ running: false, done: uploads.length, total: uploads.length, message: `完成 ${uploads.length} 首` })
    } catch (err) {
      if (!cancelledRef.current) {
        setPreviewError(err.message || '批量上传失败')
        await safeBatchProgress({ running: false, done: 0, total: 0, message: `上传失败：${err.message || '未知错误'}` })
      }
    } finally {
      if (!cancelledRef.current && uploadedAny) {
        // 先在会话仍活动时重拉快照（释放后会话已结束，再拉只会误报失败）；释放后登出 effect 会清快照
        await loadSnapshot(session?.user_id).catch(() => {})
      }
      // 会话释放不受卸载取消影响：logout(true) 已尝试但未完成续关时也要尽力释放，避免会话悬在续关态
      if (continued || logoutAttempted) {
        try { await api.logout(false) } catch { /* 已释放或失败则忽略 */ }
      }
      if (!cancelledRef.current) {
        await refreshStatus().catch(() => {})
        setRunning(false)
      }
      releaseRun(token)
    }
  }

  // 队列：跑一个任务（分批循环，末尾不会出现 2 首包），返回供下一任务回查的 previous
  async function runTask(task, qi, previous, uploadedKeys, roundState) {
    const zero = !!(task.zeroOut || task.onlyAnomaly)
    const overwriteTask = !!(task.overwrite || zero)
    const rows = []
    if (Array.isArray(task.planned) && task.planned.length) {
      const chartMap = new Map(
        chartsForVersion(task.versionId, { type: task.type, levels: [task.level] })
          .map((c) => [`${c.musicId}:${c.level}`, c])
      )
      for (const p of task.planned) {
        const chart = chartMap.get(`${p.musicId}:${p.level}`)
        if (!chart) continue
        const key = `${p.musicId}:${p.level}`
        if (uploadedKeys.has(key)) continue
        if (task.onlyAnomaly && !anomalyReason(existingRows.get(key))) continue
        // 与 else 分支同口径：非覆盖任务不拿入队时的旧计划覆盖运行期间的新成绩
        if (!task.onlyAnomaly && !zero && !overwriteTask) {
          const stored = existing.get(key)
          if (stored != null && stored >= Math.round(clampAchievement(p.target) * 10000)) continue
        }
        rows.push(planRow(chart, {
          target: p.target,
          dx: p.dx,
          combo: p.comboStatus ?? task.combo,
          sync: p.syncStatus ?? task.sync,
          zero,
        }))
      }
    } else {
      const charts = chartsForVersion(task.versionId, { type: task.type, levels: [task.level] })
      for (const chart of charts) {
        const target = zero
          ? 0
          : randomAchievement(clampAchievement(task.minAchievement), clampAchievement(task.maxAchievement))
        const key = `${chart.musicId}:${chart.level}`
        const stored = uploadedKeys.has(key) ? Infinity : existing.get(key)
        if (task.onlyAnomaly) {
          if (!anomalyReason(existingRows.get(key))) continue
        } else if (!(zero || overwriteTask || stored == null || stored < Math.round(target * 10000))) {
          continue
        }
        rows.push(planRow(chart, {
          target,
          dx: zero ? 0 : dxFromAchievement(chart.total),
          combo: task.combo,
          sync: task.sync,
          zero,
        }))
      }
    }
    const invalid = rows.filter((r) => r.errors.length)
    if (invalid.length) {
      throw new Error(`任务含 ${invalid.length} 首判定/徽章不一致，已阻断：${invalid[0].errors.join('；')}`)
    }
    setDoneCount(0)
    setRunTotal(rows.length)
    if (!rows.length) {
      setProgress(`队列 ${qi + 1} · ${task.versionTitle}：全部跳过，无需上传`)
      return previous
    }
    // ★ 用 splitBatches 重排，保证每一包都是 1/3/4 首（不会出现被拒的 2 首包）
    let doneOffset = 0
    for (const batch of splitBatches(rows)) {
      if (cancelledRef.current) return previous
      const message = `队列 ${qi + 1} · ${task.versionTitle} · 上传 ${doneOffset + 1}–${doneOffset + batch.length} / ${rows.length}`
      setProgress(message)
      await safeBatchProgress({ running: true, done: doneOffset, total: rows.length, message })
      if (cancelledRef.current) return previous
      await api.upsert({
        plays: batch.map((row, offset) => buildPlay(row, offset)),
        confirm: true,
        verify_landing: false,
        overwrite_scores: overwriteTask,
      })
      roundState.uploadedAny = true
      if (cancelledRef.current) return previous
      if (previous.length) {
        try { await api.verifyPlays(previous, session?.user_id) } catch { /* 忽略 */ }
      }
      previous = batch.map((row) => ({
        music_id: row.musicId,
        music_level: row.level,
        achievement: Math.round(row.target * 10000),
      }))
      for (const row of batch) uploadedKeys.add(`${row.musicId}:${row.level}`)
      if (cancelledRef.current) return previous
      // 每批都 type1 登出 + 续关；释放由队列收尾统一 type4
      roundState.logoutAttempted = true
      await api.logout(true)
      roundState.continued = true
      await new Promise((resolve) => setTimeout(resolve, 3000))
      if (cancelledRef.current) return previous
      await api.continueLogin()
      if (cancelledRef.current) return previous
      await refreshStatus().catch(() => {})
      if (cancelledRef.current) return previous
      doneOffset += batch.length
      setDoneCount(doneOffset)
    }
    if (cancelledRef.current) return previous
    // 最后一批的延迟回查在续关后的新会话里进行（Get 需要活动会话）
    if (previous.length) {
      try { await api.verifyPlays(previous, session?.user_id) } catch { /* 忽略 */ }
    }
    return previous
  }

  function addToQueue() {
    if (running || queueRunning || !canSubmit) return
    setQueue((q) => [...q, {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      versionId,
      versionTitle: selected?.title || '',
      type,
      typeLabel: TYPES.find((item) => item.id === type)?.label || '',
      level,
      levelLabel,
      minAchievement: clampedMin,
      maxAchievement: clampedMax,
      stars,
      combo,
      sync,
      // ★ 危险模式随任务落盘：运行时不再读当前 UI 开关
      zeroOut,
      overwrite,
      onlyAnomaly,
      userId: session?.user_id ?? null,
      planned: uploads.map((r) => ({
        musicId: r.musicId,
        level: r.level,
        target: r.target,
        dx: r.dx,
        comboStatus: r.comboStatus,
        syncStatus: r.syncStatus,
      })),
      estBatches: splitBatches(uploads).length,
      status: 'pending',
    }])
  }

  async function startQueue() {
    if (!session?.logged_in || queueRunning || running || !snapshotReady) return
    const tasks = queue.filter((task) => task.status === 'pending')
    if (!tasks.length) return
    // 入队时绑定的账号与当前登录账号不一致时阻断，避免把 A 账号的计划发到 B 账号；
    // 无账号绑定的旧任务同样阻断（无法确认归属），删除后重新入队即可
    if (tasks.some((task) => task.userId !== session?.user_id)) {
      setPreviewError('队列中有其他账号（或未绑定账号）的任务，已阻断执行；请删除该任务或切回原账号')
      return
    }
    // ?api= 指向第三方主机时，写操作前二次确认目标（MF-01）
    if (API_QUERY_FOREIGN && !(await confirmForeignApi('队列批量上传成绩'))) return
    if (!session?.logged_in || queueRunning || running || !snapshotReady || cancelledRef.current) return
    const token = acquireRun()
    if (!token) {
      setPreviewError('上一轮上传尚未结束，请稍候再试')
      return
    }
    let currentTaskId = null
    let previous = []
    const roundState = { continued: false, logoutAttempted: false, uploadedAny: false }
    const uploadedKeys = new Set()
    setQueueRunning(true)
    setDoneCount(0)
    setPreviewError('')
    try {
      for (let qi = 0; qi < tasks.length; qi++) {
        if (cancelledRef.current) return
        const task = tasks[qi]
        currentTaskId = task.id
        setQueue((q) => q.map((t) => (t.id === task.id ? { ...t, status: 'running' } : t)))
        previous = await runTask(task, qi, previous, uploadedKeys, roundState)
        if (cancelledRef.current) return
        setQueue((q) => q.map((t) => (t.id === task.id ? { ...t, status: 'done' } : t)))
        if (tasks.length > 1) {
          pushNotify(`Stella 任务 ${qi + 1}/${tasks.length} 完成`, `${task.versionTitle} · ${task.typeLabel} · ${task.levelLabel}`)
        }
      }
      setProgress(`队列完成：${tasks.length} 个任务`)
      pushNotify('Stella 队列完成', `${tasks.length} 个任务全部上传完毕`)
      await safeBatchProgress({ running: false, done: 1, total: 1, message: `队列完成（${tasks.length} 个任务）` })
    } catch (err) {
      if (!cancelledRef.current) {
        if (currentTaskId) {
          setQueue((q) => q.map((t) => (t.id === currentTaskId ? { ...t, status: 'error' } : t)))
        }
        setPreviewError(err.message || '队列任务失败，已停止后续任务')
        pushNotify('Stella 队列中断', err.message || '未知错误')
        await safeBatchProgress({ running: false, done: 0, total: 0, message: `队列中断：${err.message || '未知错误'}` })
      }
    } finally {
      if (!cancelledRef.current && roundState.uploadedAny) {
        // 先在会话仍活动时重拉快照，再按续关标志决定是否释放
        await loadSnapshot(session?.user_id).catch(() => {})
      }
      // 会话释放不受卸载取消影响，避免切页后服务端会话悬在续关态
      if (roundState.continued || roundState.logoutAttempted) {
        try { await api.logout(false) } catch { /* 忽略 */ }
      }
      if (!cancelledRef.current) {
        await refreshStatus().catch(() => {})
        setQueueRunning(false)
      }
      releaseRun(token)
    }
  }
  return (
    <Stack spacing={2}>
      {!session?.logged_in && (
        <Alert
          severity="info"
          action={(
            <Button color="inherit" size="small" variant="outlined" onClick={() => setPage('login')}>
              去登录
            </Button>
          )}
        >
          <Typography variant="body2" sx={{ fontWeight: 600 }}>
            未登录 —— 以下为版本预设的只读预览，登录后才能执行操作
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5, lineHeight: 1.7, maxWidth: 620 }}>
            按版本、谱面类型和难度整批上传（或归零）。未登录也能配置和预览；登录后才会对照账号已有成绩、自动跳过已更好的谱面。
          </Typography>
        </Alert>
      )}
      <Section
        title="版本预设"
        subtitle="配置一组后加入队列，可排队多个版本依次上传。曲目已经固定在前端里。"
      >
        <Stack spacing={1.5}>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {TYPES.map((item) => (
              <Choice key={item.id} label={item.label} selected={type === item.id} onClick={() => setType(item.id)} />
            ))}
          </Stack>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {CHART_LEVELS.map((item) => (
              <Choice key={item.id} label={item.label} selected={level === item.id} onClick={() => setLevel(item.id)} />
            ))}
          </Stack>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
            <NumField label="最低达成率" value={minAchievement} onChange={setMinAchievement} sx={{ maxWidth: 180 }} />
            <NumField label="最高达成率" value={maxAchievement} onChange={setMaxAchievement} sx={{ maxWidth: 180 }} />
          </Stack>
          {rangeAdjusted && (
            <Alert severity="warning" sx={{ py: 0.5 }}>
              <Typography sx={{ fontSize: 13 }}>
                {`达成率范围已按 0–101% 钳制${clampedMin > clampedMax ? '（最低/最高已自动交换）' : ''}，实际使用 ${Math.min(clampedMin, clampedMax)}–${Math.max(clampedMin, clampedMax)}%`}
              </Typography>
            </Alert>
          )}
          {snapshotStatus === 'loading' && (
            <Alert severity="info">正在读取账号快照，读取完成前不能上传/入队…</Alert>
          )}
          {snapshotStatus === 'error' && (
            <Alert severity="error">
              <Stack direction="row" spacing={1} alignItems="center" useFlexGap flexWrap="wrap">
                <Typography sx={{ fontSize: 13 }}>
                  {`账号快照读取失败：${snapshotError}。已阻断上传/入队，避免按空快照全量重传。`}
                </Typography>
                <Button size="small" onClick={() => loadSnapshot(session?.user_id)}>重试读取快照</Button>
              </Stack>
            </Alert>
          )}
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {COMBOS.map((label, index) => (
              <Choice key={label} label={label} selected={combo === index} onClick={() => setCombo(index === 4 && !maxAllowsApp ? combo : index)} />
            ))}
          </Stack>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {SYNCS.map((label, index) => (
              <Choice key={label} label={label} selected={sync === index} onClick={() => setSync(index)} />
            ))}
          </Stack>
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
            {STARS.map((star) => {
              const conflict = starConflictFor(star)
              return (
                <Choice
                  key={star}
                  label={`${star} 星`}
                  selected={stars === star}
                  disabled={conflict}
                  onClick={() => { if (!conflict) setStars(star) }}
                />
              )
            })}
          </Stack>
          {selectedStarConflict ? (
            <Alert severity="warning" sx={{ py: 0.5 }}>
              <Typography sx={{ fontSize: 13 }}>
                {`达成率决定判定与 DX 星级：当前达成率算出的实际星级为 ${derivedStarText}，与所选 ${stars}★ 冲突 —— 已禁用冲突的星级选择。`}
              </Typography>
            </Alert>
          ) : derivedStars.length > 0 && (
            <Typography sx={{ fontSize: 13, color: 'text.secondary' }}>
              {`达成率决定判定与 DX 星级：当前实际为 ${derivedStarText}（与所选一致）。`}
            </Typography>
          )}
          {/* ★ 说明进 tooltip：胶囊 + 状态色已表达开关本身，静态解释不再占一行 */}
          <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
            <Tooltip title="忽略已有成绩全部重传 —— 修复评级/徽章等元数据时用">
              <Choice label="覆盖模式" selected={overwrite} onClick={() => setOverwrite(!overwrite)} />
            </Tooltip>
            <Tooltip title="整难度以 0 分覆盖：记录仍在、游戏里显示 0.0000% D，不可撤销">
              <Choice label="归零（伪清除）" selected={zeroOut} onClick={toggleZeroOut} />
            </Tooltip>
            {zeroOut && (
              <Typography sx={{ fontSize: 13, color: 'error.main' }}>
                {onlyAnomaly
                  ? '「只清异常」已开启：仅归零异常成绩，不动正常成绩'
                  : '⚠️ 不可撤销：全部谱面将以 0 分覆盖（游戏里显示 0.0000% D）'}
              </Typography>
            )}
            <Tooltip title="只归零「评级与达成率矛盾」的谱面，自己打过的正常成绩不动">
              <Choice
                label={`只清异常成绩${anomalyCount ? `（${anomalyCount}）` : ''}`}
                selected={onlyAnomaly}
                onClick={toggleOnlyAnomaly}
              />
            </Tooltip>
            {(onlyAnomaly || anomalyCount > 0) && (
              <Typography sx={{ fontSize: 13, color: anomalyCount ? 'warning.main' : 'text.secondary' }}>
                {anomalyCount > 0
                  ? `检测到 ${anomalyCount} 首异常：只归零这些，你自己打过的正常成绩不动`
                  : (session?.logged_in
                    ? (snapshotReady
                      ? '本难度没有检测到异常成绩'
                      : snapshotStatus === 'error'
                        ? '快照读取失败，无法扫描异常（见上方提示）'
                        : '快照未就绪，异常扫描待快照')
                    : '登录后扫描本难度的异常成绩')}
              </Typography>
            )}
            <Tooltip title="任务完成/中断时弹系统通知（切到别的窗口才弹）">
              <Choice label="完成系统推送" selected={pushOn} onClick={() => setPush(!pushOn)} />
            </Tooltip>
          </Stack>
          {anomalyCount > 0 && (
            <Alert severity="warning" sx={{ py: 0.5 }}>
              <Typography sx={{ fontSize: 13 }}>
                {preview.filter((r) => r.anomaly).slice(0, 5).map((r) => (
                  <span key={`${r.musicId}:${r.level}`}>
                    {`#${r.musicId} ${r.title}：${r.anomaly} `}
                  </span>
                ))}
                {anomalyCount > 5 && `…另有 ${anomalyCount - 5} 首`}
              </Typography>
            </Alert>
          )}
          {invalidUploads.length > 0 && (
            <Alert severity="error">
              <Typography sx={{ fontSize: 13 }}>
                {`有 ${invalidUploads.length} 首判定/徽章/达成率不一致，已阻断提交：`}
                {invalidUploads.slice(0, 3).map((r, idx) => (
                  <span key={`${r.musicId}:${r.level ?? idx}`}>
                    {`#${r.musicId} ${r.title}：${r.errors.join('；')}`}
                    {idx < Math.min(invalidUploads.length, 3) - 1 ? '　' : ''}
                  </span>
                ))}
              </Typography>
            </Alert>
          )}
          <Typography sx={{ fontSize: 14, color: 'text.secondary' }}>
            {snapshotReady
              ? `${selected?.title || ''} · ${TYPES.find((item) => item.id === type)?.label} · ${levelLabel} · 将上传 ${uploadCount} 张 · 跳过 ${preview.length - uploadCount} 张 · 分 ${splitBatches(uploads).length} 局`
              : `${selected?.title || ''} · ${TYPES.find((item) => item.id === type)?.label} · ${levelLabel} · 快照未就绪，暂不能判断跳过/上传`}
          </Typography>
          <Stack direction="row" spacing={1.5} useFlexGap flexWrap="wrap">
            <Button variant="contained" disabled={!session?.logged_in || !uploadCount || running || queueRunning || !snapshotReady || invalidUploads.length > 0} onClick={startUpload}>
              {running ? '上传中…' : `立即上传 ${uploadCount} 首`}
            </Button>
            <Button variant="outlined" disabled={running || queueRunning || !uploadCount || !snapshotReady || invalidUploads.length > 0} onClick={addToQueue}>
              加入队列
            </Button>
          </Stack>
          {(running || queueRunning || doneCount > 0) && (
            <Box>
              <LinearProgress variant="determinate" value={runTotal ? doneCount / runTotal * 100 : 0} sx={{ height: 8, borderRadius: 999 }} />
              <Typography sx={{ mt: 0.75, fontSize: 13, color: 'text.secondary' }}>
                {`${doneCount} / ${runTotal} 首`}
              </Typography>
            </Box>
          )}
          {progress && <Alert severity="info">{progress}</Alert>}
          {!session?.user_id && <Alert severity="info">登录后才能对照账号已有成绩。当前只显示待选谱面。</Alert>}
          {previewError && <Alert severity="warning">{previewError}</Alert>}
        </Stack>
      </Section>

      {queue.length > 0 && (
        <Section
          title="上传队列"
          subtitle={`${pendingCount} 个待跑 · 共 ${queue.length} 个任务 · 按顺序执行，同一登录会话内自动续关`}
        >
          <Stack spacing={1}>
            {queue.map((task, index) => (
              <Stack key={task.id} direction="row" spacing={1.5} alignItems="center"
                sx={{ p: 1, borderRadius: '12px', border: '1px solid', borderColor: 'outlineVariant' }}>
                <Box component="img" src={versionLogo(task.versionId)} alt="" sx={{ height: 30, maxWidth: 56, objectFit: 'contain' }} />
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontSize: 14, fontWeight: 600, noWrap: true }}>
                    {`${index + 1}. ${task.versionTitle} · ${task.typeLabel} · ${task.levelLabel} · 星级随达成率`}
                  </Typography>
                  <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                    {`${task.minAchievement}–${task.maxAchievement}% · 约 ${task.estBatches} 局 · ${task.onlyAnomaly ? '只清异常' : task.zeroOut ? '归零' : task.overwrite ? '覆盖' : '普通'} · ${COMBOS[task.combo] ?? ''}/${SYNCS[task.sync] ?? ''}`}
                  </Typography>
                </Box>
                <Typography sx={{ fontSize: 13, color: STATUS_COLOR[task.status] || 'text.secondary', whiteSpace: 'nowrap' }}>
                  {STATUS_LABEL[task.status] || task.status}
                </Typography>
                {task.status === 'error' && (
                  <Button size="small" disabled={queueRunning || running}
                    onClick={() => { setQueue((q) => q.map((t) => (t.id === task.id ? { ...t, status: 'pending' } : t))); setPreviewError('') }}>
                    重试
                  </Button>
                )}
                <Button size="small" color="error" disabled={queueRunning || running}
                  onClick={() => setQueue((q) => q.filter((t) => t.id !== task.id))}>
                  删除
                </Button>
              </Stack>
            ))}
            <Stack direction="row" spacing={1.5} alignItems="center">
              <Button variant="contained" disabled={!session?.logged_in || queueRunning || running || pendingCount === 0 || !snapshotReady} onClick={startQueue}>
                {queueRunning ? '队列上传中…' : `开始上传队列（${pendingCount} 个任务）`}
              </Button>
              <Button disabled={queueRunning || running} onClick={() => setQueue([])}>
                清空
              </Button>
            </Stack>
          </Stack>
        </Section>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 1.5 }}>
        {VERSIONS.map((version) => {
          const active = version.id === versionId
          const count = chartsForVersion(version.id, { type, levels: [level] }).length
          return (
            <Box
              key={version.id} component="button" type="button" onClick={() => setVersionId(version.id)}
              sx={{
                p: 1.5, textAlign: 'left', cursor: 'pointer', font: 'inherit',
                borderRadius: '12px', border: '1px solid',
                borderColor: active ? 'primary.main' : 'outlineVariant',
                bgcolor: active ? 'action.selected' : 'background.paper', color: 'text.primary',
              }}
            >
              <Box sx={{ height: 78, display: 'grid', placeItems: 'center', mb: 1 }}>
                <Box component="img" src={versionLogo(version.id)} alt="" sx={{ maxWidth: '100%', maxHeight: 72, objectFit: 'contain' }} />
              </Box>
              <Typography sx={{ fontSize: 15, fontWeight: 650 }}>{version.title}</Typography>
              <Typography sx={{ mt: 0.25, fontSize: 12, color: 'text.secondary' }}>{`${count} 张${levelLabel}`}</Typography>
            </Box>
          )
        })}
      </Box>
    </Stack>
  )
}
