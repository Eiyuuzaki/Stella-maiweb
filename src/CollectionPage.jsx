// 收藏品。和解锁歌曲使用同一个 userItemList，但类别不同。
import React from 'react'
import { Alert, Button, MenuItem, Stack, TextField } from '@mui/material'
import { DangerConfirm, JsonBox, NumField, Section, StatusChip } from './components.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { useApp } from './store.jsx'
import { useMountedRef } from './useMountedRef.js'

const KINDS = [
  [1, '姓名框'],
  [2, '称号'],
  [3, '头像'],
  [10, '搭档'],
  [11, '背景板'],
  [12, '功能票道具'],
]

function ownedItems(snapshot) {
  const raw = snapshot?.userItemList
  const rows = raw?.userItemList || raw || []
  return (Array.isArray(rows) ? rows : []).filter((item) => (
    KINDS.some(([kind]) => kind === Number(item.itemKind)) && Number(item.stock) > 0
  ))
}

function allItems(snapshot) {
  const raw = snapshot?.userItemList
  const rows = raw?.userItemList || raw || []
  return Array.isArray(rows) ? rows.filter((item) => KINDS.some(([kind]) => kind === Number(item.itemKind))) : []
}

export default function CollectionPage() {
  const { session, act, busy, notify, setPage } = useApp()
  const [kind, setKind] = React.useState(3)
  const [itemId, setItemId] = React.useState('')
  const [items, setItems] = React.useState([])
  const [allRows, setAllRows] = React.useState([])
  const [result, setResult] = React.useState(null)
  const [confirm, setConfirm] = React.useState(null)
  // MF-08：基线未成功读取前，阻断预检和写入。
  const [baselineReady, setBaselineReady] = React.useState(false)
  const [baselineError, setBaselineError] = React.useState(false)
  // SF-25：用序号丢弃过期的基线响应；sessionRef 用于账号一致性校验。
  const reloadSeqRef = React.useRef(0)
  const submitSeqRef = React.useRef(0)
  const sessionRef = React.useRef(session)
  React.useEffect(() => { sessionRef.current = session }, [session])
  const mountedRef = useMountedRef()
  // 卸载时作废在途 reload/submit 的落地
  React.useEffect(() => () => {
    reloadSeqRef.current += 1
    submitSeqRef.current += 1
  }, [])
  const loggedIn = !!session?.logged_in

  async function reload() {
    const requestUserId = session?.user_id
    const seq = ++reloadSeqRef.current
    setBaselineReady(false)
    setBaselineError(false)
    if (!loggedIn) return
    const out = await act(() => api.snapshot(), { refresh: false })
    if (seq !== reloadSeqRef.current || requestUserId !== sessionRef.current?.user_id) return
    if (out?.result?.nodes) {
      setItems(ownedItems(out.result.nodes))
      setAllRows(allItems(out.result.nodes))
      setBaselineReady(true)
      setBaselineError(false)
    } else {
      setBaselineReady(false)
      setBaselineError(true)
    }
  }

  // SF-24：账号变化或登出时清空旧账号数据；新账号登录后自动读取新基线。
  React.useEffect(() => {
    ++reloadSeqRef.current
    setItems([])
    setAllRows([])
    setResult(null)
    setConfirm(null)
    setBaselineReady(false)
    setBaselineError(false)
    if (loggedIn) reload()
  }, [session?.user_id, loggedIn])

  async function submit(send, binding) {
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
    // MF-08 / SF-26：提交入口再次校验登录、账号绑定及基线状态。
    if (!sessionRef.current?.logged_in || binding?.user_id !== sessionRef.current?.user_id) {
      notify('error', '登录状态或账号已变化，请重新操作')
      return
    }
    if (!baselineReady) {
      notify('error', '收藏品基线尚未加载成功，请重试')
      return
    }
    const id = Number(binding.itemId)
    const submitKind = Number(binding.kind)
    if (!id) return notify('error', '先填写收藏品编号')
    const requestUserId = binding.user_id
    const submitSeq = ++submitSeqRef.current
    // isNew 判断要用全量列表（含 stock=0 的伪删除行）——
    // 只看已拥有的会导致伪删除后再发放时误发新增，服务端对重复主键会 500
    const exists = allRows.some((item) => Number(item.itemKind) === submitKind && Number(item.itemId) === id)
    const stock = binding.action === 'remove' ? 0 : 1
    const zeroJudge = { CriticalPerfect: 0, Perfect: 0, Great: 0, Good: 0, Miss: 0 }
    const out = await act(() => api.upsert({
      // DEFERRED：待后端确认组包语义（零分明细是否落行、是否覆盖 music_id=1）；占位 play 保持全零，不改变行为。
      play: {
        music_id: 1, music_level: 0,
        achievement: 0, deluxscore: 0,
        combo_status: 0, sync_status: 0,
        max_combo: 0, total_combo: 0, max_sync: 0, total_sync: 0,
        judge_counts: { tap: zeroJudge, hold: zeroJudge, slide: zeroJudge, touch: zeroJudge, break: zeroJudge },
      },
      extra_data: {
        userItemList: [{ itemKind: submitKind, itemId: id, stock, isValid: true }],
        isNewItemList: exists ? '0' : '1',
      },
      confirm: send,
      verify_landing: false,
    }), { successText: send ? '收藏品请求已发送' : '预检完成' })
    // SF-25：旧序号的结果不写入当前屏幕；但 send 已在服务端成功时必须刷新基线，
    // 不能因被更新的提交 supersede 就跳过 reload（基线会停留在旧状态）
    if (!mountedRef.current || requestUserId !== sessionRef.current?.user_id) return
    if (out && submitSeq === submitSeqRef.current) setResult(out)
    if (send && out) await reload()
  }

  const filtered = items.filter((item) => Number(item.itemKind) === kind)

  function openConfirm(action) {
    // SF-26：确认弹窗绑定打开时的账号、类别和编号快照。
    setConfirm({ action, user_id: session?.user_id, kind, itemId })
  }

  function confirmAction() {
    const binding = confirm
    if (!binding) return
    if (
      !sessionRef.current?.logged_in
      || sessionRef.current?.user_id !== binding.user_id
      || binding.kind !== kind
      || String(binding.itemId) !== String(itemId)
    ) {
      setConfirm(null)
      notify('error', '确认信息已变化，请重新操作')
      return
    }
    setConfirm(null)
    submit(true, binding)
  }

  return (
    <Stack spacing={2}>
      {!loggedIn && (
        <Alert
          severity="info"
          action={(
            <Button color="inherit" size="small" variant="outlined" onClick={() => setPage('login')}>
              去登录
            </Button>
          )}
        >
          <div>未登录 —— 以下为收藏品的只读预览，登录后才能执行操作</div>
          <div>向 userItemList 写入收藏品（称号 / 头像 / 搭档 / 背景板等）。登录后才能读取已有列表和执行发放 / 伪删除。</div>
        </Alert>
      )}
      {loggedIn && !baselineReady && !baselineError && (
        <Alert severity="info">收藏品基线加载中，加载成功前不能预检或发放。</Alert>
      )}
      {baselineError && (
        <Alert
          severity="error"
          action={<Button color="inherit" size="small" onClick={reload}>重试</Button>}
        >
          收藏品基线加载失败，请重试后再操作。
        </Alert>
      )}
      <Section title="已有收藏品" subtitle={`${filtered.length} 条，不展开全部编号`} right={<StatusChip ok={loggedIn}>{loggedIn ? '已登录' : '未登录'}</StatusChip>}>
        <TextField select size="small" label="类别" value={kind} onChange={(event) => setKind(Number(event.target.value))} sx={{ minWidth: 180 }}>
          {KINDS.map(([value, label]) => <MenuItem key={value} value={value}>{`${label} (${value})`}</MenuItem>)}
        </TextField>
        {itemId && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {filtered.some((item) => String(item.itemId) === String(itemId))
              ? `编号 ${itemId} 已拥有`
              : `编号 ${itemId} 未找到`}
          </Alert>
        )}
      </Section>
      <Section title="发放或伪删除">
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
          <NumField label="收藏品编号" value={itemId} onChange={setItemId} sx={{ maxWidth: 220 }} />
          <Button variant="outlined" disabled={!loggedIn || busy || !baselineReady} onClick={() => submit(false, { action: 'grant', user_id: session?.user_id, kind, itemId })}>预检</Button>
          <Button variant="contained" disabled={!loggedIn || busy || !baselineReady} onClick={() => openConfirm('grant')}>发放</Button>
          <Button color="warning" disabled={!loggedIn || busy || !baselineReady} onClick={() => openConfirm('remove')}>stock 改为 0</Button>
        </Stack>
        {result && <JsonBox data={result.result} maxHeight={320} />}
      </Section>
      <DangerConfirm
        open={!!confirm}
        title={confirm?.action === 'remove' ? '确认把 stock 改为 0？' : '确认发放收藏品？'}
        body={{
          main: '此操作会发送真实结算包。',
          rows: [
            ['账号 user_id', confirm?.user_id ?? '—'],
            ['类别', confirm?.kind ?? '—'],
            ['编号', confirm?.itemId || '—'],
            ['stock', confirm?.action === 'remove' ? 0 : 1],
          ],
        }}
        busy={busy}
        onCancel={() => setConfirm(null)}
        onOk={confirmAction}
      />
    </Stack>
  )
}
