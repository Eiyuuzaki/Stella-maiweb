// 上传成绩页 —— 对应 upsert.py 的全部 PLAY_* 配置。
// 所有字段都有 Astral 源码依据（Tooltip 里写明出处），缺省走 config.PLAY_*。
import React from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip,
  Divider, Grid, MenuItem, Paper, Stack, TextField, Tooltip, Typography,
} from '@mui/material'
import CloudUploadIcon from '@mui/icons-material/CloudUpload'
import QrCodeIcon from '@mui/icons-material/QrCode'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import AutoModeIcon from '@mui/icons-material/AutoMode'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import { useApp } from './store.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { apJudgeMatrix, dxForStar } from './dxStars.js'
import { aggregateJudges, badgeJudgeErrors, achievementJudgeErrors } from './scoreValidate.js'
import {
  Section, JsonBox, NumField, TextField2, Toggle, DangerConfirm, StatusChip,
} from './components.jsx'
// ---- 人类可读的枚举（把"填数字"变成"选名字"）----
const LEVELS = [
  { v: 0, name: 'Basic' },
  { v: 1, name: 'Advanced' },
  { v: 2, name: 'Expert' },
  { v: 3, name: 'Master' },
  { v: 4, name: 'Re:Master' },
]
const SCORE_RANKS = [
  { v: 0, name: 'D' },
  { v: 1, name: 'C' }, { v: 2, name: 'B' }, { v: 3, name: 'BB' },
  { v: 4, name: 'BBB' }, { v: 5, name: 'A' }, { v: 6, name: 'AA' },
  { v: 7, name: 'AAA' }, { v: 8, name: 'S' }, { v: 9, name: 'S+' },
  { v: 10, name: 'SS' }, { v: 11, name: 'SS+' },
  { v: 12, name: 'SSS' }, { v: 13, name: 'SSS+' },
]

// ---- 徽章枚举（★ 用户实测校准 2026-10-26，最终版）----
// comboStatus：准确度徽章
//   0=无 · 1=FC · 2=FC+（FC 且无 Good）· 3=AP（无 Great 以下）· 4=AP+（绝赞全 CP）
const COMBO_BADGES = [
  { v: 0, name: '无' },
  { v: 1, name: 'FC' },
  { v: 2, name: 'FC+' },
  { v: 3, name: 'AP' },
  { v: 4, name: 'AP+' },
]
// syncStatus：双人同步徽章（★ 用户实测校准的最终映射）：
//   0=单人（默认）· 1=FS · 2=FS+ · 3=FDX · 4=FDX+ · 5=SYNC（双人同步游玩最低档）
const SYNC_BADGES = [
  { v: 0, name: '单人（默认）' },
  { v: 5, name: 'SYNC' },
  { v: 1, name: 'FS' },
  { v: 2, name: 'FS+' },
  { v: 3, name: 'FDX' },
  { v: 4, name: 'FDX+' },
]
// 达成率 -> 评级（官方分界，来自查分器 RateType + 玩家共识）
// S 起点 97%（用户口述与查分器一致）
function rankFromAchievement(pct) {
  // ★ 协议编号到 13 为止。账号快照里 100.1743% 记的是 12（SSS），
  //   之前把 SSS+ 写成 14，整张表都高了一档，101% 会发出非法评级。
  if (pct >= 100.5) return 13   // SSS+
  if (pct >= 100) return 12     // SSS
  if (pct >= 99.5) return 11    // SS+
  if (pct >= 99) return 10      // SS
  if (pct >= 98) return 9       // S+
  if (pct >= 97) return 8       // S
  if (pct >= 94) return 7       // AAA
  if (pct >= 90) return 6       // AA
  if (pct >= 80) return 5       // A
  if (pct >= 75) return 4       // BBB
  if (pct >= 70) return 3       // BB
  if (pct >= 65) return 2       // B
  if (pct >= 60) return 1       // C
  return 0                      // D
}

// 表单初值 = Astral config.py.example 的默认值（真机 2026-10-05 样本）
const EMPTY = {
  music_id: 143,
  music_level: 4,
  track_no: 1,
  version_int: 1056000,
  version_str: '1.56.00',
 achievement: '',             // '' = 未填；0 = 本局失败 / 伪清除（合法值，必须显式填）
  deluxscore: 0,
  score_rank: 0,
  is_clear: false,
  max_combo: 0,
  total_combo: 655,
  max_sync: 0,
  total_sync: 0,
  combo_status: 0,
  sync_status: 0,
  fast_count: 0,
  late_count: 0,
  category_index: 2022,
  music_index: 10,
  extra_flag: 1721,
  play_credit: 1,
  use_ticket_id: -1,
  play_mode: 0,
  is_tutorial: false,
  is_event_mode: false,
  is_new_free: false,
  is_freedom_mode: false,
  user_play_count_gain: 1,
  music_play_count_gain: 1,
  map_distance_gain: 0,
  character_exp_gain: 0,
}

// ★ 判定矩阵默认值 = 每类 1 个 Perfect（每类至少 1 note，is* 标志位才能置 true）。
//   服务器只做数字自洽校验（判定总数 = totalCombo），不对照真实谱面 ——
//   全 1 即可通过。真实判定分布用高级选项里的「反推工具」生成。
const JUDGE_DEFAULTS = {
  tap: { CriticalPerfect: 0, Perfect: 1, Great: 0, Good: 0, Miss: 0 },
  hold: { CriticalPerfect: 0, Perfect: 1, Great: 0, Good: 0, Miss: 0 },
  slide: { CriticalPerfect: 0, Perfect: 1, Great: 0, Good: 0, Miss: 0 },
  touch: { CriticalPerfect: 0, Perfect: 1, Great: 0, Good: 0, Miss: 0 },
  break: { CriticalPerfect: 0, Perfect: 1, Great: 0, Good: 0, Miss: 0 },
}

const JUDGE_LABELS = {
  tap: 'Tap / Star / Touch / EX（权重 500）',
  hold: 'Hold 系（权重 1000）',
  slide: 'Slide 系（权重 1500）',
  touch: 'Touch（权重 500）',
  break: '绝赞 Break 系（权重 2500）',
}

export default function UpsertPage() {
  const { session, busy, act, notify } = useApp()
  const [form, setForm] = React.useState(EMPTY)
  const [judge, setJudge] = React.useState(JUDGE_DEFAULTS)
  const [confirm, setConfirm] = React.useState(false)
  const confirmRef = React.useRef(confirm)
  React.useEffect(() => { confirmRef.current = confirm }, [confirm])
  const [extra, setExtra] = React.useState('')
  const [verify, setVerify] = React.useState(true)
  const [result, setResult] = React.useState(null)

  // ★ 达成率单一真源 = form.achievement（×10000 整数）。
  //   之前用独立的 simpleAchv 字符串状态，导致"输入 150% 但 form 里还是 99%"
  //   的校验错位。现在输入框直接读写 form.achievement。
  //   ★ 未填时返回 ''（输入框显示灰色 placeholder），不要显示成实打实的 0 —— 
  //     0 在语义上等于"本局失败"，会被误读成已填值。
  // ★ null = 未填；0 = 合法 0%（伪清除），两者必须区分（SF-44）
  const achvPct = form.achievement === '' || form.achievement == null
    ? null
    : +(Number(form.achievement) / 10000).toFixed(4)
  const setAchvPct = (v) => {
    const n = Number(v)
    set('achievement')(v === '' || !Number.isFinite(n) ? '' : Math.round(n * 10000))
    setDeriveResult(null)
    setDeriveNote('')
  }
  const [simpleStars, setSimpleStars] = React.useState('any')       // 目标星级（any=不限）
  const [simpleCounts, setSimpleCounts] = React.useState(
    { tap: 135, hold: 2, slide: 4, touch: 0, break: 1 })            // 物量（内部默认）
  const [loadedChartKey, setLoadedChartKey] = React.useState('')
  const [manualCountsOk, setManualCountsOk] = React.useState(false)
  const [deriveResult, setDeriveResult] = React.useState(null)
  const [deriving, setDeriving] = React.useState(false)
  const [autoDerive, setAutoDerive] = React.useState(true)
  const [overwriteScores, setOverwriteScores] = React.useState(false)
  const [chartTitle, setChartTitle] = React.useState('')
  const [chartStale, setChartStale] = React.useState(false)
  const [judgePendingDerive, setJudgePendingDerive] = React.useState(false)
  const [deriveNote, setDeriveNote] = React.useState('')
  const [comboDirty, setComboDirty] = React.useState(false)
  const [advDirty, setAdvDirty] = React.useState(
    { score_rank: false, is_clear: false, deluxscore: false, max_combo: false })
  const [confirmSnapshot, setConfirmSnapshot] = React.useState(null)
  const deriveSeq = React.useRef(0)
  const runLock = React.useRef(false)
  const judgeDirtyRef = React.useRef(false)
  const judgeEditSeqRef = React.useRef(0)
  const comboDirtyRef = React.useRef(comboDirty)
  React.useEffect(() => { comboDirtyRef.current = comboDirty }, [comboDirty])
  const advDirtyRef = React.useRef(advDirty)
  React.useEffect(() => { advDirtyRef.current = advDirty }, [advDirty])
  const countsEditedRef = React.useRef(new Set())
  const loadedChartRef = React.useRef('')
  const markAdvDirty = (field) => setAdvDirty((d) => (d[field] ? d : { ...d, [field]: true }))
  const clearAdvDirty = (field) => setAdvDirty((d) => (d[field] ? { ...d, [field]: false } : d))

  React.useEffect(() => {
    setManualCountsOk(false)
  }, [form.music_id, form.music_level])

  // 歌曲或难度一变就取真实物量。查不到就保留手填值，不打断输入。
  React.useEffect(() => {
    const musicId = Number(form.music_id)
    const level = Number(form.music_level)
    const chartKey = `${form.music_id}:${form.music_level}`
    if (!Number.isInteger(musicId) || musicId <= 0) {
      setChartTitle('')
      return undefined
    }
    // 确认打开期间不拉取；同谱面已加载成功不重拉——关确认框不重置判定（6666api DS1214 交叉核对）
    if (confirmRef.current || loadedChartRef.current === chartKey) return undefined
    let cancelled = false
    const timer = setTimeout(async () => {
      try {
        const out = await api.chartInfo({ music_id: musicId, level })
        if (out?.ok === false) throw new Error(out?.message || '谱面物量查询失败')
        const notes = out?.result
        if (cancelled) return
        if (!notes?.counts) throw new Error('谱面物量查询未返回物量')
        loadedChartRef.current = chartKey
        setLoadedChartKey(chartKey)
        setManualCountsOk(false)
        countsEditedRef.current.clear()
        setChartStale(false)
        setSimpleCounts(notes.counts)
        setChartTitle(notes.title || '')
        const total = Number(notes.total) || 0
        const nextJudge = {}
        for (const kind of ['tap', 'hold', 'slide', 'touch', 'break']) {
          nextJudge[kind] = {
            CriticalPerfect: Number(notes.counts[kind]) || 0,
            Perfect: 0, Great: 0, Good: 0, Miss: 0,
          }
        }
        if (judgeDirtyRef.current) {
          notify('info', '已切换谱面：之前手改的判定已被新谱面物量覆盖，请重新反推或分配判定')
        }
        judgeDirtyRef.current = false
        setJudge(nextJudge)
        // 全 CP 只是占位：达成率非 101% 时提交前必须反推/分配/手改（MF-10）
        setJudgePendingDerive(true)
        setComboDirty(false)
        clearAdvDirty('max_combo')
        setForm((f) => ({
          ...f,
          total_combo: total,
          max_combo: total,
          max_sync: total,
          total_sync: total,
        }))
      } catch {
        if (!cancelled) {
          // 保留旧物量供手填接管，但明确标记过期并阻断提交（SF-51）；
          // 手改集合重置：须逐项核对全部五类物量才解除阻断
          countsEditedRef.current.clear()
          setChartTitle('')
          setChartStale(true)
        }
      }
    }, 400)
    return () => { cancelled = true; clearTimeout(timer) }
  }, [form.music_id, form.music_level, confirm])

  // ★ 理论值约束（单向，达成率是唯一真源 —— 避免双向锁死）：
  //   达成率 ≥ 101  → 徽章强制 AP+ 并禁用（101 只可能是全 CP）
  //   达成率 < 101  → 徽章解锁；若当前是 AP+ 则自动降档为「无」
  //   用户选 AP+    → 达成率自动填 101（达成率**永不**禁用）
  //   解锁出口永远存在：改达成率（它始终可编辑）
  const isTheory = achvPct >= 101

  React.useEffect(() => {
    if (achvPct >= 101) {
      setForm((f) => (f.combo_status === 4 ? f : { ...f, combo_status: 4 }))
      setComboDirty(false)
    } else if (achvPct != null && form.combo_status === 4) {
      // 降到 101 以下：AP+ 不再成立 → 回退
      setForm((f) => ({ ...f, combo_status: 0 }))
      setComboDirty(false)
    }
    // ★ 依赖是完整的：两个分支都有等值守卫（已 4 返回原 f / 仅 4→0），不会成环
  }, [achvPct, form.combo_status])

  // 用户改徽章：选 AP+ 时补齐达成率 101（其余档位不动达成率）
  function onComboChange(v) {
    setComboDirty(true)
    set('combo_status')(v)
    if (v === 4) setAchvPct(101)
  }

  function onJudgeChange(kind, box, value) {
    judgeEditSeqRef.current += 1
    judgeDirtyRef.current = true
    setJudgePendingDerive(false)
    setJudge((j) => ({ ...j, [kind]: { ...j[kind], [box]: value } }))
    setDeriveResult(null)
    setDeriveNote('')
  }

  function onCountsChange(kind, value) {
    setSimpleCounts((c) => ({ ...c, [kind]: value }))
    // 手填物量接管：五类物量全部逐项核对过才解除 chartInfo 失败的过期阻断（SF-51）
    countsEditedRef.current.add(kind)
    if (['tap', 'hold', 'slide', 'touch', 'break'].every((k) => countsEditedRef.current.has(k))) {
      setChartStale(false)
      setManualCountsOk(true)
    }
    setDeriveResult(null)
    setDeriveNote('')
  }

  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }))

  // ---- 反推：调 /api/score/derive，把结果写回表单 ----
  // ★ 物量允许为空（输入框可清空），取值时统一兜底成 0
  const countsNum = {
    tap: Number(simpleCounts.tap) || 0,
    hold: Number(simpleCounts.hold) || 0,
    slide: Number(simpleCounts.slide) || 0,
    touch: Number(simpleCounts.touch) || 0,
    break: Number(simpleCounts.break) || 0,
  }
  const totalNotes = countsNum.tap + countsNum.hold + countsNum.slide
    + countsNum.touch + countsNum.break
  const judgeTotalNow = Object.values(judge).reduce((sum, row) => (
    sum + ['CriticalPerfect', 'Perfect', 'Great', 'Good', 'Miss']
      .reduce((s, key) => s + (Number(row?.[key]) || 0), 0)
  ), 0)
  const missTotalNow = Object.values(judge).reduce((sum, row) => sum + (Number(row?.Miss) || 0), 0)
  // 反推输入快照（每渲染刷新）：响应落地时与请求时快照比对，旧响应丢弃（MF-09）
  const deriveInputRef = React.useRef('')
  React.useEffect(() => {
    deriveInputRef.current = JSON.stringify(
      [achvPct, countsNum, simpleStars, form.music_id, form.music_level])
  })

  // 最大连击跟着当前判定总数自动填。全连档必须等于总数；
  // 没选徽章时也先填总数，避免字段一直停在 0。
  React.useEffect(() => {
    if (achvPct === 0) return // 伪清除由联动置 0
    const total = judgeTotalNow
    if (total <= 0 || advDirty.max_combo) return
    // 有 Miss 时最大连击不可能等于总数：自动填合法上限，允许用户再改小
    const target = missTotalNow === 0 ? total : Math.max(0, total - missTotalNow)
    if (Number(form.max_combo) !== target) set('max_combo')(target)
  }, [judgeTotalNow, missTotalNow, advDirty.max_combo, achvPct, form.max_combo])

  // ★ 星级 → DX 分自动推导（选了星级就该算出 DX，用户不用管具体数值）
  //   星级 = dx / (3 × 总物量) 的分档，反推时取该档比例**下限**的 DX 分。
  //   选「不限」时退回 97%（5 星下限）作为默认。
  const dxFromStars = totalNotes > 0 ? dxForStar(simpleStars === 'any' ? 5 : simpleStars, totalNotes) : 0

  // ★ 达成率 → 派生字段自动同步（评级 / 通关 / DX 分）
  //   简单模式只填达成率时，这些字段必须跟着算出来 ——
  //   否则会发出「100% 但 isClear=false、scoreRank=0」这种自相矛盾的报文
  //   （2026-10-26 实跑日志已证实该 bug）。
  React.useEffect(() => {
    if (confirm) return undefined
    if (achvPct == null || !Number.isFinite(achvPct)) return undefined
    const clear = achvPct === 0
    const dirtyAtSchedule = { ...advDirtyRef.current }
    const judgeDirtyAtSchedule = judgeDirtyRef.current
    // 0% 伪清除的破坏性副作用防抖 800ms：输入 0.5% 时先敲的「0」不立即清判定
    // （6666api DS1214 交叉核对）；非 0 的派生同步照常立即执行
    const applySync = () => {
      setForm((f) => ({
        ...f,
        // 高级选项手改值不被联动覆盖（SF-52）；伪清除归零仅作用于调度前后均未手改的字段，
        // 800ms 窗口内新近手改的字段保留（矛盾由 validateForm 的 0% 一致性校验拦截）
        score_rank: clear
          ? ((!dirtyAtSchedule.score_rank && !advDirtyRef.current.score_rank) ? 0 : f.score_rank)
          : (advDirty.score_rank ? f.score_rank : rankFromAchievement(achvPct)),
        is_clear: clear
          ? ((!dirtyAtSchedule.is_clear && !advDirtyRef.current.is_clear) ? false : f.is_clear)
          : (advDirty.is_clear ? f.is_clear : achvPct >= 80),
        combo_status: clear ? 0 : f.combo_status,
        max_combo: clear
          ? ((!dirtyAtSchedule.max_combo && !advDirtyRef.current.max_combo) ? 0 : f.max_combo)
          : f.max_combo,
        deluxscore: clear
          ? ((!dirtyAtSchedule.deluxscore && !advDirtyRef.current.deluxscore) ? 0 : f.deluxscore)
          : (advDirty.deluxscore ? f.deluxscore
            : (simpleStars !== 'any' ? dxFromStars : (f.deluxscore || dxFromStars))),
      }))
      if (clear) {
        setAdvDirty((d) => ({
          ...d,
          ...(['score_rank', 'is_clear', 'deluxscore', 'max_combo'].reduce((out, field) => {
            if (!dirtyAtSchedule[field] && !advDirtyRef.current[field]) out[field] = false
            return out
          }, {})),
        }))
        setComboDirty(false)
        if (totalNotes > 0 && !judgeDirtyAtSchedule && !judgeDirtyRef.current) {
          // 判定矩阵全部置 Miss（每类 Miss = 该类物量，总数守恒）
          setJudge((j) => Object.fromEntries(Object.entries(j).map(([name, row]) => [
            name,
            { ...row, CriticalPerfect: 0, Perfect: 0, Great: 0, Good: 0, Miss: countsNum[name] },
          ])))
          judgeDirtyRef.current = false
          setJudgePendingDerive(false)
        }
      }
    }
    if (!clear) {
      applySync()
      return undefined
    }
    const timer = setTimeout(applySync, 800)
    return () => clearTimeout(timer)
  }, [achvPct, totalNotes, simpleStars, advDirty, confirm])

  function deriveBlockReason(pct) {
    if (pct == null) return '达成率未填'
    if (!Number.isFinite(pct) || pct < 0 || pct > 101) return '达成率请填 0 ~ 101 之间的百分比'
    const maxPct = countsNum.break > 0 ? 101 : 100
    if (pct > maxPct) {
      return countsNum.break > 0
        ? `达成率 ${pct}% 超过上限 ${maxPct}%（检查物量是否填对）`
        : `达成率 ${pct}% 超过上限 100% —— 这个谱面没有绝赞，要打 100% 以上请把绝赞数填成大于 0`
    }
    if (totalNotes === 0) return '物量还没取到，稍后再反推'
    return ''
  }

  // applyDerived 定义在后面：通过 ref 调用，避免在声明前直接引用（react-hooks/immutability）
  const applyDerivedRef = React.useRef(null)

  async function deriveDistribution({ silent = false } = {}) {
    if (!session?.logged_in) {
      if (!silent) notify('error', '只读预览不能反推判定，请先登录')
      return
    }
    if (confirm) return
    const pct = achvPct
    if (pct == null) {
      if (!silent) notify('error', '达成率未填')
      return
    }
    // 伪清除（达成率 0）不需要求解器：全 Miss 的判定矩阵已由联动直接置好，
    // 打 target=0 进求解器既浪费也没有可靠解
    if (pct === 0) {
      if (!silent) notify('info', '0% 伪清除不需要反推：判定已置为全 Miss')
      return
    }
    const reason = deriveBlockReason(pct)
    if (reason) {
      if (!silent) notify('error', reason)
      return
    }
    // ★ 星级 → DX 分换算：取该星档比例的下限 × 理论 DX(3N)
    //   （选 4 星 = 要求解里 DX ≥ 0.94×3N，反推排序时优先贴近）
    let targetDx = null
    if (simpleStars !== 'any') targetDx = dxForStar(simpleStars, totalNotes)
    const seq = ++deriveSeq.current
    const snapshot = deriveInputRef.current
    const judgeDirtyAtStart = judgeDirtyRef.current
    const judgeEditAtStart = judgeEditSeqRef.current
    setDeriving(true)
    try {
      const out = await act(
        () =>
          api.deriveScore({
            music_id: Number(form.music_id),
            level: Number(form.music_level),
            target_achievement_pct: pct,
            target_dx: targetDx,
            limit: 5,
            counts: countsNum,
          }),
        { refresh: false },
      )
      // 序号/快照守卫：输入已变或已有更新请求时丢弃旧响应（MF-09）；
      // 确认框打开期间在途响应一律丢弃，防止 applyDerived 在确认期间改表单（SF-54，6666api DS1214 交叉核对发现）
      if (seq !== deriveSeq.current || snapshot !== deriveInputRef.current || confirmRef.current) return
      // 在途期间判定被再次手改：丢弃响应，不覆盖二次手改
      if (judgeEditAtStart !== judgeEditSeqRef.current) return
      // 在途期间用户手改了判定：丢弃响应，不覆盖手改（6666api DS1214 交叉核对）
      if (!judgeDirtyAtStart && judgeDirtyRef.current) {
        setDeriveNote('反推期间判定被手动修改，已丢弃本次反推结果')
        return
      }
      if (out?.ok === false) throw new Error(out?.message || '反推失败')
      if (out?.result) {
        setDeriveResult(out.result)
        const best = out.result.rows?.[0]
        if (best) {
          const written = applyDerivedRef.current(best, out.result.target_pct ?? pct)
          if (!written) {
            setDeriveNote('反推结果判定矩阵异常，未写入表单，请重试或手动分配判定')
            if (!silent) notify('error', '反推结果判定矩阵异常，未写入表单')
          }
        } else {
          setDeriveNote('反推未返回可用判定组合，请调整达成率/物量后重试')
          if (!silent) notify('error', '反推未返回可用判定组合')
        }
      }
    } catch (e) {
      setDeriveNote(`反推失败：${e?.message || '未知错误'}`)
      if (!silent) notify('error', e?.message || '判定反推失败')
    } finally {
      if (seq === deriveSeq.current) setDeriving(false)
    }
  }

  // 自动反推：达成率、物量或星级变了就重新算。输入过程中等 0.6 秒，避免每个数字都请求。
  // ★ latest-ref 模式：ref 赋值放 effect 里做（渲染期写 ref 是 react-hooks/refs 禁止的）
  const deriveRef = React.useRef(deriveDistribution)
  React.useEffect(() => { deriveRef.current = deriveDistribution })
  React.useEffect(() => {
    if (!autoDerive || confirm || !session?.logged_in) return undefined
    if (achvPct == null || achvPct === 0) return undefined
    if (deriveBlockReason(achvPct)) return undefined
    const timer = setTimeout(() => { deriveRef.current({ silent: true }) }, 600)
    return () => clearTimeout(timer)
  }, [autoDerive, confirm, session?.logged_in, achvPct, totalNotes, simpleStars, form.music_id, form.music_level])

  // 把反推结果（汇总判定 + 矩阵）写进表单 judge / form
  function applyDerived(row, targetPct) {
    const m = row?.judge_matrix
    const kinds = ['tap', 'hold', 'slide', 'touch', 'break']
    const boxes = ['CriticalPerfect', 'Perfect', 'Great', 'Good', 'Miss']
    // 矩阵形状守卫：畸形响应不写表单（SF-46）
    if (!m || kinds.some((kind) => !m[kind] || boxes.some((box) => (
      !Number.isInteger(m[kind][box]) || m[kind][box] < 0)))) {
      return false
    }
    const toUi = (o) => ({
      CriticalPerfect: o.CriticalPerfect, Perfect: o.Perfect, Great: o.Great,
      Good: o.Good, Miss: o.Miss,
    })
    // ★ 达成率用后端给的「推荐值」= 最接近目标的那个值（不是区间中值 ——
    //   中值会把 100.6 的目标算成 99.83，看起来像算错了）。
    //   老响应没有 achievement_pct 字段时用本次响应/请求的 target 夹进区间，
    //   不读 stale 的 deriveResult state（SF-45）。
    let achv
    if (row.achievement_pct != null) {
      achv = Number(row.achievement_pct)
    } else {
      const lo = Number(row.achievement_min_pct)
      const hi = Number(row.achievement_max_pct)
      const target = Number(targetPct)
      if (!Number.isFinite(lo) || !Number.isFinite(hi) || !Number.isFinite(target)) return false
      achv = Math.min(Math.max(target, lo), hi)
    }
    if (!Number.isFinite(achv) || achv < 0 || achv > 101) return false
    const dx = Number(row.dx ?? row.dx_min ?? 0)
    if (!Number.isFinite(dx) || dx < 0) return false
    // ★ 从判定矩阵推导徽章（与 validateForm/共享校验同口径）：
    //   FC=无 Miss；FC+=再无 Good；AP=再无 Great；AP+=全 CP（达成率必为 101）
    const sumBox = (box) => kinds.reduce((sum, kind) => sum + m[kind][box], 0)
    const missTotal = sumBox('Miss')
    const noMiss = missTotal === 0
    const noGood = sumBox('Good') === 0
    const noGreat = sumBox('Great') === 0
    const allCP = sumBox('Perfect') === 0 && noGreat && noGood && noMiss
    let combo = 0
    if (noMiss) combo = 1
    if (noMiss && noGood) combo = 2
    if (noMiss && noGood && noGreat) combo = 3
    // AP+ 须全 CP 且达成率达到理论值 101%（4 位小数精度内不再把 100.999% 当 101%）。
    if (allCP && achv >= 101 - 1e-6) combo = 4
    const judgeTotal = boxes.reduce((sum, box) => sum + sumBox(box), 0)
    setJudge({
      tap: toUi(m.tap), hold: toUi(m.hold), slide: toUi(m.slide),
      touch: toUi(m.touch), break: toUi(m.break),
    })
    judgeEditSeqRef.current += 1
    judgeDirtyRef.current = false
    setJudgePendingDerive(false)
    // max_combo 手改值不被反推清掉（SF-52）；读 ref 最新值防在途手改被旧闭包覆盖
    if (!advDirtyRef.current.max_combo) clearAdvDirty('max_combo')
    const preserved = []
    if (comboDirtyRef.current) preserved.push('通关徽章')
    if (advDirtyRef.current.score_rank) preserved.push('scoreRank')
    if (advDirtyRef.current.is_clear) preserved.push('isClear')
    if (advDirtyRef.current.deluxscore) preserved.push('DX 分')
    if (advDirtyRef.current.max_combo) preserved.push('最大连击')
    setDeriveNote(preserved.length
      ? `反推已更新判定；${preserved.join('、')}保留你的手动选择，请核对与判定的一致性`
      : '')
    setForm((f) => ({
      ...f,
      achievement: Math.round(achv * 10000),
      deluxscore: advDirtyRef.current.deluxscore ? f.deluxscore : dx,
      score_rank: advDirtyRef.current.score_rank ? f.score_rank : rankFromAchievement(achv),
      is_clear: advDirtyRef.current.is_clear ? f.is_clear : achv >= 80,
      // 有 Miss 时最大连击填合法上限（总数-Miss），不再无条件填总数；手改过则保留
      max_combo: advDirtyRef.current.max_combo
        ? f.max_combo
        : (missTotal === 0 ? judgeTotal : Math.max(0, judgeTotal - missTotal)),
      // 用户手改过徽章则保留（校验会拦矛盾组合），否则按矩阵推导；
      // sync_status 是双人徽章，反推不重置（SF-47）
      combo_status: comboDirtyRef.current ? f.combo_status : combo,
    }))
    return true
  }
  React.useEffect(() => { applyDerivedRef.current = applyDerived })

  function buildPlay() {
    // ★ 表单里允许留空（输入框可清空），但报文必须是数字 ——
    //   这里统一把空值/非数字兜底成 0，避免把 '' 发到后端导致类型错误。
    const num = (v) => {
      const n = Number(v)
      return Number.isFinite(n) ? n : 0
    }
    const p = { ...form }
    for (const k of Object.keys(p)) {
      if (typeof p[k] === 'string' && p[k] !== '' && !Number.isNaN(Number(p[k]))
          && k !== 'version_str') {
        p[k] = num(p[k])
      } else if (p[k] === '') {
        p[k] = 0
      }
    }
    // 判定矩阵同样兜底
    const safeJudge = {}
    for (const [jtype, boxes] of Object.entries(judge)) {
      safeJudge[jtype] = {}
      for (const [box, n] of Object.entries(boxes)) safeJudge[jtype][box] = num(n)
    }
    p.judge_counts = safeJudge
    return p
  }

  // ★ 按总物量 + 达成率 + 徽章自动分配 25 格判定（保证总数守恒）
  //   服务端硬约束：判定总数必须 == totalCombo，否则被当作异常成绩。
  //   这里按「普通音符 CP → 绝赞 CP」的顺序分配，失分优先落在 Great/Good/Miss。
  function autoFillJudges({ silent = false } = {}) {
    if (confirm) return
    const total = totalNotes || Number(form.total_combo) || 0
    if (total <= 0) {
      if (!silent) notify('error', '总物量还没取到，填好歌曲和难度后再分配')
      return
    }
    if (achvPct == null) {
      if (!silent) notify('error', '先填达成率再分配判定')
      return
    }
    const achv = achvPct
    const combo = Number(form.combo_status) || 0
    if (combo === 3 && achv < 100.5) {
      if (!silent) notify('error', '通关徽章为 AP 但达成率低于 100.5% —— 先改徽章或达成率再分配')
      return
    }

    // 各类型音符占比（用物量输入，没有就按典型比例）
    const base = totalNotes > 0
      ? countsNum
      : { tap: total, hold: 0, slide: 0, touch: 0, break: 0 }
    const baseSum = base.tap + base.hold + base.slide + base.touch + base.break || total
    const alloc = {
      tap: Math.round(total * base.tap / baseSum),
      hold: Math.round(total * base.hold / baseSum),
      slide: Math.round(total * base.slide / baseSum),
      touch: Math.round(total * base.touch / baseSum),
      break: Math.round(total * base.break / baseSum),
    }
    // 补齐舍入误差：钳制非负后把差额加到最大的一类，保证总数守恒且无负数
    for (const k of Object.keys(alloc)) alloc[k] = Math.max(0, alloc[k])
    const allocated = alloc.tap + alloc.hold + alloc.slide + alloc.touch + alloc.break
    const biggest = Object.keys(alloc).reduce((a, b) => (alloc[b] > alloc[a] ? b : a), 'tap')
    alloc[biggest] = Math.max(0, alloc[biggest] + total - allocated)

    // 判定分配策略（按徽章档位）
    //   0=无 → 按达成率估算失分；1=FC → 无 Miss；2=FC+ → 无 Miss/Good
    //   3=AP → 无 Great 以下；4=AP+ → 全 CP
    const empty = () => ({ CriticalPerfect: 0, Perfect: 0, Great: 0, Good: 0, Miss: 0 })
    const next = { tap: empty(), hold: empty(), slide: empty(), touch: empty(), break: empty() }

    if (achv === 0) {
      // 伪清除：全 Miss（与联动同口径，fill 不得覆盖成全 Great；0 分却"一次 Miss 都没有"会被服务端判为矛盾数据整包丢弃）
      for (const k of Object.keys(alloc)) next[k].Miss = alloc[k]
    } else if (combo === 4) {
      // AP+：全部 CP
      for (const k of Object.keys(alloc)) next[k].CriticalPerfect = alloc[k]
    } else if (combo === 3) {
      // AP：无 Great 以下，达成率决定 CP/Perfect（与 judgesForDx/planRow 共用生成器）；
      // t=100.5 允许全 Perfect，t>=101 生成全 CP，100.5<t<101 钳位到至少 1 Perfect/1 CP。
      const ap = apJudgeMatrix(alloc, achv)
      if (ap) {
        for (const k of Object.keys(alloc)) {
          next[k].CriticalPerfect = ap[k].CriticalPerfect
          next[k].Perfect = ap[k].Perfect
        }
      } else {
        for (const k of Object.keys(alloc)) next[k].CriticalPerfect = alloc[k]
      }
    } else {
      // FC / FC+ / 无：用「Great 数量」表达失分（达成率越低 Great 越多）
      //   每个 Great 相对 CP 损失约 0.1%~0.15%，粗略按 1% 失分 ≈ 8 个 Great
      const loss = Math.max(0, 101 - achv)
      let great = Math.min(total, Math.round(loss * 8))
      for (const k of Object.keys(alloc)) {
        const n = alloc[k]
        if (n === 0) continue
        const g = Math.min(n, Math.round(great * n / total))
        great -= g
        next[k].Great = g
        const rest = n - g
        // 剩余给 CP/P（AP 档位以下允许 P）
        const cp = Math.round(rest * 0.9)
        next[k].CriticalPerfect = cp
        next[k].Perfect = rest - cp
      }
    }

    setJudge(next)
    judgeEditSeqRef.current += 1
    judgeDirtyRef.current = false
    setJudgePendingDerive(false)
    if (!advDirtyRef.current.max_combo) clearAdvDirty('max_combo')
    const missTotal = Object.values(next).reduce((sum, row) => sum + row.Miss, 0)
    set('total_combo')(total)
    if (!advDirtyRef.current.max_combo) {
      set('max_combo')(missTotal === 0 ? total : Math.max(0, total - missTotal))
    }
    if (!silent) notify('success', `已按物量 ${total} 分配判定（徽章档 ${combo}，达成率 ${achv}%）`)
  }

  const fillRef = React.useRef(autoFillJudges)
  React.useEffect(() => { fillRef.current = autoFillJudges })
  React.useEffect(() => {
    // derive 与 fill 二选一：autoDerive 开时只跑 derive，fill 只作关闭时的回退（MF-09）
    if (autoDerive || confirm || totalNotes <= 0 || achvPct == null || achvPct === 0) return undefined
    const timer = setTimeout(() => { fillRef.current({ silent: true }) }, 700)
    return () => clearTimeout(timer)
  }, [autoDerive, confirm, totalNotes, achvPct, form.combo_status,
    countsNum.tap, countsNum.hold, countsNum.slide, countsNum.touch, countsNum.break])

  // ★ 提交前的字段校验（与服务端 validate_play 同源规则，做即时反馈）
  //   返回错误字符串数组，空数组 = 通过
  function validateForm(snap = null) {
    const f = snap ? snap.form : form
    const j = snap ? snap.judge : judge
    const ow = snap ? snap.overwriteScores : overwriteScores
    const sc = snap ? snap.simpleCounts : simpleCounts
    const stale = snap ? snap.chartStale : chartStale
    const pending = snap ? snap.judgePendingDerive : judgePendingDerive
    const lck = snap ? snap.loadedChartKey : loadedChartKey
    const mok = snap ? snap.manualCountsOk : manualCountsOk
    const achvPctSnap = f.achievement === '' || f.achievement == null
      ? null : +(Number(f.achievement) / 10000).toFixed(4)
    const errs = []
    const achv = f.achievement === '' || f.achievement == null
      ? null : Number(f.achievement)
    if (achv == null) {
      errs.push('达成率未填 —— 这是必填项（0% 是合法的伪清除成绩，请显式填 0）')
    } else if (!Number.isInteger(achv) || achv < 0 || achv > 1010000) {
      errs.push(`达成率 ${(achv / 10000).toFixed(4)}% 超出范围 0~101%（101% 是理论值上限）`)
    }
    if (Number(f.deluxscore) < 0) errs.push('DX 分不能为负')
    if (stale) {
      errs.push('谱面物量未取到（当前为旧/手填值）—— 修正歌曲/难度或手动填写物量后再提交')
    }
    if (Number.isInteger(Number(f.music_id)) && Number(f.music_id) > 0
        && lck !== `${f.music_id}:${f.music_level}` && !mok) {
      errs.push('谱面物量未与当前歌曲/难度匹配（加载中或已切换）——等物量取到或逐项手填五类物量后再提交')
    }
    if (pending && achv != null && achv !== 1010000) {
      errs.push('判定待反推：切歌后判定为全 CP 占位 —— 先反推/自动分配或手动修正判定再提交')
    }

    const combo = Number(f.combo_status) || 0
    if (combo === 3 || combo === 4) {
      if (achv != null && achv < 1005000) {
        errs.push(`通关徽章选了 AP/AP+，但达成率只有 ${(achv / 10000).toFixed(4)}% —— 需 ≥ 100.5%`)
      }
      if (combo === 4 && achv !== 1010000) {
        errs.push('通关徽章选了 AP+，但达成率不是 101% —— AP+ 只能是理论值')
      }
    }

    // 判定矩阵：整数、非负、总数守恒
    let judgeTotal = 0
    let missTotal = 0
    let nonCpTotal = 0
    for (const [jtype, boxes] of Object.entries(j)) {
      for (const [box, n] of Object.entries(boxes)) {
        if (n === '' || n == null) {
          errs.push(`判定 ${jtype}.${box} 不能为空`)
          continue
        }
        const v = Number(n)
        if (!Number.isFinite(v) || !Number.isInteger(v)) {
          errs.push(`判定 ${jtype}.${box} 必须是整数`)
          continue
        }
        if (v < 0) errs.push(`判定 ${jtype}.${box} 不能为负`)
        judgeTotal += v
        if (box === 'Miss') missTotal += v
        if (box !== 'CriticalPerfect') nonCpTotal += v
      }
    }
    if (judgeTotal === 0) {
      errs.push('判定明细全为 0 —— 至少给每类 note 一个判定，否则服务端视为异常成绩')
    }
    // 计数/ID 字段整数校验（SF-50）
    for (const key of ['music_id', 'music_level', 'track_no', 'version_int', 'deluxscore',
      'score_rank', 'max_combo', 'total_combo', 'max_sync', 'total_sync', 'fast_count',
      'late_count', 'category_index', 'music_index', 'extra_flag', 'play_credit',
      'use_ticket_id', 'play_mode', 'user_play_count_gain', 'music_play_count_gain',
      'map_distance_gain', 'character_exp_gain']) {
      const raw = f[key]
      if (raw === '' || raw == null || !Number.isInteger(Number(raw))) {
        errs.push(`${key} 必须是整数`)
      }
    }
    if (!Number.isInteger(Number(f.music_id)) || Number(f.music_id) <= 0) {
      errs.push('music_id 必须是大于 0 的整数')
    }
    for (const [kind, n] of Object.entries(sc)) {
      if (n === '' || n == null || !Number.isInteger(Number(n)) || Number(n) < 0) {
        errs.push(`物量 ${kind} 必须是非负整数`)
      }
    }
    const sync = Number(f.sync_status)
    if (![0, 1, 2, 3, 4, 5].includes(sync)) errs.push('sync_status 取值非法')

    // ★ 判定总数必须等于 totalCombo（协议硬约束，服务端会校验）；
    //   totalCombo 清空/为 0 不得绕过（SF-49）
    const totalCombo = Number(f.total_combo) || 0
    if (totalCombo <= 0) {
      errs.push('总物量未填或为 0 —— 判定总数校验需要有效总物量')
    } else if (judgeTotal > 0 && judgeTotal !== totalCombo) {
      errs.push(
        `判定明细总数 ${judgeTotal} ≠ 总物量 ${totalCombo}`
        + ' —— 两者必须相等。点「按物量自动分配判定」可一键补齐。')
    }

    // ★ max_combo 独立校验（MF-10）：不再无条件强制等于判定总数
    const maxCombo = Number(f.max_combo) || 0
    if (totalCombo > 0) {
      if (maxCombo < 0 || maxCombo > totalCombo) {
        errs.push(`最大连击 ${maxCombo} 超出范围 0~${totalCombo}`)
      } else if (missTotal > 0 && maxCombo >= totalCombo) {
        errs.push(`判定含 ${missTotal} 个 Miss，但最大连击 ${maxCombo} 等于总物量 ${totalCombo} —— 有 Miss 时最大连击必须小于总物量`)
      } else if (missTotal > 0 && maxCombo > totalCombo - missTotal) {
        errs.push(`判定含 ${missTotal} 个 Miss，最大连击 ${maxCombo} 不可能超过 ${totalCombo - missTotal}`)
      } else if (missTotal === 0 && judgeTotal > 0 && maxCombo !== totalCombo) {
        errs.push(`判定无 Miss，但最大连击 ${maxCombo} ≠ 总物量 ${totalCombo} —— 无 Miss 时两者必须相等`)
      }
    }

    // 0% 伪清除：判定必须全 Miss 且开启覆盖模式（SF-44）
    if (achv === 0) {
      if (Number(f.score_rank) !== 0) errs.push('0% 伪清除要求 score_rank 为 0')
      if (f.is_clear) errs.push('0% 伪清除要求 is_clear 为 false')
      if (Number(f.deluxscore) !== 0) errs.push('0% 伪清除要求 deluxscore 为 0')
      if (Number(f.max_combo) !== 0) errs.push('0% 伪清除要求 max_combo 为 0')
      if (judgeTotal > 0 && missTotal !== judgeTotal) {
        errs.push('达成率为 0% 时判定必须全为 Miss —— 点「一键伪清除」可自动置位')
      }
      if (!ow) {
        errs.push('0% 伪清除需要开启「覆盖模式」，否则低于已有成绩的上传会被服务端忽略')
      }
    }
    if (achv != null && achv > 0 && judgeTotal > 0 && missTotal === judgeTotal) {
      errs.push('判定全为 Miss 但达成率大于 0% —— 两者矛盾')
    }
    if (achv != null && Math.abs(achv - 1010000) > 1 && judgeTotal > 0 && nonCpTotal === 0) {
      errs.push('判定全为 CriticalPerfect 但达成率不是 101% —— 两者矛盾，请反推或修正判定')
    }

    // 共享语义校验（C1 scoreValidate.js）：徽章↔判定、达成率↔判定一致性
    const aggJudges = aggregateJudges(j)
    errs.push(...badgeJudgeErrors(aggJudges, combo))
    if (achvPctSnap != null) errs.push(...achievementJudgeErrors(achvPctSnap, aggJudges, totalCombo))
    // AP+ 还要求绝赞全 CP（聚合校验查不到 Break 分项，持有矩阵的本页补查）
    if (combo === 4) {
      const br = j.break || {}
      const breakNonCp = ['Perfect', 'Great', 'Good', 'Miss']
        .reduce((s, k) => s + (Number(br[k]) || 0), 0)
      if (breakNonCp > 0) errs.push('AP+ 要求绝赞全为 CriticalPerfect —— 当前绝赞判定含非 CP')
    }
    return errs
  }

  function openConfirm() {
    const errs = validateForm()
    if (errs.length) {
      notify('error', '校验未通过：' + errs.join('；'))
      return
    }
    // 打开确认时冻结快照：确认期间 auto effect 已暂停，提交只用快照（SF-54）；
    // 同时作废在途 derive 响应，防止其在确认期间落地改表单（6666api DS1214 交叉核对）
    deriveSeq.current += 1
    setDeriving(false)
    setConfirmSnapshot({
      form: { ...form },
      judge: JSON.parse(JSON.stringify(judge)),
      extra,
      verify,
      overwriteScores,
      simpleCounts: { ...simpleCounts },
      loadedChartKey,
      manualCountsOk,
      chartStale,
      judgePendingDerive,
      play: buildPlay(),
    })
    setConfirm(true)
  }

  async function run(send, snapshot = null) {
    if (runLock.current) return
    runLock.current = true
    try {
      // 预检不经 DangerConfirm：?api= 指向第三方时同样先确认目标（真实上传由 DangerConfirm 把关）
      if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
      // ★ 前端先拦：字段非法直接报错，不发请求
      const errs = validateForm(snapshot)
      if (errs.length) {
        notify('error', '校验未通过：' + errs.join('；'))
        return
      }
      const extraText = snapshot ? snapshot.extra : extra
      let extraData = null
      if (extraText.trim()) {
        try {
          extraData = JSON.parse(extraText)
        } catch (e) {
          notify('error', 'extra_data 不是合法 JSON：' + e.message)
          return
        }
      }
      const out = await act(
        () =>
          api.upsert({
            play: snapshot ? snapshot.play : buildPlay(),
            extra_data: extraData,
            confirm: send,
            verify_landing: snapshot ? snapshot.verify : verify,
            overwrite_scores: snapshot ? snapshot.overwriteScores : overwriteScores,
            cooldown_sec: null,
          }),
        {
          successText: send ? '已真实上传（不可撤销）' : '预检完成：未发包',
          lockKey: 'upsert-run',
        },
      )
      // C1 的 api 层对 200+ok:false 抛错，act 抛错路径不会弹成功 toast；
      // 这里再防御一层：ok===false 不写成功结果（suspicious-6）
      if (out?.ok === false) {
        notify('error', out?.message || '上传被服务端拒绝')
        return
      }
      if (out) setResult(out)
    } finally {
      runLock.current = false
    }
  }

  // 未登录 = 只读预览模式：页面照常渲染，提交类按钮禁用
  const readOnly = !session?.logged_in

  // ★ 实时校验（渲染期计算，输入即反馈）
  const formErrors = validateForm()

  // 确认框展示与提交同源于打开时冻结的快照（SF-54）
  const confirmView = confirmSnapshot ?? { form, judge, extra, verify, overwriteScores }
  const confirmJudgeTotal = Object.values(confirmView.judge || {}).reduce(
    (sum, row) => sum + Object.values(row).reduce((a, n) => a + (Number(n) || 0), 0), 0)

  return (
    <Box>
      <NeedLogin
        title="成绩上传"
        desc="向舞萌DX 服务器上传一局完整的结算数据 —— 表单里填好曲目、成绩与判定明细，先「预检」构造报文确认无误，再「真实上传」写入。支持 extra_data 塞入任意节点。"
      />
      {chartStale && (
        <Alert severity="warning" sx={{ mb: 2, borderRadius: '12px' }}>
          谱面物量未取到：当前物量/判定为旧值或手填值，与所选歌曲/难度可能不匹配。
          修正歌曲/难度重新取数，或逐项核对并手动填写全部五类物量（tap/hold/slide/touch/break）接管后才能上传。
        </Alert>
      )}

      <Section
        title="上传一局成绩"
        subtitle="扫码 → 预览 → 登录 → UpsertUserAll（36 节点 / 110 字段 / 差分）→ 落库回查 → 登出"
        right={readOnly
          ? <StatusChip ok={false}>只读预览</StatusChip>
          : <StatusChip ok>user {session?.user_id ?? '—'}</StatusChip>}
      >

        {/* ============ 简易模式：曲目与难度（永远可见，不进高级） ============ */}
        <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>曲目与难度</Typography>
        <Grid container spacing={1.5} sx={{ mb: 2 }}>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="musicId" value={form.music_id} onChange={set('music_id')}
              hint="谱面编号。标准谱小于 10000，DX 谱大于等于 10000。填好后自动取这首歌的真实物量。"
              helperText={chartTitle || ' '} />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <TextField
              select
              label="难度"
              value={form.music_level}
              onChange={(e) => set('music_level')(Number(e.target.value))}
              fullWidth
              SelectProps={{ MenuProps: { disableScrollLock: true } }}
            >
              {LEVELS.map((l) => (
                <MenuItem key={l.v} value={l.v}>{l.name}（{l.v}）</MenuItem>
              ))}
            </TextField>
          </Grid>
        </Grid>

        {/* ============ 目标成绩：达成率 + 星级 + 徽章（全下拉）+ 评级只读 ============ */}
        <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>目标成绩</Typography>
        <Grid container spacing={1.5} alignItems="center">
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="达成率 (%)" value={achvPct ?? ''} onChange={setAchvPct}
              placeholder="如 99.5123"
              hint="结算画面上的百分比，如 99 或 100.5。满分 101（有绝赞的谱面）。改到 101 会自动锁定通关徽章为 AP+。"
              inputProps={{ step: 0.0001 }} />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <TextField
              select
              label="DX 星级（可选）"
              value={simpleStars}
              onChange={(e) => setSimpleStars(e.target.value)}
              fullWidth
              SelectProps={{ MenuProps: { disableScrollLock: true } }}
              helperText={
                totalNotes > 0
                  ? `将填入 DX 分 ≈ ${dxFromStars} / ${3 * totalNotes}`
                  : '先填物量才能换算 DX 分'
              }
            >
              <MenuItem value="any">不限</MenuItem>
              {[5, 4, 3, 2, 1].map((s) => (
                <MenuItem key={s} value={String(s)}>★{String(s)}</MenuItem>
              ))}
            </TextField>
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <Tooltip
              title={isTheory
                ? '达成率为 101（理论值）—— 必然是 AP+，此档位锁定。要改徽章请先把达成率降到 101 以下。'
                : '选 AP+ 会自动把达成率填为 101（理论值）'}
              arrow placement="top"
            >
              <TextField
                select
                label="通关徽章（可选）"
                value={String(form.combo_status)}
                onChange={(e) => onComboChange(Number(e.target.value))}
                fullWidth
                disabled={isTheory}
                SelectProps={{ MenuProps: { disableScrollLock: true } }}
              >
                {COMBO_BADGES.map((b) => (
                  <MenuItem key={b.v} value={String(b.v)}>{b.name}</MenuItem>
                ))}
              </TextField>
            </Tooltip>
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <TextField
              select
              label="同步徽章（可选）"
              value={String(form.sync_status)}
              onChange={(e) => set('sync_status')(Number(e.target.value))}
              fullWidth
              SelectProps={{ MenuProps: { disableScrollLock: true } }}
            >
              {SYNC_BADGES.map((b) => (
                <MenuItem key={b.v} value={String(b.v)}>{b.name}</MenuItem>
              ))}
            </TextField>
          </Grid>
        </Grid>
        {/* ★ 评级只读展示：达成率的派生物，不是输入 */}
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mt: 1.5 }}>
          <Typography variant="body2" color="text.secondary">
            将获得评级：
          </Typography>
          {achvPct == null ? (
            <Typography variant="body2" color="text.disabled">填达成率后自动显示</Typography>
          ) : (
            <>
              <Chip
                label={SCORE_RANKS.find((r) => r.v === rankFromAchievement(achvPct))?.name || '—'}
                color="primary"
                size="small"
              />
              <Typography variant="body2" color="text.secondary">
                通关：{achvPct >= 80 ? '是' : '否'}
              </Typography>
            </>
          )}
        </Stack>

        {/* ★ 实时校验提示：有错立刻显示，并禁用提交按钮 */}
        {formErrors.length > 0 && (
          <Alert severity="warning" sx={{ mt: 2, borderRadius: '12px' }}>
            <Typography variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>
              当前表单无法提交（{formErrors.length} 项问题）
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 2.5 }}>
              {formErrors.map((e, i) => (
                <li key={i}><Typography variant="caption">{e}</Typography></li>
              ))}
            </Box>
          </Alert>
        )}

        {/* ---- 提交区：两行同质分组 —— 动作行（纯按钮） + 开关行（纯 Toggle），不混排 ---- */}
        <Stack useFlexGap direction="row" spacing={1.5} alignItems="center" sx={{ mt: 2.5, flexWrap: 'wrap', rowGap: 1 }}>
          <Button variant="outlined" startIcon={<CloudUploadIcon />}
            disabled={busy || readOnly || formErrors.length > 0}
            onClick={() => run(false)}>
            预检（不发包）
          </Button>
          <Button variant="contained" color="error" startIcon={<CloudUploadIcon />}
            disabled={busy || readOnly || formErrors.length > 0}
            onClick={openConfirm}>
            真实上传
          </Button>
          {/* ★ 竖分隔线：区分「危险捷径」档 —— 伪清除只是表单快捷方式，非确认类操作 */}
          <Divider orientation="vertical" flexItem sx={{ mx: 0.5, alignSelf: 'center', height: 24 }} />
          <Tooltip title="达成率置 0 并开启覆盖模式 —— 上传后这首显示 0.0000% D">
            <Button variant="text" color="warning" size="small" startIcon={<RestartAltIcon />}
              disabled={busy || readOnly}
              onClick={() => {
                setAchvPct(0)
                setOverwriteScores(true)
                notify('info', '已切换为伪清除：达成率 0，上传后这首会变成 0.0000% D')
              }}>
              一键伪清除（达成率置 0）
            </Button>
          </Tooltip>
        </Stack>

        {/* ★ 开关行：Toggle 单独一行横排（不与按钮交错） */}
        <Stack useFlexGap direction="row" spacing={3} alignItems="center" flexWrap="wrap" sx={{ mt: 1.5, rowGap: 1 }}>
          <Toggle label="上传后落库回查" checked={verify} onChange={setVerify}
            hint="发包后重新拉服务器数据，确认真的写进去了。returnCode=1 不代表数据被应用。" />
          <Toggle label="覆盖模式" checked={overwriteScores} onChange={setOverwriteScores}
            hint="允许把已有成绩改低（达成率填 0 = 伪清除：记录仍在、数值归零）。默认关闭 —— 关闭时低于已有的成绩会被忽略。" />
        </Stack>


        {/* ---- 高级选项：完整字段（折叠） ---- */}
        <Accordion
          defaultExpanded={false}
          sx={{
            mt: 2,                                  // 与上方提交区拉开距离
            mb: 0,                                  // Section 自带 padding 收尾
            borderRadius: '12px',
            // ★ 必须与 Section 的 surfaceContainerLow 有可区分的视觉边界：
            //   用 outline 边框 + 更深一档的底色，否则卡片"消失"在容器里
            border: '1px solid', borderColor: 'outlineVariant',
            bgcolor: 'surfaceContainer',
            overflow: 'hidden',                     // 圆角裁剪展开内容
            '&:before': { display: 'none' },
            boxShadow: 'none',
          }}
        >
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              高级选项 —— 完整字段（判定明细 / 物量 / 本局消耗 / 增量差分）
            </Typography>
          </AccordionSummary>
          <AccordionDetails sx={{ pt: 0 }}>

        <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>
          机台界面状态（真机固定值，一般不用改）
        </Typography>
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="trackNo" value={form.track_no} onChange={set('track_no')}
              hint="本局第几首" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="categoryIndex" value={form.category_index} onChange={set('category_index')}
              hint="机台选曲界面的分类页签编号（如「原创」「东方」等），真机固定为 2022。成绩记录与玩家设置会自动写成同一个值，一般不用改 —— 改成 0 会被服务端视为异常。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="version (int)" value={form.version_int} onChange={set('version_int')}
              hint="游戏版本号（数字形式），1056000 代表 1.56.00。同版本必须与下面的字符串版一致。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <TextField2 label="version (str)" value={form.version_str} onChange={set('version_str')}
              hint="同一个版本号的字符串形式（1.56.00）。两个字段只是格式不同，值必须对应。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="musicIndex" value={form.music_index} onChange={set('music_index')}
              hint="机台选曲界面光标停在第几首歌（界面位置记录，不影响成绩）。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="extraFlag" value={form.extra_flag} onChange={set('extra_flag')}
              hint="机台界面的额外状态标记，真机固定 1721，一般不用改。" />
          </Grid>
        </Grid>

        <Typography variant="subtitle2" sx={{ mt: 2.5, mb: 1, color: 'primary.main' }}>成绩</Typography>
        {/* ---- 可选工具：判定分布反推 ---- */}
        <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: '12px' }}>
          <Stack useFlexGap direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ mb: 1.5, gap: 1 }}>
            <AutoModeIcon sx={{ color: 'primary.main' }} />
            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
              判定分布反推
            </Typography>
            <Toggle label="自动反推" checked={autoDerive} onChange={setAutoDerive}
              hint="达成率、物量或星级变化后自动重算 25 格判定。关掉后只在点「生成」时计算。" />
          </Stack>

          {/* ★ 物量是反推的**输入**，必须排在生成按钮之前 */}
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.75 }}>
            1. 谱面物量（求解约束；服务器不对照真实谱面，默认值即可跑通）
          </Typography>
          <Grid container spacing={1.5} sx={{ mb: 1.75 }}>
            <Grid item xs={6} sm={3} lg={2}>
              <NumField label="TAP 数" value={simpleCounts.tap}
                onChange={(v) => onCountsChange('tap', v)} />
            </Grid>
            <Grid item xs={6} sm={3} lg={2}>
              <NumField label="HOLD 数" value={simpleCounts.hold}
                onChange={(v) => onCountsChange('hold', v)} />
            </Grid>
            <Grid item xs={6} sm={3} lg={2}>
              <NumField label="SLIDE 数" value={simpleCounts.slide}
                onChange={(v) => onCountsChange('slide', v)} />
            </Grid>
            <Grid item xs={6} sm={3} lg={2}>
              <NumField label="TOUCH 数" value={simpleCounts.touch}
                hint="只有 DX 谱（musicId ≥ 10000）才有 Touch。标准谱填 0。"
                onChange={(v) => onCountsChange('touch', v)} />
            </Grid>
            <Grid item xs={6} sm={3} lg={2}>
              <NumField label="绝赞数" value={simpleCounts.break}
                onChange={(v) => onCountsChange('break', v)} />
            </Grid>
            <Grid item xs={12} sm={6} lg={3}>
              <Typography variant="caption" color="text.disabled" sx={{ display: 'block', pt: 1 }}>
                总物量 {totalNotes} 音
                {' · '}
                理论上限 <b>{countsNum.break > 0 ? '101%' : '100%'}</b>
                {countsNum.break === 0 && '（无绝赞）'}
                {Number(form.music_id) < 10000 && countsNum.touch > 0
                  && ' · 标准谱没有 Touch'}
              </Typography>
            </Grid>
          </Grid>

          {/* 2. 目标成绩（来自上方「目标成绩」区）→ 生成 */}
          <Stack useFlexGap direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ gap: 1 }}>
            <Typography variant="caption" color="text.secondary">
              2. 目标 {achvPct == null ? '（未填达成率）' : `${achvPct}%`}
              {simpleStars !== 'any' ? ` · ★${simpleStars}` : ''} → 生成 25 格判定
            </Typography>
            <Button variant="contained" size="small" startIcon={<AutoModeIcon />}
              onClick={() => deriveDistribution()} disabled={busy || deriving || readOnly}>
              {deriving ? '反推中…' : (autoDerive ? '重新生成' : '生成')}
            </Button>
          </Stack>
          {judgePendingDerive && achvPct != null && achvPct !== 101 && (
            <Alert severity="info" sx={{ mt: 1.5, borderRadius: '12px' }}>
              判定待反推：当前判定是切歌后的全 CP 占位。点「生成」反推、按物量自动分配，
              或在下方判定明细手动修正后再提交。
            </Alert>
          )}
          {deriveNote && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
              {deriveNote}
            </Typography>
          )}
          {deriveResult && (() => {
            const best = deriveResult.rows?.[0]
            if (!best) return null
            return (
              <Box sx={{ mt: 1.5 }}>
                <Typography variant="body2" color="text.secondary">
                  目标 {deriveResult.target_pct}% → 推荐写入
                  <b> {best.achievement_pct}%</b>
                  （该组合可打出 {best.achievement_min_pct}% ~ {best.achievement_max_pct}%）
                  · DX {best.dx}
                  {best.covers_target
                    ? ' · ✅ 覆盖目标'
                    : ` · ⚠ 偏差 ${best.error_pct}%`}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  结果已写入下方判定明细与达成率，可微调
                </Typography>
              </Box>
            )
          })()}
          {deriveResult?.fallback_note && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              ⓘ {deriveResult.fallback_note}
            </Typography>
          )}
        </Paper>
        {/* ★ 成绩：达成率/评级已在上方「目标成绩」区（单一入口），
              这里只保留纯协议字段（DX 分 / combo / sync / fast-late） */}
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="deluxscore" value={form.deluxscore}
              onChange={(v) => { set('deluxscore')(v); markAdvDirty('deluxscore') }}
              hint="DX 分数。简单模式的反推会自动填入，这里可手动覆盖（覆盖后联动不再改写）。" />
            {advDirty.deluxscore && (
              <Typography variant="caption" color="text.secondary">
                已手动覆盖
                <Button size="small" onClick={() => clearAdvDirty('deluxscore')}>恢复自动</Button>
              </Typography>
            )}
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="scoreRank（协议值）" value={form.score_rank}
              onChange={(v) => { set('score_rank')(v); markAdvDirty('score_rank') }}
              hint="评级数字。由达成率自动推导（简单模式显示为文字），这里可强制覆盖（覆盖后联动不再改写）。" />
            {advDirty.score_rank && (
              <Typography variant="caption" color="text.secondary">
                已手动覆盖
                <Button size="small" onClick={() => clearAdvDirty('score_rank')}>恢复自动</Button>
              </Typography>
            )}
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="最大连击" value={form.max_combo}
              onChange={(v) => { set('max_combo')(v); markAdvDirty('max_combo') }}
              hint="本局最长的连续命中数。默认按判定自动填（有 Miss 时填合法上限），手改后不再自动改写，提交时独立校验。" />
            {advDirty.max_combo && (
              <Typography variant="caption" color="text.secondary">
                已手动覆盖
                <Button size="small" onClick={() => clearAdvDirty('max_combo')}>恢复自动</Button>
              </Typography>
            )}
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="总物量" value={form.total_combo} onChange={set('total_combo')}
              hint="这首歌的音符总数（服务端存档里的值）。判定明细之和必须等于它。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="判定之和（自动）"
              value={Object.values(judge).reduce((s, j) =>
                s + (Number(j.CriticalPerfect) || 0) + (Number(j.Perfect) || 0)
                  + (Number(j.Great) || 0) + (Number(j.Good) || 0) + (Number(j.Miss) || 0), 0)}
              onChange={() => {}}
              hint="判定明细五类之和。必须等于上面的总物量，否则服务端视为异常成绩。"
              InputProps={{ readOnly: true }}
            />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="最大同步连击" value={form.max_sync} onChange={set('max_sync')} hint="双人模式下最长的连续同步命中数。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="总同步数" value={form.total_sync} onChange={set('total_sync')} hint="双人模式下总共同步命中的次数。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="FAST 次数" value={form.fast_count} onChange={set('fast_count')} hint="打早了（FAST）的音符数。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="LATE 次数" value={form.late_count} onChange={set('late_count')} hint="打晚了（LATE）的音符数。" />
          </Grid>
        </Grid>

        {/* ★ isClear 由达成率自动推导（≥80% 通关），这里只做只读展示 + 手动覆盖入口 */}
        <Stack direction="row" flexWrap="wrap" sx={{ mt: 2, gap: 3 }} alignItems="center">
          <Typography variant="body2" color="text.secondary">
            isClear（通关）：{form.is_clear ? 'true' : 'false'}
            <Typography component="span" variant="caption" color="text.disabled" sx={{ ml: 0.5 }}>
              （达成率 ≥ 80% 自动为 true）
            </Typography>
          </Typography>
          <Toggle label="强制覆盖 isClear" checked={form.is_clear}
            onChange={(v) => { set('is_clear')(v); markAdvDirty('is_clear') }}
            hint="仅在需要构造异常报文时使用 —— 正常情况由达成率推导（覆盖后联动不再改写）" />
          {advDirty.is_clear && (
            <Typography variant="caption" color="text.secondary">
              已手动覆盖
              <Button size="small" onClick={() => clearAdvDirty('is_clear')}>恢复自动</Button>
            </Typography>
          )}
        </Stack>

        <Typography variant="subtitle2" sx={{ mt: 2.5, mb: 1, color: 'primary.main' }}>
          判定明细（每类音符各判定的数量）
        </Typography>
        <Stack useFlexGap direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ mb: 1, gap: 1 }}>
          <Typography variant="caption" color="text.secondary">
            25 个判定字段，五类之和必须等于总物量（当前 {Number(form.total_combo) || 0}）。
          </Typography>
          <Button size="small" variant="outlined" onClick={autoFillJudges} disabled={deriving || busy}>
            按物量自动分配
          </Button>
        </Stack>
        <Grid container spacing={1.5}>
          {Object.keys(judge).map((kind) => (
            <Grid item xs={12} sm={6} lg={4} xl={3} key={kind}>
              <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                {JUDGE_LABELS[kind]}
              </Typography>
              <Stack direction="row" spacing={0.75}>
                {['CriticalPerfect', 'Perfect', 'Great', 'Good', 'Miss'].map((j) => (
                  <TextField2
                    key={j}
                    label={j === 'CriticalPerfect' ? 'CP' : j === 'Perfect' ? 'P' : j === 'Great' ? 'G' : j === 'Good' ? 'GD' : 'MS'}
                    value={judge[kind][j]}
                    onChange={(v) => onJudgeChange(kind, j, v)}
                    type="number"
                  />
                ))}
              </Stack>
            </Grid>
          ))}
        </Grid>

        <Typography variant="subtitle2" sx={{ mt: 2.5, mb: 1, color: 'primary.main' }}>本局消耗</Typography>
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="playCredit" value={form.play_credit} onChange={set('play_credit')}
              hint="本局消耗的投币数 = 投币成本 + 票附带的次数。真机正常值是 1。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="useTicketId" value={form.use_ticket_id} onChange={set('use_ticket_id')}
              hint="本局用了哪张功能票。-1 表示没用票（绝大多数情况都是 -1）。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="playMode" value={form.play_mode} onChange={set('play_mode')} hint="游玩模式。0 = 普通单人/双人游玩，一般不用改。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <Box sx={{ pt: 1 }}>
              <Toggle label="活动模式" checked={form.is_event_mode} onChange={set('is_event_mode')} hint="是否在活动模式下游玩，普通对局关闭即可。" />
            </Box>
          </Grid>
        </Grid>

        <Typography variant="subtitle2" sx={{ mt: 2.5, mb: 1, color: 'primary.main' }}>
          本局带来的变化（增量）
        </Typography>
        <Alert severity="info" sx={{ mb: 1.5 }}>
          全部填 0 时整包可能被服务器当成「这局没变化」丢掉。
        </Alert>
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="总游玩次数 +" value={form.user_play_count_gain} onChange={set('user_play_count_gain')}
              hint="账号总游玩次数增加多少。真机每局 +1。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="这首歌次数 +" value={form.music_play_count_gain} onChange={set('music_play_count_gain')}
              hint="这首歌这个难度的游玩次数增加多少。真机每局 +1。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="mapDistanceGain" value={form.map_distance_gain} onChange={set('map_distance_gain')}
              hint="地图进度前进多少。真机一局约 11000。默认 0 = 不推进地图。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={3}>
            <NumField label="characterExpGain" value={form.character_exp_gain} onChange={set('character_exp_gain')}
              hint="组队角色升几级。真机一局 5 只各 +1 级。默认 0 = 不加经验。" />
          </Grid>
        </Grid>

        <Typography variant="subtitle2" sx={{ mt: 2.5, mb: 1, color: 'primary.main' }}>
          extra_data（额外塞节点，可选）
        </Typography>
        <TextField2
          label='extra_data JSON（键必须是 36 个节点之一）'
          value={extra}
          onChange={setExtra}
          multiline
          minRows={3}
          maxRows={10}
          placeholder="留空 = 不传"
        />
        <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-all' }}>
          示例：{'{"userKaleidxScopeList":[...], "isNewKaleidxScopeList":"1"}'} ——
          新增条目请显式传位串 "1"；"0" 表示存量更新。对已存在条目填 1 会 HTTP 500。
        </Typography>
          </AccordionDetails>
        </Accordion>

        {result && (
          <Box sx={{ mt: 2 }}>
            <Alert severity={result.dry_run ? 'info' : 'success'} sx={{ mb: 1 }}>
              {result.dry_run ? '预检完成，未发包' : '已发包'}
            </Alert>
            <JsonBox data={result.result} maxHeight={420} />
          </Box>
        )}
      </Section>

      <DangerConfirm
        open={confirm}
        title="确认真实上传成绩？"
        body={{
          main: '即将向舞萌DX 服务器写入一局成绩：',
          rows: [
            ['user_id', session?.user_id ?? '—'],
            ['musicId / level', `${confirmView.form.music_id} / L${confirmView.form.music_level}`],
            ['achievement', `${(Number(confirmView.form.achievement) / 10000).toFixed(4)}%（原始值 ${confirmView.form.achievement}）`],
            ['deluxscore', confirmView.form.deluxscore],
            ['score_rank', `${SCORE_RANKS.find((r) => r.v === Number(confirmView.form.score_rank))?.name || '—'}（${confirmView.form.score_rank}）`],
            ['isClear', String(confirmView.form.is_clear)],
            ['combo_status', COMBO_BADGES.find((b) => b.v === Number(confirmView.form.combo_status))?.name ?? confirmView.form.combo_status],
            ['sync_status', SYNC_BADGES.find((b) => b.v === Number(confirmView.form.sync_status))?.name ?? confirmView.form.sync_status],
            ['判定总数 / total_combo', `${confirmJudgeTotal} / ${confirmView.form.total_combo}`],
            ['max_combo', confirmView.form.max_combo],
            ['overwrite_scores', confirmView.overwriteScores ? '是（允许改低已有成绩）' : '否'],
            ['verify_landing', confirmView.verify ? '是（上传后落库回查）' : '否'],
            ['extra_data', confirmView.extra?.trim() ? '有' : '无'],
          ],
          detail: '此操作会真实写入服务器。请遵守游戏服务条款，不要用于破坏游戏公平性。',
        }}
        confirmWord="确认上传"
        busy={busy}
        onCancel={() => { setConfirm(false); setConfirmSnapshot(null) }}
        onOk={async () => {
          const snapshot = confirmSnapshot
          setConfirm(false)
          await run(true, snapshot)
          setConfirmSnapshot(null)
        }}
      />
    </Box>
  )
}

// 未登录横幅：显示在页面顶部 —— 页面内容照常渲染（只读预览），
// 提交类按钮由各页用 readOnly 禁用。横幅本身带「去登录」。
export function NeedLogin({ title = '此页面', desc }) {
  const { session, setPage } = useApp()
  const loggedIn = Boolean(session?.logged_in)
  return (
    <Alert
      severity="info"
      icon={<QrCodeIcon />}
      sx={{ mb: 2.5, borderRadius: '12px', alignItems: 'flex-start', py: 1.5 }}
      action={loggedIn ? null : (
        <Button color="inherit" size="small" variant="outlined"
          onClick={() => setPage('login')}
          sx={{ borderRadius: '9999px', whiteSpace: 'nowrap', flexShrink: 0, mt: 0.25 }}>
          去登录
        </Button>
      )}
    >
      {/* ★ 主句一行、说明一段：不挤在同一段里；窄屏下按钮浮到右上也不挡字 */}
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        {loggedIn
          ? `${title}功能介绍`
          : `未登录 —— 以下为${title}的只读预览，登录后才能执行操作`}
      </Typography>
      {desc && (
        <Typography variant="caption" color="text.secondary"
          sx={{ display: 'block', mt: 0.5, lineHeight: 1.7, maxWidth: 620 }}>
          {desc}
        </Typography>
      )}
    </Alert>
  )
}
