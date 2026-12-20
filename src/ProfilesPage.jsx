// 机台预设页 —— 快速填写 config.py 的 6 个值、保存多个预设、随时切换。
//
// ★ 预设只存在浏览器 localStorage，与后端解耦（后端摘离也能用）。
// ★ 后端负责：读 config.py 当前值 / 把预设写进 config.py 并热加载。
//   后端不支持时降级为「复制 config.py 片段自己粘贴」。
import React from 'react'
import {
  Alert, Box, Button, Chip, Grid, IconButton, Stack,
  Table, TableBody, TableCell, TableHead, TableRow, Tooltip,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import SaveIcon from '@mui/icons-material/Save'
import DeleteIcon from '@mui/icons-material/Delete'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import FileDownloadIcon from '@mui/icons-material/FileDownload'
import FileUploadIcon from '@mui/icons-material/FileUpload'
import TravelExploreIcon from '@mui/icons-material/TravelExplore'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import { useApp } from './store.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import {
  Section, JsonBox, NumField, TextField2, StatusChip, DangerConfirm,
} from './components.jsx'
import {
  useProfiles, useConfigCapability, CONFIG_FIELDS, blankProfile,
  deriveKeychip, toConfigSnippet, exportProfiles, importProfiles,
  coerceProfileString, parseProfileInt,
} from './profiles.js'

export default function ProfilesPage() {
  const { session, busy, act, notify } = useApp()
  const { profiles, activeId, setActive, upsert, remove } = useProfiles()
  const cap = useConfigCapability()

  const [draft, setDraft] = React.useState(() => ({ ...blankProfile() }))
  const [editingId, setEditingId] = React.useState('')
  const [note, setNote] = React.useState('')
  const [name, setName] = React.useState('')
  const [confirmApply, setConfirmApply] = React.useState(null)
  const [confirmDelete, setConfirmDelete] = React.useState(null)
  const [lastResult, setLastResult] = React.useState(null)
  const [lastFailure, setLastFailure] = React.useState(null)
  const [snippet, setSnippet] = React.useState(null)
  const fileRef = React.useRef(null)
  const draftRef = React.useRef(draft)
  const inFlightRef = React.useRef(false)

  // 供异步反查完成时核对 CLIENT_ID 是否仍一致。
  React.useEffect(() => {
    draftRef.current = draft
  }, [draft])

  const set = (k) => (v) => setDraft((d) => ({ ...d, [k]: v }))

  function resetForm() {
    setDraft({ ...blankProfile() })
    setEditingId('')
    setName('')
    setNote('')
  }

  function startEdit(p) {
    const fields = {}
    for (const key of ['client_id', 'region_id', 'place_id', 'place_name', 'region_name']) {
      fields[key] = p[key]
    }
    setDraft({ ...blankProfile(), ...fields })
    setEditingId(p.id)
    setName(p.name || '')
    setNote(p.note || '')
  }

  function buildApplyParams(p) {
    const clientId = typeof p?.client_id === 'string' ? p.client_id.trim() : ''
    if (!clientId) return { ok: false, error: 'CLIENT_ID 不能为空' }

    const regionId = parseProfileInt(p?.region_id)
    if (regionId === null) return { ok: false, error: 'REGION_ID 必须是非负整数' }

    const placeId = parseProfileInt(p?.place_id)
    if (placeId === null) return { ok: false, error: 'PLACE_ID 必须是非负整数' }

    return {
      ok: true,
      params: {
        client_id: clientId,
        region_id: regionId,
        place_id: placeId,
        place_name: coerceProfileString(p?.place_name) ?? '',
        region_name: coerceProfileString(p?.region_name) ?? '',
      },
    }
  }

  async function saveProfile() {
    const clientId = typeof draft.client_id === 'string' ? draft.client_id.trim() : ''
    if (!clientId) {
      notify('error', 'CLIENT_ID 不能为空')
      return
    }
    const regionId = parseProfileInt(draft.region_id)
    if (regionId === null) {
      notify('error', 'REGION_ID 必须是非负整数')
      return
    }
    const placeId = parseProfileInt(draft.place_id)
    if (placeId === null) {
      notify('error', 'PLACE_ID 必须是非负整数')
      return
    }

    const saved = upsert({
      ...(editingId ? { id: editingId } : {}),
      name: name.trim() || `预设 ${profiles.length + 1}`,
      note: note.trim(),
      ...draft,
      client_id: clientId,
      region_id: regionId,
      place_id: placeId,
    })
    if (!saved) {
      notify('error', '预设数据非法，未保存')
      return
    }
    notify('success', editingId ? '预设已更新' : `预设「${saved.name}」已保存`)
    resetForm()
  }

  async function copySnippet(text, title = 'config.py 片段') {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(text)
      notify('success', 'config.py 片段已复制到剪贴板')
    } catch {
      notify('error', '复制失败，请手动复制下方片段')
      setSnippet({ title, text })
    }
  }

  // 把预设写进 config.py；后端返回值需先判定是否真的写盘。
  async function applyProfile(p) {
    if (inFlightRef.current) return
    inFlightRef.current = true
    try {
      const built = buildApplyParams(p)
      if (!built.ok) {
        notify('error', built.error)
        return
      }
      const params = built.params
      const out = await act(
        () => api.writeConfig({ ...params, write_file: true }),
        // 写盘热加载会使登录会话失效，refresh 默认 true 同步会话状态（沿用原行为）
        { refresh: true },
      )
      if (out === null) {
        setLastFailure({ at: Date.now(), profileName: p.name })
        return
      }

      const written = out?.result?.written === true
        ? true
        : out?.result?.written === false
          ? false
          : null
      const at = Date.now()
      setLastResult({ out, profileId: p.id, profileName: p.name, params, at, written })

      if (written === false) {
        notify('error', '后端返回未写入（written=false），未标记为生效')
        setLastFailure({ at, profileName: p.name })
      } else if (written === null) {
        notify('warning', '后端未确认写入（无 written 字段），未标记为生效')
        setLastFailure({ at, profileName: p.name })
      } else {
        setActive(p.id)
        setLastFailure(null)
        notify(
          'success',
          session?.logged_in
            ? `已应用「${p.name}」并写入 config.py（登录会话已失效，如需操作账号请重新扫码）`
            : `已应用预设「${p.name}」并写入 config.py`,
        )
      }
      await cap.probe()
    } catch (err) {
      notify('error', `应用预设失败：${err?.message || '未知错误'}`)
    } finally {
      inFlightRef.current = false
    }
  }

  // 从 config.py 反读当前值 -> 存成新预设（最省事的「建档」方式）
  async function captureCurrent() {
    if (inFlightRef.current) return
    inFlightRef.current = true
    try {
      const out = await act(() => api.getConfig(), { refresh: false })
      if (out === null) return
      const c = out.result
      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        notify('error', '后端未返回 config 内容，建档失败')
        return
      }

      const clientId = coerceProfileString(c.client_id)
      if (!clientId?.trim()) {
        notify('error', '后端 config 中 CLIENT_ID 为空，建档失败')
        return
      }
      const regionId = c.region_id === undefined ? 0 : parseProfileInt(c.region_id)
      const placeId = c.place_id === undefined ? 0 : parseProfileInt(c.place_id)
      if (regionId === null || placeId === null) {
        notify('error', '后端 config 数值字段异常，未建档')
        return
      }

      const saved = upsert({
        name: `来自 config.py ${new Date().toLocaleTimeString('zh-CN', { hour12: false })}`,
        note: `快照自 ${coerceProfileString(c.config_path) || 'config.py'}`,
        client_id: clientId.trim(),
        region_id: regionId,
        place_id: placeId,
        place_name: coerceProfileString(c.place_name) ?? '',
        region_name: coerceProfileString(c.region_name) ?? '',
      })
      if (!saved) {
        notify('error', '预设数据非法，未建档')
        return
      }
      notify('success', `已从 config.py 建档：「${saved.name}」`)
    } catch (err) {
      notify('error', `从 config.py 建档失败：${err?.message || '未知错误'}`)
    } finally {
      inFlightRef.current = false
    }
  }

  async function lookupAuthv1() {
    if (inFlightRef.current) return
    const kc = typeof draft.client_id === 'string' ? draft.client_id.trim() : ''
    if (!kc) {
      notify('error', '先填 CLIENT_ID（或完整 Keychip）')
      return
    }
    // 反查会把 CLIENT_ID/Keychip 发给后端：?api= 指向第三方时先确认目标
    if (API_QUERY_FOREIGN && !(await confirmForeignApi('Authv1 反查'))) return
    inFlightRef.current = true
    try {
      const out = await act(() => api.authv1(kc), { refresh: false })
      if (out === null) return
      const currentKc = typeof draftRef.current.client_id === 'string'
        ? draftRef.current.client_id.trim()
        : ''
      if (currentKc !== kc) {
        notify('warning', 'CLIENT_ID 已变更，已丢弃旧反查结果')
        return
      }
      const r = out.result
      if (!r || typeof r !== 'object' || Array.isArray(r)) {
        notify('error', '反查响应缺少 result，未回填')
        return
      }

      setDraft((d) => {
        const clientId = coerceProfileString(r.client_id)
        const placeName = coerceProfileString(r.place_name)
        const regionName = coerceProfileString(r.region_name)
        const regionId = r.region_id === undefined ? null : parseProfileInt(r.region_id)
        const placeId = r.place_id === undefined ? null : parseProfileInt(r.place_id)
        return {
          ...d,
          client_id: clientId ? clientId : d.client_id,
          region_id: regionId === null ? d.region_id : regionId,
          place_id: placeId === null ? d.place_id : placeId,
          place_name: placeName ? placeName : d.place_name,
          region_name: regionName ? regionName : d.region_name,
        }
      })
      notify('success', '已从 ALL.Net 认证服务器取回机台身份')
    } catch (err) {
      notify('error', `反查失败：${err?.message || '未知错误'}`)
    } finally {
      inFlightRef.current = false
    }
  }

  async function onImport(e) {
    if (inFlightRef.current) return
    const f = e.target.files?.[0]
    if (!f) return
    inFlightRef.current = true
    try {
      const result = await importProfiles(f)
      const imported = result?.profiles || []
      let droppedTotal = Number(result?.dropped) || 0
      if (!imported.length) {
        notify('error', droppedTotal > 0
          ? `文件里没有可导入的预设，已丢弃 ${droppedTotal} 个非法条目`
          : '文件里没有可导入的预设')
        return
      }
      let importedCount = 0
      for (const p of imported) {
        if (upsert(p)) importedCount += 1
        else droppedTotal += 1
      }
      if (droppedTotal > 0) {
        notify('warning', `已导入 ${importedCount} 个预设，丢弃 ${droppedTotal} 个非法条目`)
      } else {
        notify('success', `已导入 ${importedCount} 个预设`)
      }
    } catch (err) {
      notify('error', '导入失败：' + err.message)
    } finally {
      e.target.value = ''
      inFlightRef.current = false
    }
  }

  const derived = deriveKeychip(draft)
  const current = cap.current

  return (
    <Box>
      {/* ---- 当前生效值 ---- */}
      <Section
        title="config.py 当前生效值"
        subtitle={cap.supported ? current?.config_path : '后端未提供 config 读取能力'}
        right={
          <Stack direction="row" spacing={1} alignItems="center">
            <StatusChip ok={cap.supported}>
              {cap.supported ? '可读写' : '只读预设'}
            </StatusChip>
            {cap.supported && (
              <Chip
                size="small"
                variant="outlined"
                label="重新读取"
                onClick={cap.probe}
                disabled={busy}
              />
            )}
          </Stack>
        }
      >
        {!cap.checked ? (
          <Typography variant="caption" color="text.secondary">正在探测后端能力…</Typography>
        ) : cap.supported && current ? (
          <>
            <Grid container spacing={2}>
              {CONFIG_FIELDS.map((f) => (
                <Grid item xs={6} sm={4} key={f.key}>
                  <Typography variant="caption" color="text.secondary" display="block">
                    {f.label}
                  </Typography>
                  <Typography variant="body2" sx={{ fontFamily: f.key === 'client_id' ? 'Consolas, monospace' : undefined }}>
                    {String(current[f.key] ?? '') || '（空）'}
                  </Typography>
                </Grid>
              ))}
              <Grid item xs={6} sm={4} lg={3} xl={2}>
                <Typography variant="caption" color="text.secondary" display="block">KEYCHIP_ID（推导）</Typography>
                <Typography variant="body2" sx={{ fontFamily: 'Consolas, monospace' }}>
                  {current.keychip_id || '（空）'}
                </Typography>
              </Grid>
            </Grid>
            <Alert severity={current.config_exists ? 'success' : 'warning'} sx={{ mt: 1.5 }}>
              {current.config_exists
                ? 'config.py 已存在。写入前会自动备份为 config.py.bak，并做 ast 语法自检。'
                : 'config.py 还不存在 —— 首次写入会从 config.py.example 复制一份。'}
            </Alert>
          </>
        ) : (
          <Alert severity="info">
            当前后端不提供 config 读写（{cap.reason}）。
            预设功能仍可正常使用，点预设「应用」会给出 config.py 片段让你手动粘贴。
          </Alert>
        )}
      </Section>

      {/* ---- 预设列表 ---- */}
      <Section
        title="机台预设"
        subtitle={`共 ${profiles.length} 个 · 保存在浏览器本地，与后端解耦`}
        right={
          <Stack direction="row" spacing={1}>
            {cap.supported && (
              <Chip
                size="small"
                variant="outlined"
                label="从 config.py 建档"
                onClick={captureCurrent}
                disabled={busy}
              />
            )}
            <Chip
              size="small"
              variant="outlined"
              icon={<FileDownloadIcon />}
              label="导出"
              onClick={() => exportProfiles(profiles)}
              disabled={busy || !profiles.length}
            />
            <Chip
              size="small"
              variant="outlined"
              icon={<FileUploadIcon />}
              label="导入"
              onClick={() => fileRef.current?.click()}
              disabled={busy}
            />
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={onImport} />
          </Stack>
        }
      >
        {profiles.length === 0 ? (
          <Alert severity="info">
            还没有预设。在下面填好 6 个值、点「保存为预设」即可；
            也可以点右上角「从 config.py 建档」把当前配置直接存下来。
          </Alert>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>名称</TableCell>
                <TableCell>CLIENT_ID</TableCell>
                <TableCell>区域 / 店铺</TableCell>
                <TableCell>店铺名</TableCell>
                <TableCell>KEYCHIP</TableCell>
                <TableCell>备注</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {profiles.map((p) => {
                const isActive = p.id === activeId
                const applyParams = buildApplyParams(p)
                const applyTitle = !cap.checked
                  ? '正在探测后端能力'
                  : !cap.supported
                    ? '后端不支持写盘：查看 config.py 片段'
                    : applyParams.ok ? '应用并写入 config.py' : applyParams.error
                return (
                  <TableRow key={p.id} hover selected={isActive}>
                    <TableCell>
                      <Stack direction="row" spacing={0.5} alignItems="center">
                        <Typography variant="body2" sx={{ fontWeight: isActive ? 700 : 500 }}>
                          {p.name}
                        </Typography>
                        {isActive && <Chip size="small" color="success" variant="outlined" label="生效" />}
                      </Stack>
                    </TableCell>
                    <TableCell sx={{ fontFamily: 'Consolas, monospace', fontSize: 11.5 }}>
                      {p.client_id || '—'}
                    </TableCell>
                    <TableCell sx={{ fontSize: 11.5 }}>
                      {p.region_id} / {p.place_id}
                    </TableCell>
                    <TableCell sx={{ fontSize: 11.5 }}>{p.place_name || '—'}</TableCell>
                    <TableCell sx={{ fontFamily: 'Consolas, monospace', fontSize: 11 }}>
                      {deriveKeychip(p) || '—'}
                    </TableCell>
                    <TableCell sx={{ fontSize: 11, opacity: 0.7, maxWidth: 140 }}>
                      <Tooltip title={p.note || ''}>
                        <span>{p.note ? (p.note.length > 18 ? p.note.slice(0, 18) + '…' : p.note) : '—'}</span>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Tooltip title={applyTitle}>
                        <span>
                          <IconButton
                            size="small"
                            color="primary"
                            disabled={busy || !cap.checked}
                            onClick={() => {
                              const built = buildApplyParams(p)
                              if (!built.ok) {
                                notify('error', built.error)
                                return
                              }
                              if (!cap.supported) {
                                setSnippet({ title: p.name, text: toConfigSnippet(built.params) })
                                return
                              }
                              setConfirmApply(p)
                            }}
                          >
                            <PlayArrowIcon fontSize="small" />
                          </IconButton>
                        </span>
                      </Tooltip>
                      <Tooltip title="载入到表单编辑">
                        <IconButton size="small" onClick={() => startEdit(p)} disabled={busy}>
                          <SaveIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="删除">
                        <IconButton
                          size="small"
                          color="error"
                          onClick={() => setConfirmDelete(p)}
                          disabled={busy}
                        >
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </Section>

      {/* ---- 编辑表单 ---- */}
      <Section
        title={editingId ? '编辑预设' : '新建预设'}
        subtitle="config.py 第二节「机台与店铺标识」的 5 个直接值；KEYCHIP_ID 由前两个推导"
        right={
          <Stack direction="row" spacing={1}>
            {editingId && (
              <Chip
                size="small"
                variant="outlined"
                label="取消编辑"
                onClick={resetForm}
                disabled={busy}
              />
            )}
            <Button variant="contained" startIcon={<AddIcon />} onClick={saveProfile} disabled={busy}>
              {editingId ? '更新预设' : '保存为预设'}
            </Button>
          </Stack>
        }
      >
        <Grid container spacing={1.5}>
          <Grid item xs={12} sm={6}>
            <TextField2
              label="预设名称"
              value={name}
              onChange={setName}
              placeholder="例如：家中机台 / 店铺 A"
              hint="只是给你看的标签，不影响任何配置"
            />
          </Grid>
          <Grid item xs={12} sm={6}>
            <TextField2
              label="备注（可选）"
              value={note}
              onChange={setNote}
              placeholder="例如：Keychip 在 2026-10 换过"
            />
          </Grid>
          {CONFIG_FIELDS.map((f) => (
            <Grid item xs={12} sm={6} md={4} key={f.key}>
              {f.key === 'client_id' || f.key === 'place_name' || f.key === 'region_name' ? (
                <TextField2 label={f.label} value={draft[f.key]} onChange={set(f.key)} hint={f.hint} />
              ) : (
                <NumField label={f.label} value={draft[f.key]} onChange={set(f.key)} hint={f.hint} />
              )}
            </Grid>
          ))}
          <Grid item xs={12} sm={6} lg={4} xl={3}>
            <Typography variant="caption" color="text.secondary" display="block">KEYCHIP_ID（推导）</Typography>
            <Typography variant="body2" sx={{ fontFamily: 'Consolas, monospace' }}>
              {derived || '（填 CLIENT_ID 后自动推导）'}
            </Typography>
          </Grid>
        </Grid>

        <Stack useFlexGap direction="row" spacing={2} alignItems="center" sx={{ mt: 2, flexWrap: 'wrap', gap: 1 }}>
          <Button
            variant="outlined"
            startIcon={<TravelExploreIcon />}
            onClick={lookupAuthv1}
            disabled={busy || !(typeof draft.client_id === 'string' && draft.client_id.trim()) || !cap.supported}
          >
            从 ALL.Net 反查
          </Button>
          <Button
            variant="outlined"
            startIcon={<ContentCopyIcon />}
            onClick={() => {
              const built = buildApplyParams(draft)
              if (!built.ok) {
                notify('error', built.error === 'CLIENT_ID 不能为空'
                  ? '请先填写 CLIENT_ID，未复制片段'
                  : built.error)
                return
              }
              copySnippet(toConfigSnippet(built.params))
            }}
            disabled={busy}
          >
            复制 config.py 片段
          </Button>
          {!cap.supported && (
            <Typography variant="caption" color="text.secondary">
              后端不支持写盘时，用这个片段手动粘贴到 config.py
            </Typography>
          )}
        </Stack>
      </Section>

      {snippet && (
        <Section title={snippet.title}>
          <Typography
            component="pre"
            variant="body2"
            sx={{
              fontFamily: 'Consolas, monospace',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-all',
              m: 0,
            }}
          >
            {snippet.text}
          </Typography>
          <Stack direction="row" spacing={1} sx={{ mt: 1.5 }}>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentCopyIcon />}
              onClick={() => copySnippet(snippet.text, snippet.title)}
              disabled={busy}
            >
              复制
            </Button>
            <Button size="small" onClick={() => setSnippet(null)}>关闭</Button>
          </Stack>
        </Section>
      )}

      {lastResult && (() => {
        const currentProfile = profiles.find((p) => p.id === lastResult.profileId)
        const currentParams = currentProfile ? buildApplyParams(currentProfile) : null
        const missing = !currentProfile
        const modified = !!currentProfile
          && (!currentParams?.ok || JSON.stringify(currentParams.params) !== JSON.stringify(lastResult.params))
        const failedLater = !!lastFailure && lastFailure.at > lastResult.at
        const stale = missing || modified || failedLater
        const staleMessage = failedLater
          ? '最近一次应用失败，以下为历史结果'
          : missing
            ? '预设已被修改或删除，以下为历史结果'
            : modified
              ? '参数已变更，以下为历史结果'
              : ''
        const time = new Date(lastResult.at).toLocaleTimeString('zh-CN')
        const params = lastResult.params
        return (
          <Section title="上次应用结果">
            <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 1 }}>
              {`预设「${lastResult.profileName}」· ${time} · CLIENT_ID ${params.client_id} / REGION_ID ${params.region_id} / PLACE_ID ${params.place_id}`}
            </Typography>
            {stale && <Alert severity="warning" sx={{ mb: 1 }}>{staleMessage}</Alert>}
            {lastResult.written === false && (
              <Alert severity="error" sx={{ mb: 1 }}>
                后端返回 written=false，未真正写入
              </Alert>
            )}
            <JsonBox data={lastResult.out?.result ?? { note: '后端未返回 result 字段' }} />
          </Section>
        )
      })()}

      {/* ---- 确认对话框 ---- */}
      <DangerConfirm
        open={!!confirmApply}
        title="应用预设并写入 config.py？"
        body={confirmApply ? (() => {
          const built = buildApplyParams(confirmApply)
          const params = built.ok ? built.params : confirmApply
          return {
            main: `将把预设「${confirmApply.name}」写入 Astral/config.py：`,
            rows: [
              ['CLIENT_ID', params.client_id],
              ['REGION_ID', params.region_id],
              ['PLACE_ID', params.place_id],
              ['PLACE_NAME', params.place_name || '（空）'],
              ['REGION_NAME', params.region_name || '（空）'],
              ['KEYCHIP_ID', deriveKeychip(params) + '（推导）'],
            ],
            detail: '写入前自动备份 config.py.bak 并做 ast 语法自检；写入后 api 模块热加载立即生效。若当前已登录账号，会话会因环境变更而失效，需重新扫码。',
          }
        })() : ''}
        confirmWord="确认写入"
        busy={busy}
        onCancel={() => setConfirmApply(null)}
        onOk={async () => {
          const p = confirmApply
          setConfirmApply(null)
          if (p) await applyProfile(p)
        }}
      />

      <DangerConfirm
        open={!!confirmDelete}
        title="删除预设？"
        body={confirmDelete ? {
          main: `将删除预设「${confirmDelete.name}」。`,
          rows: [
            ['CLIENT_ID', confirmDelete.client_id],
            ['店铺', confirmDelete.place_name || '—'],
          ],
          detail: '这只影响浏览器本地存档，不会改动 config.py。',
        } : ''}
        busy={busy}
        onCancel={() => setConfirmDelete(null)}
        onOk={() => {
          const p = confirmDelete
          setConfirmDelete(null)
          remove(p.id)
          notify('success', `已删除「${p.name}」`)
        }}
      />
    </Box>
  )
}
