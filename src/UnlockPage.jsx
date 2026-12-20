// 解锁歌曲页 —— 对应 unlockmusic.py。
// 结构：① 选目标（版本 + 解锁类型）→ ② 执行（自动算缺口 / 只发缺口）→ 高级（手动清单）。
// ★ "Master + Re:Master" 一次点击会连发两个包：协议层一次 UpsertUserAll 只能带一组
//   难度开关（master/remaster 是全局布尔），所以按"有 Re:Master 的歌"再补第二个包。
import React from 'react'
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip, Grid,
  Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography,
} from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import { useApp } from './store.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { Section, JsonBox, NumField, TextField2, Toggle, DangerConfirm, StatusChip } from './components.jsx'
import { NeedLogin } from './components.jsx'
import { VERSIONS, chartsForVersion } from './versionCharts.js'

//: 解锁类型 → userItemList 的 itemKind（5=本体 6=Master 7=Re:Master）
const MODES = [
  {
    key: 'base',
    label: '补齐歌曲本体',
    kinds: [5],
    desc: 'kind5 = 自己账号拥有这首歌。拼机玩别人的歌不会补本体，所以这部分只能靠这里补。',
  },
  {
    key: 'master',
    label: '解禁 Master',
    kinds: [6],
    desc: 'kind6。标准谱（< 10000）天生解锁，这里只处理 DX 谱。',
  },
  {
    key: 'remaster',
    label: '解禁 Re:Master',
    kinds: [7],
    desc: 'kind7。只挑曲库里确实有 Re:Master 谱面的歌。',
  },
  {
    key: 'both',
    label: '解禁难度',
    kinds: [6, 7],
    desc: '真机里打过 Master 会同时解禁 Re:Master —— 这里一次点击连发两个包（Master 包 + Re:Master 补包），结果与真机一致。',
  },
]

const ITEM_KINDS = [
  { kind: 5, name: '歌曲本体 MusicUnlockList' },
  { kind: 6, name: 'Master 难度 MusicUnlockMasterList' },
  { kind: 7, name: 'Re:Master 难度 MusicUnlockReMasterList' },
]

// level 0..4 的名称表（与 level 输入框 hint 一致）
const LEVEL_NAMES = ['Basic', 'Advanced', 'Expert', 'Master', 'Re:Master']

export default function UnlockPage() {
  const { session, busy, act, notify } = useApp()

  // ---- ① 目标 ----
  const DX_VERSIONS = React.useMemo(
    () => VERSIONS.filter((v) => chartsForVersion(v.id, { type: 'dx' }).length > 0),
    [],
  )
  const [versions, setVersions] = React.useState(() => {
    const last = DX_VERSIONS[DX_VERSIONS.length - 1]
    return last ? [Number(last.id)] : []
  })
  const [mode, setMode] = React.useState('base')

  const catalog = React.useMemo(() => {
    const chosen = new Set(versions.map(Number))
    const songs = new Map()
    for (const v of chosen) {
      for (const c of chartsForVersion(v, { type: 'dx' })) {
        const base = Number(c.baseId)
        const cur = songs.get(base) || { master: false, remaster: false }
        if (Number(c.level) === 3) cur.master = true
        if (Number(c.level) === 4) cur.remaster = true
        songs.set(base, cur)
      }
    }
    const baseIds = []
    const masterIds = []
    const remasterIds = []
    for (const [base, s] of songs) {
      baseIds.push(base + 10000)
      if (s.master) masterIds.push(base + 10000)
      if (s.remaster) remasterIds.push(base + 10000)
    }
    return { songs: songs.size, baseIds, masterIds, remasterIds }
  }, [versions])

  const currentMode = MODES.find((m) => m.key === mode) || MODES[0]
  const isBoth = mode === 'both'
  const candidates = isBoth ? catalog.masterIds
    : mode === 'base' ? catalog.baseIds
      : mode === 'master' ? catalog.masterIds : catalog.remasterIds
  const flags = { unlock_master: mode === 'master', unlock_remaster: mode === 'remaster' }

  // ---- ② 缺口 ----
  const [plan, setPlan] = React.useState(null)
  const [planBusy, setPlanBusy] = React.useState(false)
  const versionsKey = versions.join(',')

  const refreshPlan = React.useCallback(async () => {
    if (!session?.logged_in || !candidates.length) { setPlan(null); return }
    setPlanBusy(true)
    try {
      if (mode === 'both') {
        const [pm, pr] = await Promise.all([
          api.unlockPlan({ music_ids: catalog.masterIds, unlock_master: true, unlock_remaster: false }),
          api.unlockPlan({ music_ids: catalog.remasterIds, unlock_master: false, unlock_remaster: true }),
        ])
        setPlan({ both: true, master: pm?.result || null, remaster: pr?.result || null })
      } else {
        const out = await api.unlockPlan({
          music_ids: candidates,
          unlock_master: mode === 'master',
          unlock_remaster: mode === 'remaster',
        })
        setPlan(out?.result || null)
      }
    } catch {
      setPlan(null)
    } finally {
      setPlanBusy(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.logged_in, mode, versionsKey, candidates.length])

  React.useEffect(() => {
    const timer = setTimeout(() => { refreshPlan() }, 300)
    return () => clearTimeout(timer)
  }, [refreshPlan])

  const bothGap = plan?.both ? {
    master: plan.master?.missing_ids || [],
    remaster: plan.remaster?.missing_ids || [],
  } : null
  const targetIds = plan
    ? (plan.both
      ? [...bothGap.master, ...bothGap.remaster.filter((id) => !bothGap.master.includes(id))]
      : (plan.missing_ids || []))
    : (session?.logged_in ? [] : candidates)
  const gapCount = plan
    ? (plan.both ? bothGap.master.length + bothGap.remaster.length : (plan.missing_ids || []).length)
    : 0
  const willAdd = plan
    ? (plan.both ? (plan.master?.will_add || 0) + (plan.remaster?.will_add || 0) : (plan.will_add || 0))
    : 0

  // ---- 执行 ----
  const [confirm, setConfirm] = React.useState(false)
  const [pending, setPending] = React.useState(null)
  const [result, setResult] = React.useState(null)
  const [failedAt, setFailedAt] = React.useState(null)
  // 同步锁：防连点重复提交
  const inFlightRef = React.useRef(false)



  // ---- 高级：手动清单 ----
  const [playMusicId, setPlayMusicId] = React.useState(143)
  const [playLevel, setPlayLevel] = React.useState(4)
  const [manualIds, setManualIds] = React.useState('')
  const [manualMaster, setManualMaster] = React.useState(true)
  const [manualRemaster, setManualRemaster] = React.useState(true)

  // 解析手动 musicId 列表：返回去重后的 ids、非法条目 invalid、被去掉的重复数 dupRemoved
  const parsed = React.useMemo(() => {
    const tokens = manualIds
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean)
    const ids = []
    const invalid = []
    const seen = new Set()
    for (const t of tokens) {
      // 只接受纯数字；小数/负号/十六进制/科学计数/字母一律判非法
      if (!/^\d+$/.test(t)) {
        invalid.push(t)
        continue
      }
      const n = Number(t)
      // 超长数字串会超出安全整数范围，同样判非法
      if (!Number.isSafeInteger(n) || n <= 0) {
        invalid.push(t)
        continue
      }
      if (seen.has(n)) continue
      seen.add(n)
      ids.push(n)
    }
    return { ids, invalid, dupRemoved: tokens.length - invalid.length - ids.length }
  }, [manualIds])

  // 提交校验（手动清单）：预检与真实解锁共用，保证两边口径一致
  function validateManual() {
    if (parsed.invalid.length) {
      return { ok: false, error: '存在非法 musicId 条目，请修正后再提交' }
    }
    if (!parsed.ids.length) {
      return { ok: false, error: '请先填写要解锁的 musicId' }
    }
    const playId = Number(playMusicId)
    if (playMusicId === '' || !Number.isSafeInteger(playId) || playId <= 0) {
      return { ok: false, error: 'playlog 的 musicId 须为正整数' }
    }
    const playLevelNum = Number(playLevel)
    if (playLevel === '' || !Number.isSafeInteger(playLevelNum) || playLevelNum < 0 || playLevelNum > 4) {
      return { ok: false, error: 'playlog 的 level 须为 0 到 4 的整数' }
    }
    return {
      ok: true,
      params: {
        music_ids: parsed.ids,
        unlock_master: manualMaster,
        unlock_remaster: manualRemaster,
        play: { music_id: playId, music_level: playLevelNum },
      },
    }
  }

  const manualKey = JSON.stringify({
    ids: parsed.ids,
    unlock_master: manualMaster,
    unlock_remaster: manualRemaster,
    play: { music_id: Number(playMusicId), music_level: Number(playLevel) },
  })
  const mainKey = `${versionsKey}|${mode}`

  //: playPayload 为空 = 让后端从快照里自动挑一条"已有成绩"当本局。
  //  （默认的 143/4 假局在"该谱面无成绩"的账号上会让服务端静默丢包，2026-11-13 实测）
  async function runRaw(ids, m, r, send, playPayload = null, staleKey = null, foreignChecked = false) {
    if (!ids.length) return null
    if (inFlightRef.current) return null
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && !foreignChecked && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return null
    inFlightRef.current = true
    try {
      const body = {
        music_ids: ids,
        unlock_master: m,
        unlock_remaster: r,
      }
      if (playPayload) body.play = playPayload
      const paramsKey = staleKey ?? JSON.stringify({
        ...body,
        play: playPayload || undefined,
      })
      const summary = `musicIds ${ids.length} 首 · playlog ${playPayload ? `${playPayload.music_id}/${playPayload.music_level}` : '自动'}`
      // 不传 successText：发包状态由 dry_run 决定，HTTP 成功不等于已发包
      const out = await act(() => api.unlock({ ...body, confirm: send }))
      if (!out) {
        // 请求失败：记下时间，用于提示下面是更早的历史结果
        setFailedAt(Date.now())
        return null
      }
      setFailedAt(null)
      setResult({ out, paramsKey, summary, at: Date.now() })
      // 结果判定：按 dry_run 三态提示
      if (out.dry_run === true) {
        notify('info', '预检完成：未发包')
      } else if (out.dry_run === false) {
        notify('success', '已发包：真实解锁请求已提交')
      } else {
        notify('warning', '请求已返回，但后端未提供 dry_run，发包状态未知')
      }
      return out
    } finally {
      inFlightRef.current = false
    }
  }

  //: 每包最多 20 首 —— 解锁包是「每首一条 playlog + 一条明细」，太大容易被
  //  服务端整包丢弃（还会触发账号级写入冷却）。每包之间后端会自动 type1 登出 + 续关。
  const CHUNK_SIZE = 20

  function chunkIds(ids) {
    const out = []
    for (let i = 0; i < ids.length; i += CHUNK_SIZE) out.push(ids.slice(i, i + CHUNK_SIZE))
    return out
  }

  async function runChunks(ids, m, r, send, staleKey = null, foreignChecked = false) {
    const chunks = chunkIds(ids)
    for (let i = 0; i < chunks.length; i += 1) {
      if (chunks.length > 1) {
        notify('info', '第 ' + (i + 1) + '/' + chunks.length + ' 包：'
          + chunks[i].length + ' 首（每包自动续关 + 60 秒冷却）')
      }
      await runRaw(chunks[i], m, r, send, null, staleKey, foreignChecked)
    }
  }

  async function execute(send) {
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标（整轮只确认一次）
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
    if (isBoth) {
      const mIds = bothGap?.master || []
      const rIds = bothGap?.remaster || []
      if (!mIds.length && !rIds.length) {
        notify('info', '当前账号的 Master / Re:Master 都已解锁，无需发包')
        return
      }
      if (mIds.length) await runChunks(mIds, true, false, send, mainKey, true)
      // 第二个包组：只给"曲库里确实有 Re:Master 谱面"的歌写 kind7，避免垃圾条目
      if (rIds.length) await runChunks(rIds, false, true, send, mainKey, true)
      if (send) refreshPlan()
      return
    }
    await runChunks(targetIds, flags.unlock_master, flags.unlock_remaster, send, mainKey, true)
    if (send) refreshPlan()
  }

  // 手动清单：预检按钮（校验通过才执行）
  function handleManualDryRun() {
    const v = validateManual()
    if (!v.ok) {
      notify('error', v.error)
      return
    }
    runRaw(v.params.music_ids, v.params.unlock_master, v.params.unlock_remaster,
      false, v.params.play, manualKey)
  }

  // 手动清单：真实解锁按钮（校验通过才开确认框）
  function handleManualRealUnlock() {
    const v = validateManual()
    if (!v.ok) {
      notify('error', v.error)
      return
    }
    setPending({
      source: 'manual',
      both: false,
      ids: v.params.music_ids,
      master: v.params.unlock_master,
      remaster: v.params.unlock_remaster,
      manualPlay: v.params.play,
    })
    setConfirm(true)
  }

  // 当前参数快照：与提交时的 staleKey 同法组装，用于判断结果是否已过期
  const currentKeys = [mainKey, manualKey]
  const stale = !!result && !currentKeys.includes(result.paramsKey)

  const readOnly = !session?.logged_in

  return (
    <Box>
      <NeedLogin
        title="歌曲解锁"
        desc="解锁（解禁）歌曲本体、Master 或 Re:Master 难度 —— 本质是往 userItemList 补几条 UserItem，复用上传成绩的整套流程。已解锁的条目会自动跳过（幂等）。"
      />

      {/* ---- ① 选目标 ---- */}
      <Section
        title="① 选解锁目标"
        subtitle="先选版本，再选要补哪一类 —— 选完会自动算缺口"
        right={<StatusChip ok={session?.logged_in}>{session?.logged_in ? 'user ' + session.user_id : '只读预览'}</StatusChip>}
      >
        <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>版本（可多选）</Typography>
        <Stack useFlexGap direction="row" spacing={1} flexWrap="wrap" sx={{ gap: 1, mb: 2 }}>
          {DX_VERSIONS.map((v) => {
            const on = versions.includes(Number(v.id))
            const n = chartsForVersion(v.id, { type: 'dx', levels: [3, 4] }).length
            return (
              <Chip
                key={v.id}
                label={v.title + ' · ' + n}
                color={on ? 'primary' : 'default'}
                variant={on ? 'filled' : 'outlined'}
                onClick={() => setVersions((cur) => (
                  cur.includes(Number(v.id))
                    ? cur.filter((x) => x !== Number(v.id))
                    : [...cur, Number(v.id)]
                ))}
              />
            )
          })}
        </Stack>

        <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>解锁类型</Typography>
        <Stack useFlexGap direction="row" spacing={1} flexWrap="wrap" sx={{ gap: 1 }}>
          {MODES.map((m) => (
            <Chip
              key={m.key}
              label={m.label + '（kind' + m.kinds.join('+') + '）'}
              color={mode === m.key ? 'primary' : 'default'}
              variant={mode === m.key ? 'filled' : 'outlined'}
              onClick={() => setMode(m.key)}
            />
          ))}
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
          {currentMode.desc}
        </Typography>
      </Section>

      {/* ---- ② 执行 ---- */}
      <Section
        title="② 执行"
        subtitle="只发改动条目（增量）—— 每包 ≤ 20 首 + 一条占位局，包间自动续关 + 60 秒冷却"
        right={<StatusChip ok={gapCount > 0}>
          {planBusy ? '计算中…' : plan ? ('缺口 ' + gapCount + ' 首') : '待计算'}
        </StatusChip>}
      >
        {readOnly ? (
          <Alert severity="info">
            未登录：下面是候选清单（登录后会自动按账号快照算缺口）。
            候选 {candidates.length} 个 musicId（{currentMode.label}）。
          </Alert>
        ) : (
          <Alert severity={willAdd ? 'info' : 'success'}>
            {planBusy ? '正在按账号快照算缺口…'
              : !plan ? '选好目标后自动计算缺口'
                : plan.both
                  ? (willAdd
                    ? ('Master 缺口 ' + bothGap.master.length + ' 首 · Re:Master 缺口 ' + bothGap.remaster.length
                      + ' 首（预计新增 ' + willAdd + ' 条）—— 会连发两个包')
                    : '当前账号的 Master / Re:Master 都已解锁，无需发包')
                  : (willAdd
                    ? ('本次需要新增 ' + willAdd + ' 条 userItem（'
                      + Object.keys(plan.by_kind).map((k) => 'kind' + k + '×' + plan.by_kind[k]).join(' + ')
                      + '），已解锁跳过 ' + plan.skipped_ids.length + ' 首')
                    : '当前账号这些谱面都已经解锁了，无需发包')}
          </Alert>
        )}

        {targetIds.length > 0 && (
          <Stack useFlexGap direction="row" spacing={0.5} sx={{ mt: 1.5, flexWrap: 'wrap', gap: 0.5 }}>
            {targetIds.slice(0, 24).map((id) => (
              <Chip key={id} size="small" variant="outlined" label={'#' + id} />
            ))}
            {targetIds.length > 24 && (
              <Chip size="small" color="primary" label={'+ ' + (targetIds.length - 24) + ' 个'} />
            )}
          </Stack>
        )}

        <Stack direction="row" spacing={2} sx={{ mt: 2.5 }} id="unlock-actions">
          <Button variant="outlined" startIcon={<LockOpenIcon />}
            disabled={busy || readOnly || !gapCount}
            onClick={() => execute(false)}>
            预检（不发包）
          </Button>
          <Button variant="contained" color="error" startIcon={<LockOpenIcon />}
            disabled={busy || readOnly || !gapCount}
            onClick={() => {
              setPending({
                source: 'main',
                both: isBoth,
                ids: targetIds,
                master: flags.unlock_master,
                remaster: flags.unlock_remaster,
                masterIds: bothGap ? bothGap.master : [],
                remasterIds: bothGap ? bothGap.remaster : [],
                masterCount: bothGap ? bothGap.master.length : 0,
                remasterCount: bothGap ? bothGap.remaster.length : 0,
              })
              setConfirm(true)
            }}>
            真实解锁
          </Button>
        </Stack>

        {result && (
          <Box sx={{ mt: 2 }}>
            {stale && (
              <Alert severity="warning" sx={{ mb: 1 }}>
                参数已变更，以下为历史结果
                <Typography variant="caption" display="block" sx={{ mt: 0.5 }}>
                  {new Date(result.at).toLocaleTimeString('zh-CN')} · {result.summary}
                </Typography>
              </Alert>
            )}
            {failedAt && (
              <Alert severity="warning" sx={{ mb: 1 }}>
                最近一次请求失败，以下为更早的历史结果
              </Alert>
            )}
            <Alert
              severity={
                result.out.dry_run === true ? 'info' : result.out.dry_run === false ? 'success' : 'warning'
              }
              sx={{ mb: 1 }}
            >
              {result.out.dry_run === true
                ? '预检完成，未发包'
                : result.out.dry_run === false
                  ? '已发包（returnCode 见下方 JSON）'
                  : '发包状态未知（后端未提供 dry_run）'}
            </Alert>
            {result.out.dry_run === false && result.out.verify && (
              <Alert severity={result.out.verify.error ? 'warning' : (result.out.verify.ok ? 'success' : 'warning')} sx={{ mb: 1 }}>
                {result.out.verify.error
                  ? ('条目回查失败：' + result.out.verify.error)
                  : result.out.verify.ok
                    ? ('条目回查通过：' + result.out.verify.confirmed + ' 条 userItem 已确认落库')
                    : ('条目回查未通过：确认 ' + result.out.verify.confirmed + ' 条，缺 '
                      + result.out.verify.missing_count + ' 条 —— 服务端收下了包但没写进去')}
              </Alert>
            )}
            <JsonBox data={result.out.result ?? { note: '后端未返回 result 字段' }} maxHeight={380} />
          </Box>
        )}
      </Section>

      {/* ---- 高级：手动清单 ---- */}
      <Accordion>
        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
          <Typography>高级：手动清单 / playlog 字段</Typography>
        </AccordionSummary>
        <AccordionDetails>
          <Alert severity="info" sx={{ mb: 2 }}>
            解锁项形如 <code>{'{"itemKind":5,"itemId":1085,"stock":1,"isValid":true}'}</code>。
            手动填 musicId 时不会再按快照筛缺口，适合单项调试。
            下方的 playlog 字段现在只在预检报文里出现 —— 真实解锁固定使用金票式
            dummy 空局（曲 11538 / 全 Miss / 0 分），否则服务端会静默丢包。
          </Alert>
          <TextField2
            label="要解锁的 musicId（逗号 / 空格分隔）"
            value={manualIds}
            onChange={setManualIds}
            disabled={busy}
            placeholder="例如 11414, 1085"
            hint="musicId >= 10000 是 DX 谱；标准谱的 Master/Re:Master 天生解锁。"
          />
          {parsed.invalid.length > 0 && (
            <Alert severity="error" sx={{ mt: 1 }}>
              以下条目不是合法 musicId（须为正整数），提交将被阻止：
              {parsed.invalid.slice(0, 10).join('、')}
              {parsed.invalid.length > 10 ? ` …共 ${parsed.invalid.length} 项` : ''}
            </Alert>
          )}
          {parsed.dupRemoved > 0 && (
            <Alert severity="info" sx={{ mt: 1 }}>
              已去除 {parsed.dupRemoved} 个重复 musicId
            </Alert>
          )}
          {parsed.ids.length > 0 && (
            <Stack direction="row" spacing={0.5} sx={{ mt: 1, flexWrap: 'wrap', gap: 0.5 }}>
              {parsed.ids.map((id) => (
                <Chip key={id} size="small" label={`#${id}${id >= 10000 ? ' DX谱' : ''}`} variant="outlined" />
              ))}
              <Chip size="small" color="primary" label={`共 ${parsed.ids.length} 首`} />
            </Stack>
          )}
          <Grid container spacing={1.5} sx={{ mt: 1 }}>
            <Grid item xs={12} sm={6} lg={4} xl={3}>
              <NumField label="musicId（playlog 用）" value={playMusicId} onChange={setPlayMusicId} disabled={busy}
                hint="本局 playlog 记哪首歌，与要解锁的歌可以不同。" />
            </Grid>
            <Grid item xs={12} sm={6} lg={4} xl={3}>
              <NumField label="level（playlog 用）" value={playLevel} onChange={setPlayLevel} disabled={busy}
                hint="0=Basic 1=Advanced 2=Expert 3=Master 4=Re:Master" />
            </Grid>
          </Grid>
          <Stack direction="row" spacing={3} sx={{ mt: 1.5 }}>
            <Toggle label="解禁 Master" checked={manualMaster} onChange={setManualMaster}
              hint="写 itemKind=6，只对 DX 谱有意义。" />
            <Toggle label="解禁 Re:Master" checked={manualRemaster} onChange={setManualRemaster}
              hint="写 itemKind=7，受活动开关约束。" />
          </Stack>
          <Box sx={{ mt: 2 }}>
            <Typography variant="subtitle2" sx={{ mb: 1 }}>写入的 itemKind</Typography>
            {/* ★ TableContainer 自带 overflow-x auto：窄屏下表格横向滚动而不是被裁剪 */}
            <TableContainer>
              <Table size="small">
                <TableHead>
                  <TableRow>
                    <TableCell>itemKind</TableCell>
                    <TableCell>解锁什么</TableCell>
                    <TableCell>本次</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {ITEM_KINDS.map((it) => {
                    const hasDx = parsed.ids.some((i) => i >= 10000)
                    const on = it.kind === 5 ? true : it.kind === 6 ? manualMaster && hasDx : manualRemaster && hasDx
                    return (
                      <TableRow key={it.kind}>
                        <TableCell sx={{ fontFamily: 'monospace' }}>{it.kind}</TableCell>
                        <TableCell>{it.name}</TableCell>
                        <TableCell>
                          <Chip size="small" variant="outlined" color={on ? 'success' : 'default'}
                            label={on ? '写入' : '跳过'} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </TableContainer>
          </Box>
          <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
            <Button variant="outlined" startIcon={<LockOpenIcon />}
              disabled={busy || readOnly || !parsed.ids.length}
              onClick={handleManualDryRun}>
              用这份清单预检
            </Button>
            <Button variant="contained" color="error" startIcon={<LockOpenIcon />}
              disabled={busy || readOnly || !parsed.ids.length}
              onClick={handleManualRealUnlock}>
              用这份清单真实解锁
            </Button>
          </Stack>
        </AccordionDetails>
      </Accordion>

      <DangerConfirm
        open={confirm}
        title="确认真实解锁？"
        body={{
          main: pending?.both ? '即将连发两个包（Master + Re:Master 补包）：' : '即将往 userItemList 写入解锁项：',
          rows: pending?.both
            ? [
              ['user_id', session?.user_id ?? '—'],
              ['Master 缺口', (pending.masterCount || 0) + ' 首'],
              ['Re:Master 缺口', (pending.remasterCount || 0) + ' 首'],
              ['发包数', '2（各等 60 秒冷却）'],
            ]
            : [
              ['user_id', session?.user_id ?? '—'],
              ['musicIds', pending ? (pending.ids.slice(0, 12).join(', ') + (pending.ids.length > 12 ? ` …共 ${pending.ids.length} 首` : '')) || '（空）' : '—'],
              ['musicId 数量', pending ? pending.ids.length : 0],
              ['解禁 Master', pending && pending.master ? '解禁' : '跳过'],
              ['解禁 Re:Master', pending && pending.remaster ? '解禁' : '跳过'],
              ...(pending?.manualPlay ? [
                ['playlog musicId', pending.manualPlay.music_id],
                ['playlog level', `${pending.manualPlay.music_level}（${LEVEL_NAMES[pending.manualPlay.music_level] ?? '—'}）`],
              ] : []),
            ],
          detail: '会写入 userItemList（不可撤销）。已存在的解锁项会自动跳过；对已存在条目重复插入会导致服务端 HTTP 500。',
        }}
        confirmWord="确认解锁"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onOk={async () => {
          setConfirm(false)
          if (!pending) return
          if (pending.both) {
            const hasMaster = pending.masterIds.length > 0
            const hasRemaster = pending.remasterIds.length > 0
            if (!hasMaster && !hasRemaster) {
              notify('info', '当前账号的 Master / Re:Master 都已解锁，无需发包')
              return
            }
            if (hasMaster) await runChunks(pending.masterIds, true, false, true, mainKey, true)
            if (hasRemaster) await runChunks(pending.remasterIds, false, true, true, mainKey, true)
            refreshPlan()
          } else if (pending.source === 'manual') {
            await runRaw(pending.ids, pending.master, pending.remaster, true,
              pending.manualPlay || null, manualKey, true)
            refreshPlan()
          } else {
            await runChunks(pending.ids, pending.master, pending.remaster, true, mainKey, true)
            refreshPlan()
          }
        }}
      />
    </Box>
  )
}
