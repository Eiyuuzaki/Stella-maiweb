// 解锁歌曲页 —— 对应 unlockmusic.py。
// 它没有自己的协议实现，直接复用 UpsertUserAll 的整套流程，
// 只是多一个「要解锁哪些歌」的入参。
import React from 'react'
import {
  Alert, Box, Button, Chip, Grid, Stack, TextField, Typography,
  Table, TableBody, TableCell, TableHead, TableRow,
} from '@mui/material'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import { useApp } from './store.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { Section, JsonBox, NumField, TextField2, Toggle, DangerConfirm, StatusChip } from './components.jsx'
import { NeedLogin } from './UpsertPage.jsx'

const ITEM_KINDS = [
  { kind: 5, name: '歌曲本体 MusicUnlockList' },
  { kind: 6, name: 'Master 难度 MusicUnlockMasterList' },
  { kind: 7, name: 'Re:Master 难度 MusicUnlockReMasterList' },
]

// level 0..4 的名称表（与 level 输入框 hint 一致）
const LEVEL_NAMES = ['Basic', 'Advanced', 'Expert', 'Master', 'Re:Master']

export default function UnlockPage() {
  const { session, busy, act, notify } = useApp()
  const [musicIds, setMusicIds] = React.useState('')
  const [master, setMaster] = React.useState(true)
  const [remaster, setRemaster] = React.useState(true)
  const [musicId, setMusicId] = React.useState(143)
  const [level, setLevel] = React.useState(4)
  const [confirm, setConfirm] = React.useState(false)
  const [pending, setPending] = React.useState(null)
  const [result, setResult] = React.useState(null)
  const [failedAt, setFailedAt] = React.useState(null)
  // 同步锁：防连点重复提交
  const inFlightRef = React.useRef(false)

  // 解析 musicId 列表：返回去重后的 ids、非法条目 invalid、被去掉的重复数 dupRemoved
  const parsed = React.useMemo(() => {
    const tokens = musicIds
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
  }, [musicIds])

  // 提交校验：预检与真实解锁共用，保证两边口径一致
  function validateAll() {
    if (parsed.invalid.length) {
      return { ok: false, error: '存在非法 musicId 条目，请修正后再提交' }
    }
    if (!parsed.ids.length) {
      return { ok: false, error: '请先填写要解锁的 musicId' }
    }
    const playId = Number(musicId)
    if (musicId === '' || !Number.isSafeInteger(playId) || playId <= 0) {
      return { ok: false, error: 'playlog 的 musicId 须为正整数' }
    }
    const playLevel = Number(level)
    if (level === '' || !Number.isSafeInteger(playLevel) || playLevel < 0 || playLevel > 4) {
      return { ok: false, error: 'playlog 的 level 须为 0 到 4 的整数' }
    }
    return {
      ok: true,
      params: {
        music_ids: parsed.ids,
        unlock_master: master,
        unlock_remaster: remaster,
        play: { music_id: playId, music_level: playLevel },
      },
    }
  }

  async function run(send, params) {
    if (inFlightRef.current) return
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
    inFlightRef.current = true
    try {
      const paramsKey = JSON.stringify(params)
      const summary = `musicIds ${params.music_ids.length} 首 · playlog ${params.play.music_id}/${params.play.music_level}`
      // 不传 successText：发包状态由 dry_run 决定，HTTP 成功不等于已发包
      const out = await act(() => api.unlock({ ...params, confirm: send }))
      if (!out) {
        // 请求失败：记下时间，用于提示下面是更早的历史结果
        setFailedAt(Date.now())
        return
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
    } finally {
      inFlightRef.current = false
    }
  }

  // 预检按钮
  function handleDryRun() {
    const v = validateAll()
    if (!v.ok) {
      notify('error', v.error)
      return
    }
    run(false, v.params)
  }

  // 真实解锁按钮：校验通过才开确认框
  function handleRealUnlock() {
    const v = validateAll()
    if (!v.ok) {
      notify('error', v.error)
      return
    }
    setPending(v.params)
    setConfirm(true)
  }

  // 当前参数快照：与提交时的 paramsKey 同法组装，用于判断结果是否已过期
  const currentKey = JSON.stringify({
    music_ids: parsed.ids,
    unlock_master: master,
    unlock_remaster: remaster,
    play: { music_id: Number(musicId), music_level: Number(level) },
  })
  const stale = !!result && currentKey !== result.paramsKey

  // 未登录 = 只读预览
  const readOnly = !session?.logged_in

  return (
    <Box>
      <NeedLogin
        title="歌曲解锁"
        desc="解锁（解禁）歌曲本体、Master 或 Re:Master 难度 —— 本质是往 userItemList 补几条 UserItem，复用上传成绩的整套流程。填 musicId 列表即可，已解锁的条目会自动跳过。"
      />
      <Section
        title="解锁（解禁）歌曲 / 难度"
        subtitle="不是单独的接口 —— 往 userItemList 里补几条 UserItem，复用 upsert.py 的整套流程"
        right={readOnly ? <StatusChip ok={false}>只读预览</StatusChip> : <StatusChip ok>user {session.user_id}</StatusChip>}
      >
        <Alert severity="info" sx={{ mb: 2 }}>
          解锁项形如 <code>{'{"itemKind":5,"itemId":1085,"stock":1,"isValid":true}'}</code>。
          服务器上已存在的条目会自动跳过 —— 重复插入会让服务端直接 HTTP 500。
        </Alert>

        <TextField2
          label="要解锁的 musicId（逗号 / 空格分隔）"
          value={musicIds}
          onChange={setMusicIds}
          disabled={busy}
          placeholder="例如 11414, 1085"
          hint="musicId >= 10000 是 DX 谱，需要额外解禁 Master/Re:Master。"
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

        <Grid container spacing={1.5} sx={{ mt: 2 }}>
          <Grid item xs={12} sm={6} lg={4} xl={3}>
            <NumField label="musicId（playlog 用）" value={musicId} onChange={setMusicId} disabled={busy}
              hint="本局 playlog 记哪首歌。与要解锁的歌可以不同。" />
          </Grid>
          <Grid item xs={12} sm={6} lg={4} xl={3}>
            <NumField label="level（playlog 用）" value={level} onChange={setLevel} disabled={busy}
              hint="0=Basic 1=Advanced 2=Expert 3=Master 4=Re:Master" />
          </Grid>
        </Grid>

        <Stack direction="row" spacing={3} sx={{ mt: 1.5 }}>
          <Toggle label="解禁 Master" checked={master} onChange={setMaster}
            hint="写 itemKind=6。标准谱（<10000）天生解锁，只对 DX 谱有意义。" />
          <Toggle label="解禁 Re:Master" checked={remaster} onChange={setRemaster}
            hint="写 itemKind=7。还受活动开关约束 —— 写了也可能进游戏仍是灰的。" />
        </Stack>

        <Box sx={{ mt: 2 }}>
          <Typography variant="subtitle2" sx={{ mb: 1, color: 'primary.main' }}>写入的 itemKind</Typography>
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
                // kind 5 没有 musicId 时也跳过；6/7 用去重后的 ids 判断 DX 谱
                const on =
                  it.kind === 5
                    ? parsed.ids.length > 0
                    : it.kind === 6
                      ? master && parsed.ids.some((i) => i >= 10000)
                      : remaster && parsed.ids.some((i) => i >= 10000)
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
        </Box>

        <Stack direction="row" spacing={2} sx={{ mt: 2.5 }}>
          <Button variant="outlined" startIcon={<LockOpenIcon />} disabled={busy || readOnly}
            onClick={handleDryRun}>
            预检（不发包）
          </Button>
          <Button variant="contained" color="error" startIcon={<LockOpenIcon />} disabled={busy || readOnly}
            onClick={handleRealUnlock}>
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
                  ? '已发包'
                  : '发包状态未知（后端未提供 dry_run）'}
            </Alert>
            <JsonBox data={result.out.result ?? { note: '后端未返回 result 字段' }} maxHeight={420} />
          </Box>
        )}
      </Section>

      <DangerConfirm
        open={confirm}
        title="确认真实解锁？"
        body={{
          main: '即将往 userItemList 写入解锁项：',
          rows: pending
            ? [
                ['user_id', session?.user_id ?? '—'],
                ['musicIds', pending.music_ids.join(', ') || '（空）'],
                ['musicId 数量', pending.music_ids.length],
                ['Master', pending.unlock_master ? '解禁' : '跳过'],
                ['Re:Master', pending.unlock_remaster ? '解禁' : '跳过'],
                ['playlog musicId', pending.play.music_id],
                ['playlog level', `${pending.play.music_level}（${LEVEL_NAMES[pending.play.music_level] ?? '—'}）`],
              ]
            : [],
          detail: '已存在的解锁项会自动跳过；对已存在条目重复插入会导致服务端 HTTP 500。',
        }}
        confirmWord="确认解锁"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onOk={async () => { setConfirm(false); if (pending) await run(true, pending) }}
      />
    </Box>
  )
}
