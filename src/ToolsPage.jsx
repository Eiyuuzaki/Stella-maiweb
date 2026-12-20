// 账号转生 + 更新包下载页 —— 对应 reincarnate.py / netdelivery.py。
import React from 'react'
import {
  Alert, Box, Button, Chip, Grid, Stack, Typography,
  Table, TableBody, TableCell, TableHead, TableRow, Checkbox,
} from '@mui/material'
import SwapHorizIcon from '@mui/icons-material/SwapHoriz'
import DownloadIcon from '@mui/icons-material/Download'
import SearchIcon from '@mui/icons-material/Search'
import { useApp } from './store.jsx'
import { api, fmtSize, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { Section, JsonBox, NumField, TextField2, Toggle, DangerConfirm, StatusChip, NeedLogin } from './components.jsx'

// 检测 ASCII 控制字符（\x00-\x1f）；不用正则以免触发 no-control-regex。
function hasControlChar(value) {
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) < 0x20) return true
  }
  return false
}

export default function ToolsPage() {
  const { session, busy, act, notify } = useApp()
  return (
    <Box>
      <NeedLogin
        title="转生"
        desc="账号转生会把源账号数据克隆到目标账号 —— 需要分别建立两个登录会话。更新包下载是只读操作，不受登录状态影响。"
      />
      <ReincarnateSection session={session} busy={busy} act={act} notify={notify} />
      <DeliverySection busy={busy} act={act} notify={notify} />
    </Box>
  )
}

// =============================================================================
// 转生
// =============================================================================

function ReincarnateSection({ session, busy, act, notify }) {
  const [srcJson, setSrcJson] = React.useState('')
  const [srcQr, setSrcQr] = React.useState('')
  const [dstQr, setDstQr] = React.useState('')
  const [limit, setLimit] = React.useState(0)
  const [perPacket, setPerPacket] = React.useState(4)
  const [wait, setWait] = React.useState(5)
  const [cloneIdentity, setCloneIdentity] = React.useState(false)
  const [confirm, setConfirm] = React.useState(false)
  const [pendingParams, setPendingParams] = React.useState(null)
  const [result, setResult] = React.useState(null)
  const [failedAt, setFailedAt] = React.useState(null)
  const [saved, setSaved] = React.useState(null)
  const [savedError, setSavedError] = React.useState(null)
  const [savedLoading, setSavedLoading] = React.useState(false)
  const inFlightRef = React.useRef(false)

  // 仅检查路径基本格式，不推断服务端路径边界。
  function buildReincParams() {
    const cleanSrcJson = srcJson.trim()
    const cleanSrcQr = srcQr.trim()
    const cleanDstQr = dstQr.trim()
    if (!cleanDstQr) return { ok: false, error: '请填写目标账号二维码' }
    if (cleanSrcJson && cleanSrcQr) {
      return { ok: false, error: '源 JSON 与源二维码只能填一个，请清空其一' }
    }
    if (!cleanSrcJson && !cleanSrcQr) {
      return { ok: false, error: 'src_json 和 src_qr 至少要给一个' }
    }
    if (cleanSrcJson && hasControlChar(cleanSrcJson)) {
      return { ok: false, error: '源 JSON 路径含非法字符' }
    }
    if (cleanSrcJson && !/\.json$/i.test(cleanSrcJson)) {
      return { ok: false, error: '源 JSON 路径应以 .json 结尾' }
    }

    const isIntegerValue = (value) =>
      value !== '' && value !== null && value !== undefined && Number.isSafeInteger(Number(value))
    if (!isIntegerValue(perPacket) || ![1, 3, 4].includes(Number(perPacket))) {
      return { ok: false, error: '每包曲目数只能是 1 / 3 / 4' }
    }
    if (!isIntegerValue(limit) || Number(limit) < 0) {
      return { ok: false, error: '请填写迁移数量（0 表示全部）' }
    }
    if (!isIntegerValue(wait) || Number(wait) < 0 || Number(wait) > 3600) {
      return { ok: false, error: '等待秒数须为 0 到 3600 的整数' }
    }

    return {
      ok: true,
      params: {
        src_json: cleanSrcJson || null,
        src_qr: cleanSrcQr || null,
        dst_qr: cleanDstQr,
        limit: Number(limit),
        per_packet: Number(perPacket),
        wait: Number(wait),
        clone_identity: cloneIdentity,
      },
    }
  }

  const loadSnapshots = React.useCallback(async (isCancelled = () => false) => {
    setSavedLoading(true)
    try {
      const r = await api.snapshots()
      if (isCancelled()) return
      if (!Array.isArray(r?.result)) {
        setSaved([])
        setSavedError('快照列表格式异常')
        return
      }
      setSaved(r.result.filter((s) =>
        s && typeof s === 'object' && (typeof s.user_id === 'number' || typeof s.user_id === 'string')
      ))
      setSavedError(null)
    } catch (e) {
      if (!isCancelled()) {
        setSaved([])
        setSavedError(e.message || '快照加载失败')
      }
    } finally {
      if (!isCancelled()) setSavedLoading(false)
    }
  }, [])

  React.useEffect(() => {
    let cancelled = false
    loadSnapshots(() => cancelled)
    return () => { cancelled = true }
  }, [loadSnapshots])

  async function run(send, suppliedParams) {
    if (inFlightRef.current) return
    // plan 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('迁移计划预检'))) return
    let params = suppliedParams
    if (!params) {
      const built = buildReincParams()
      if (!built.ok) {
        notify('error', built.error)
        return
      }
      params = built.params
    }

    inFlightRef.current = true
    try {
      const out = await act(
        () => api.reincarnate({
          ...params,
          plan: !send,
          confirm: send,
        }),
        { refresh: send },
      )
      if (!out) {
        setFailedAt(Date.now())
        return
      }
      setFailedAt(null)
      const paramsKey = JSON.stringify(params)
      setResult({ out, params, paramsKey, at: Date.now(), send })
      const exitCode = out.result?.exit_code
      if (exitCode === 0) {
        notify('success', send ? '转生完成' : '计划已生成（未发包）')
      } else if (typeof exitCode === 'number') {
        notify('error', `转生失败（exit_code=${exitCode}）`)
      } else {
        notify('warning', '请求已返回，但后端未提供 exit_code，无法确认成败')
      }
    } finally {
      inFlightRef.current = false
    }
  }

  const builtNow = buildReincParams()
  const currentKey = builtNow.ok ? JSON.stringify(builtNow.params) : null
  const stale = result && currentKey !== result.paramsKey
  const resultCode = result?.out?.result?.exit_code
  const resultSeverity = resultCode === 0
    ? 'success'
    : typeof resultCode === 'number' ? 'error' : 'warning'

  return (
    <Section
      title="账号转生"
      subtitle="源账号 → 目标账号，分批克隆（自动避开 2 首包）"
      right={<StatusChip ok={false}>未实跑验证</StatusChip>}
    >
      <Alert severity="error" sx={{ mb: 2 }}>
        ⚠ 此功能在 Astral 原工程中标记为「已实现但未实跑」。<strong>默认只跑 plan（列分批计划，不发包）</strong>。
        真实迁移前建议先用 <code>--limit 8</code> 小批量试。它会切换登录会话，执行前请确保没有其他登录。
      </Alert>

      <Grid container spacing={1.5}>
        <Grid item xs={12} md={6}>
          <TextField2
            label="源数据 JSON 路径（离线，推荐）"
            value={srcJson}
            onChange={setSrcJson}
            placeholder="data/12345678.json"
            disabled={busy}
            hint="从 data/ 下已存档的快照读。留空则用下面的源账号二维码联网抓；与源二维码二选一，同时填写会被阻断。"
          />
          {savedLoading && (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              正在加载快照列表…
            </Typography>
          )}
          {savedError && (
            <Alert severity="warning" sx={{ mt: 0.5 }} action={
              <Button color="inherit" size="small" onClick={() => loadSnapshots()}>
                重新加载
              </Button>
            }>
              {savedError}
            </Alert>
          )}
          {Array.isArray(saved) && saved.length > 0 && (
            <Stack useFlexGap direction="row" spacing={0.5} sx={{ mt: 0.5, flexWrap: 'wrap', gap: 0.5 }}>
              {saved.map((s) => (
                <Chip key={s.user_id} size="small" variant="outlined"
                  label={`${s.user_id}.json`}
                  onClick={() => { setSrcJson(`data/${s.user_id}.json`); setSrcQr('') }} />
              ))}
            </Stack>
          )}
        </Grid>
        <Grid item xs={12} md={6}>
          <TextField2
            label="源账号二维码（联网抓）"
            value={srcQr}
            onChange={setSrcQr}
            placeholder="SGWCMAID..."
            disabled={busy}
            hint="会给源账号登录、抓数据、登出。与源 JSON 二选一，同时填写会被阻断。"
          />
        </Grid>
        <Grid item xs={12}>
          <TextField2
            label="目标账号二维码（必填）"
            value={dstQr}
            onChange={setDstQr}
            placeholder="SGWCMAID..."
            disabled={busy}
          />
        </Grid>
      </Grid>

      <Grid container spacing={1.5} sx={{ mt: 1 }}>
        <Grid item xs={6} sm={4} lg={3} xl={2}>
          <NumField label="每包曲目数" value={perPacket} onChange={setPerPacket} disabled={busy}
            hint="只能是 1 / 3 / 4 —— 实测恰好 2 首会被服务端拒绝。" />
        </Grid>
        <Grid item xs={6} sm={4} lg={3} xl={2}>
          <NumField label="只迁前 N 首" value={limit} onChange={setLimit} disabled={busy}
            hint="0 = 全部。试跑建议 8。" />
        </Grid>
        <Grid item xs={6} sm={4} lg={3} xl={2}>
          <NumField label="每次上传前等待(秒)" value={wait} onChange={setWait} disabled={busy} hint="贴近真机节奏" />
        </Grid>
        <Grid item xs={6} sm={4} lg={3} xl={2}>
          <Box sx={{ pt: 1 }}>
            <Toggle label="连身份一起克隆" checked={cloneIdentity} onChange={setCloneIdentity}
              hint="默认保留目标账号自己的 userName / accessCode。" />
          </Box>
        </Grid>
      </Grid>

      <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
        <Button variant="outlined" startIcon={<SwapHorizIcon />} disabled={busy}
          onClick={() => run(false)}>
          生成分批计划（不发包）
        </Button>
        <Button variant="contained" color="error" startIcon={<SwapHorizIcon />} disabled={busy}
          onClick={() => {
            const built = buildReincParams()
            if (!built.ok) {
              notify('error', built.error)
              return
            }
            setPendingParams(built.params)
            setConfirm(true)
          }}>
          真实迁移
        </Button>
      </Stack>

      {result && (
        <Box sx={{ mt: 2 }}>
          {stale && (
            <>
              <Alert severity="warning" sx={{ mb: 0.5 }}>参数已变更，以下为历史结果</Alert>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                结果时间：{new Date(result.at).toLocaleString()}；源：{result.params.src_json || `二维码 ${result.params.src_qr.slice(0, 24)}…`}；每包：{result.params.per_packet}；数量：{result.params.limit === 0 ? '全部' : result.params.limit}；wait：{result.params.wait} 秒
              </Typography>
            </>
          )}
          {failedAt && (
            <Alert severity="warning" sx={{ mb: 1 }}>最近一次请求失败，以下为更早的历史结果</Alert>
          )}
          <Alert severity={resultSeverity} sx={{ mb: 1 }}>
            exit_code = {resultCode ?? '未提供'}
            {result.out.result?.meaning ? `（${result.out.result.meaning}）` : ''}
            {result.out.result?.plan_only === true
              ? ' · 仅计划，未发包'
              : result.out.result?.plan_only === false
                ? ' · 已发包'
                : ' · 发包状态未知（后端未提供 plan_only）'}
          </Alert>
          <JsonBox data={result.out.result ?? { note: '后端未返回 result 字段' }} />
        </Box>
      )}

      <DangerConfirm
        open={confirm}
        title="确认真实账号转生？"
        body={{
          main: '即将把源账号数据迁移到目标账号：',
          rows: [
            ['源账号', pendingParams?.src_json || `二维码 ${(pendingParams?.src_qr || '').slice(0, 24)}…`],
            ['目标二维码', `${(pendingParams?.dst_qr || '').slice(0, 24)}…`],
            ['每包曲目数', pendingParams?.per_packet],
            ['迁移数量', pendingParams?.limit === 0 ? '全部' : pendingParams?.limit],
            ['每次上传前等待（秒）', pendingParams?.wait],
            ['身份克隆', pendingParams?.clone_identity ? '是' : '否'],
            ['当前登录会话', session?.logged_in ? `user ${session.user_id}（迁移后会话将切换）` : '未登录'],
          ],
          detail: '⚠ 该功能在原工程中标记为「已实现（未实跑）」。真实迁移前建议先用 limit=8 小批量试。',
        }}
        confirmWord="确认转生"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onOk={async () => {
          setConfirm(false)
          if (pendingParams) await run(true, pendingParams)
        }}
      />
    </Section>
  )
}

// =============================================================================
// 更新包
// =============================================================================

function DeliverySection({ busy, act, notify }) {
  const [keychip, setKeychip] = React.useState('')
  const [ver, setVer] = React.useState('')
  const [items, setItems] = React.useState(null)
  const [meta, setMeta] = React.useState(null)
  const [picked, setPicked] = React.useState(() => new Set())
  const [outDir, setOutDir] = React.useState('')
  const [listParams, setListParams] = React.useState(null)
  const [listStale, setListStale] = React.useState(false)
  const [listError, setListError] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [failedAt, setFailedAt] = React.useState(null)
  const inFlightRef = React.useRef(false)

  function invalidateList() {
    if (items !== null) {
      setItems(null)
      setMeta(null)
      setPicked(new Set())
      setListParams(null)
      setResult(null)
      setListStale(true)
    }
  }

  async function list() {
    if (inFlightRef.current) return
    // 清单请求携带 keychip：?api= 指向第三方时先确认目标（确认在占用 inFlight 之前，拒绝不留锁）
    if (API_QUERY_FOREIGN && !(await confirmForeignApi('查询投递清单（携带 keychip）'))) return
    inFlightRef.current = true
    try {
      const params = { keychip: keychip.trim() || null, ver: ver.trim() || null }
      const out = await act(
        () => api.deliveryList(params),
        { refresh: false },
      )
      if (!out) {
        setItems(null)
        setMeta(null)
        setPicked(new Set())
        setListParams(null)
        setListStale(false)
        setListError(true)
        return
      }
      if (!Array.isArray(out.result?.items)) {
        notify('error', '清单格式异常')
        setItems(null)
        setMeta(null)
        setPicked(new Set())
        setListParams(null)
        setListStale(false)
        setListError(true)
        return
      }
      setItems(out.result.items.filter((item) =>
        item && typeof item === 'object' && (typeof item.idx === 'number' || typeof item.idx === 'string')
      ))
      const responseMeta = out.result.meta
      setMeta(responseMeta && typeof responseMeta === 'object' && !Array.isArray(responseMeta) ? responseMeta : null)
      setPicked(new Set())
      setListParams(params)
      setListStale(false)
      setListError(false)
    } finally {
      inFlightRef.current = false
    }
  }

  async function download() {
    if (inFlightRef.current) return
    if (!listParams) {
      notify('error', '请先重新查清单')
      return
    }
    if (!picked.size) {
      notify('error', '请先勾选要下载的包')
      return
    }
    const cleanOutDir = outDir.trim()
    if (hasControlChar(cleanOutDir)) {
      notify('error', '输出目录含非法字符')
      return
    }

    const indexes = [...picked].sort((a, b) => Number(a) - Number(b))
    const summaryParams = { listParams, indexes, out: cleanOutDir || null }
    const summaryKey = JSON.stringify(summaryParams)
    // 下载请求携带 keychip：?api= 指向第三方时先确认目标
    if (API_QUERY_FOREIGN && !(await confirmForeignApi('下载投递包'))) return
    inFlightRef.current = true
    try {
      const out = await act(
        () => api.deliveryDownload({
          indexes,
          out: cleanOutDir || null,
          keychip: listParams.keychip,
          ver: listParams.ver,
        }),
        { refresh: false },
      )
      if (!out) {
        setFailedAt(Date.now())
        return
      }
      setFailedAt(null)

      const files = Array.isArray(out.result?.files) ? out.result.files : null
      const summary = files
        ? { fileCount: files.length, successCount: files.filter((file) => file?.ok).length }
        : { fileCount: null, successCount: null }
      setResult({ out, summary, summaryKey, at: Date.now() })
      if (!files) {
        notify('warning', '请求已返回，但后端未提供文件结果')
      } else {
        const successCount = summary.successCount
        const failureCount = files.length - successCount
        if (failureCount === 0) {
          notify('success', `下载完成（${files.length} 个文件）`)
        } else if (successCount === 0) {
          notify('error', `下载失败：成功 0，失败 ${failureCount}`)
        } else {
          notify('warning', `下载完成：成功 ${successCount}，失败 ${failureCount}`)
        }
      }
    } finally {
      inFlightRef.current = false
    }
  }

  const currentSummaryKey = JSON.stringify({
    listParams,
    indexes: [...picked].sort(),
    out: outDir.trim() || null,
  })
  const resultStale = result && currentSummaryKey !== result.summaryKey
  const resultFiles = Array.isArray(result?.out?.result?.files) ? result.out.result.files : null

  return (
    <Section
      title="更新包下载"
      subtitle="查 / 下 .app / .opt 更新包（只读）"
    >
      {listStale && (
        <Alert severity="info" sx={{ mb: 1 }}>参数已变更，旧清单已失效，请重新查清单</Alert>
      )}
      {listError && (
        <Alert severity="warning" sx={{ mb: 1 }}>清单获取失败，请重试</Alert>
      )}
      <Stack useFlexGap direction="row" spacing={1.5} alignItems="center" flexWrap="wrap" sx={{ gap: 1 }}>
        <TextField2 label="Keychip（留空用 config）" value={keychip}
          onChange={(value) => { setKeychip(value); invalidateList() }}
          disabled={busy} hint="CLIENT_ID 或完整 Keychip 都认" sx={{ width: 260 }} />
        <TextField2 label="上报版本（留空用 config）" value={ver}
          onChange={(value) => { setVer(value); invalidateList() }}
          disabled={busy} hint="默认 MAI_ENCODING = 1.55。1.56 ROM 实测仍发 1.55。" sx={{ width: 220 }} />
        <Button variant="contained" startIcon={<SearchIcon />} onClick={list} disabled={busy}>
          查清单
        </Button>
      </Stack>

      {meta?.dli_raw && (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, wordBreak: 'break-all' }}>
          DLI: {meta.dli_raw}
        </Typography>
      )}

      {items !== null && (
        <>
          <Table size="small" sx={{ mt: 1.5 }}>
            <TableHead>
              <TableRow>
                <TableCell padding="checkbox">
                  <Checkbox
                    size="small"
                    disabled={busy}
                    checked={items.length > 0 && picked.size === items.length}
                    indeterminate={picked.size > 0 && picked.size < items.length}
                    onChange={(e) =>
                      setPicked(() => e.target.checked ? new Set(items.map((i) => i.idx)) : new Set())
                    }
                  />
                </TableCell>
                <TableCell>#</TableCell>
                <TableCell>类型</TableCell>
                <TableCell align="right">大小</TableCell>
                <TableCell>文件名</TableCell>
                <TableCell>来源</TableCell>
                <TableCell>备注</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {items.length === 0 && (
                <TableRow><TableCell colSpan={7}>（指示書里没有任何 INSTALL 项）</TableCell></TableRow>
              )}
              {items.map((it) => (
                <TableRow key={it.idx} hover selected={picked.has(it.idx)}>
                  <TableCell padding="checkbox">
                    <Checkbox
                      size="small"
                      disabled={busy}
                      checked={picked.has(it.idx)}
                      onChange={(e) => {
                        setPicked((prev) => {
                          const next = new Set(prev)
                          if (e.target.checked) next.add(it.idx); else next.delete(it.idx)
                          return next
                        })
                      }}
                    />
                  </TableCell>
                  <TableCell>{it.idx}</TableCell>
                  <TableCell>
                    <Chip size="small" variant="outlined"
                      color={it.kind === 'app' ? 'primary' : 'secondary'}
                      label={it.kind} />
                  </TableCell>
                  <TableCell align="right">{it.size != null ? fmtSize(it.size) : '—'}</TableCell>
                  <TableCell sx={{ fontFamily: 'monospace', fontSize: 11 }}>{it.name}</TableCell>
                  <TableCell sx={{ opacity: 0.7, fontSize: 11 }}>{it.section}/{it.key}</TableCell>
                  <TableCell sx={{ opacity: 0.7, fontSize: 11 }}>{it.note || ''}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>

          <Stack useFlexGap direction="row" spacing={1.5} alignItems="center" sx={{ mt: 1.5, flexWrap: 'wrap', gap: 1 }}>
            <TextField2 label="输出目录（留空 = Astral/download）" value={outDir} onChange={setOutDir}
              disabled={busy} sx={{ width: 320 }} />
            <Button variant="contained" startIcon={<DownloadIcon />} onClick={download} disabled={busy}>
              下载选中（{picked.size}）
            </Button>
          </Stack>
        </>
      )}

      {result && (
        <Box sx={{ mt: 2 }}>
          {failedAt && (
            <Alert severity="warning" sx={{ mb: 1 }}>最近一次下载请求失败，以下为更早的历史结果</Alert>
          )}
          {resultStale && (
            <>
              <Alert severity="warning" sx={{ mb: 0.5 }}>参数或勾选已变更，以下为历史下载结果</Alert>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                结果时间：{new Date(result.at).toLocaleString()}；文件数：{result.summary.fileCount ?? '未知'}；成功数：{result.summary.successCount ?? '未知'}
              </Typography>
            </>
          )}
          <Typography variant="caption" color="text.secondary">
            输出目录：{result.out.result?.out_dir}
          </Typography>
          {resultFiles ? (
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>#</TableCell><TableCell>文件名</TableCell><TableCell align="right">大小</TableCell><TableCell>状态</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {resultFiles.map((f, index) => (
                  <TableRow key={f?.idx ?? index}>
                    <TableCell>{f?.idx}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace', fontSize: 11 }}>{f?.name}</TableCell>
                    <TableCell align="right">{f?.size != null ? fmtSize(f.size) : '—'}</TableCell>
                    <TableCell>
                      {f?.ok ? <Chip size="small" color="success" variant="outlined" label="完成" />
                        : <Chip size="small" color="error" variant="outlined" label={f?.error || '失败'} />}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
              后端未提供文件明细
            </Typography>
          )}
        </Box>
      )}
    </Section>
  )
}
