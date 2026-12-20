// 功能票页 —— 对应 buy_ticket.py / use_ticket.py。
// 重点是把 ChargeGuard 的安全闸门状态显式展示出来。
import React from 'react'
import {
  Alert, Box, Button, Chip, Stack, Tooltip, Typography,
  Table, TableBody, TableCell, TableHead, TableRow,
} from '@mui/material'
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber'
import RemoveCircleIcon from '@mui/icons-material/RemoveCircle'
import RefreshIcon from '@mui/icons-material/Refresh'
import { useApp } from './store.jsx'
import { api, API_QUERY_FOREIGN, confirmForeignApi } from './api.js'
import { Section, JsonBox, DangerConfirm, StatusChip } from './components.jsx'
import { NeedLogin } from './UpsertPage.jsx'
import { useMountedRef } from './useMountedRef.js'

const TICKETS = [
  { id: 2, name: '2倍チケット', credit: 1 },
  { id: 3, name: '3倍チケット', credit: 2 },
  { id: 4, name: '4倍チケット', credit: 3 },
  { id: 5, name: '5倍チケット', credit: 4 },
  { id: 6, name: '6倍チケット', credit: 5 },
]

export default function ChargePage() {
  const { session, busy, act, notify } = useApp()
  const [charges, setCharges] = React.useState(null)
  const [loadState, setLoadState] = React.useState('loading')
  const [guard, setGuard] = React.useState(null)
  const [chargeId, setChargeId] = React.useState(5)
  const [ticketId, setTicketId] = React.useState('')
  const [confirmBuy, setConfirmBuy] = React.useState(false)
  const [confirmUse, setConfirmUse] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [buyBinding, setBuyBinding] = React.useState(null)
  const [useBinding, setUseBinding] = React.useState(null)
  const requestSeq = React.useRef(0)
  const mountedRef = useMountedRef()
  const currentUserId = React.useRef(session?.logged_in ? session?.user_id : null)
  const [allowRepeat, setAllowRepeat] = React.useState(false)

  // 数据按账号归属渲染：切换账号后 effect 清理前的一帧也不展示旧账号票券
  const chargesOwnerOk = charges?.__owner === (session?.logged_in ? session?.user_id : null)
  const held = chargesOwnerOk ? (charges?.held || []) : []
  const readOnly = !session?.logged_in

  // SF-24：账号切换/登出立即清理旧账号页面状态，并为新账号自动刷新。
  React.useEffect(() => {
    currentUserId.current = session?.logged_in ? session?.user_id : null
    requestSeq.current += 1
    setCharges(null)
    setGuard(null)
    setResult(null)
    setConfirmBuy(false)
    setConfirmUse(false)
    setBuyBinding(null)
    setUseBinding(null)
    setTicketId('')
    setLoadState(session?.logged_in ? 'loading' : 'idle')
    if (session?.logged_in) refresh()
    return () => {
      // 无条件作废在途请求（refresh 内部还会再递增序号，条件判断会漏失效）
      requestSeq.current += 1
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user_id, session?.logged_in])

  // SF-25：每次刷新以递增序号标记请求，只有最新且账号仍匹配的响应可落地。
  async function refresh() {
    const requestUserId = session?.logged_in ? session?.user_id : null
    if (requestUserId == null) return null
    const seq = ++requestSeq.current
    setLoadState('loading')
    const out = await act(() => api.chargeList(), { refresh: false })
    if (!mountedRef.current || seq !== requestSeq.current || currentUserId.current !== requestUserId) return null
    if (out) {
      setCharges(out.result ? { ...out.result, __owner: requestUserId } : null)
      setGuard(out.result?.guard || null)
      setLoadState('ready')
      return out
    }
    setCharges(null)
    setGuard(null)
    setLoadState('error')
    return null
  }

  function loginStillMatches(userId) {
    return Boolean(session?.logged_in && session?.user_id === userId)
  }

  // SF-26：预检入口也复核登录状态；SF-25：结果仅写回当前账号，随后共用守卫刷新。
  async function buy(send, binding = null) {
    if (!session?.logged_in) {
      notify('error', '请先登录后再操作。')
      return
    }
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
    const userId = binding?.user_id ?? session?.user_id
    const targetChargeId = binding?.chargeId ?? Number(chargeId)
    if (!loginStillMatches(userId)) return
    const out = await act(
      () => api.chargeBuy({ charge_id: Number(targetChargeId), confirm: send, allow_repeat: Boolean(binding?.allowRepeat ?? allowRepeat) }),
      { successText: send ? '已购买' : '预检完成：未发包' },
    )
    if (!mountedRef.current) return
    if (out && currentUserId.current === userId && loginStillMatches(userId)) setResult(out)
    // SF-25：账号已变化时不以旧闭包发起 refresh，避免作废新账号在途请求的序号。
    // act 失败（守卫拒绝/网络错误）时不自动刷新，避免二次失败覆盖既有状态。
    if (out && currentUserId.current === userId) await refresh()
  }

  // SF-26：预检入口也复核登录状态；确认操作始终使用打开确认时绑定的票券参数。
  async function use_(send, binding = null) {
    if (!session?.logged_in) {
      notify('error', '请先登录后再操作。')
      return
    }
    // 预检不经 DangerConfirm：?api= 指向第三方时先确认目标
    if (!send && API_QUERY_FOREIGN && !(await confirmForeignApi('预检（不发包）'))) return
    const userId = binding?.user_id ?? session?.user_id
    const targetTicketId = binding?.ticketId ?? ticketId
    const targetChargeId = binding?.chargeId ?? (targetTicketId === '' ? held[0]?.chargeId : Number(targetTicketId))
    if (!loginStillMatches(userId)) return
    // 空 ticketId 时发送确认绑定的 chargeId，使提交载荷与确认目标一致（不依赖服务端自动选票）
    const payloadTicketId = targetTicketId === '' ? (targetChargeId ?? null) : Number(targetTicketId)
    if (payloadTicketId == null) {
      notify('error', '没有可消耗的功能票')
      return
    }
    const out = await act(
      () => api.chargeUse({ ticket_id: payloadTicketId, confirm: send }),
      { successText: send ? '已消耗' : '预检完成：未发包' },
    )
    if (!mountedRef.current) return
    if (out && currentUserId.current === userId && loginStillMatches(userId)) setResult(out)
    // SF-25：账号已变化时不以旧闭包发起 refresh，避免作废新账号在途请求的序号。
    if (out && currentUserId.current === userId) await refresh()
  }

  function openBuyConfirm() {
    if (!session?.logged_in) {
      notify('error', '请先登录后再操作。')
      return
    }
    setBuyBinding({ user_id: session?.user_id, chargeId: Number(chargeId), allowRepeat: Boolean(allowRepeat) })
    setConfirmBuy(true)
  }

  function openUseConfirm() {
    if (!session?.logged_in) {
      notify('error', '请先登录后再操作。')
      return
    }
    if (ticketId === '' && held.length === 0) {
      notify('error', '没有可消耗的功能票')
      return
    }
    const targetChargeId = ticketId === '' ? held[0]?.chargeId : Number(ticketId)
    setUseBinding({ user_id: session?.user_id, ticketId, chargeId: targetChargeId })
    setConfirmUse(true)
  }

  // SF-26：确认时复核登录、账号及当前选择，失配即关闭并提示。
  async function confirmBuyAction() {
    const binding = buyBinding
    setConfirmBuy(false)
    if (!binding || !session?.logged_in || session?.user_id !== binding.user_id ||
      Number(chargeId) !== Number(binding.chargeId) ||
      Boolean(allowRepeat) !== Boolean(binding.allowRepeat)) {
      notify('error', '账号或所选票券已变化，请重新确认。')
      return
    }
    await buy(true, binding)
  }

  // SF-26：空 ticketId 绑定打开确认时的第一张持有票，确认时重新核对其目标。
  async function confirmUseAction() {
    const binding = useBinding
    setConfirmUse(false)
    const currentTarget = ticketId === '' ? held[0]?.chargeId : Number(ticketId)
    if (!binding || !session?.logged_in || session?.user_id !== binding.user_id ||
      ticketId !== binding.ticketId || Number(currentTarget) !== Number(binding.chargeId)) {
      notify('error', '账号或所选票券已变化，请重新确认。')
      return
    }
    await use_(true, binding)
  }

  const purchased = guard?.purchased || []
  // 闸门口径取严：本进程买过任意 chargeId 即视为不允许再买（后端按 id 还是全局未确认，取防封号的严口径）
  const hasPurchased = purchased.length > 0
  const age = Number(guard?.last_read_age)
  const freshReady = Boolean(guard?.has_fresh_read && loadState === 'ready')
  const gateSeverity = freshReady && held.length === 0 && !hasPurchased ? 'success' : 'warning'

  // chargeId 不在上列票种中 = 自定义输入（描边变主色提示）
  const customCharge = chargeId !== '' && !TICKETS.some((t) => t.id === Number(chargeId))

  return (
    <Box>
      <NeedLogin
        title="功能票管理"
        desc="购买 / 消耗 2x·3x·5x 等功能票。买票走 UpsertUserChargelogApi（带 ChargeGuard 闸门：已持票时拒绝购买，防止封号）；用票是把 userChargeList 里目标票 stock - 1，服务端即认为这张票被这一局用掉。"
      />
      {/* ---- 当前票券 + 闸门状态 ---- */}
      <Section
        title="当前票券"
        subtitle="GetUserChargeApi"
        right={
          <Stack direction="row" spacing={1}>
            <StatusChip ok={loadState === 'ready' ? held.length === 0 : loadState === 'error' ? false : undefined}>
              {loadState === 'idle' ? '未登录' : loadState === 'loading' ? '加载中…' : loadState === 'error' ? '加载失败' : held.length ? `持有 ${held.length} 张` : '未持票'}
            </StatusChip>
            <Button size="small" startIcon={<RefreshIcon />} onClick={refresh} disabled={busy || readOnly}>刷新</Button>
          </Stack>
        }
      >
        {/* ★ Box 承担 overflow-x auto：窄屏下表格横向滚动而不是被裁剪 */}
        <Box sx={{ overflowX: 'auto' }}>
        <Table size="small">
          <TableHead>
            <TableRow>
              <TableCell>chargeId</TableCell>
              <TableCell>票种</TableCell>
              <TableCell align="right">creditNum</TableCell>
              <TableCell align="right">stock</TableCell>
              <TableCell>purchaseDate</TableCell>
              <TableCell>validDate</TableCell>
            </TableRow>
          </TableHead>
          <TableBody>
            {loadState === 'idle' && (
              <TableRow><TableCell colSpan={6} sx={{ color: 'text.secondary' }}>登录后查看票券状态。</TableCell></TableRow>
            )}
            {loadState === 'loading' && charges === null && (
              <TableRow><TableCell colSpan={6} sx={{ color: 'text.secondary' }}>加载中…</TableCell></TableRow>
            )}
            {loadState === 'error' && (
              <TableRow><TableCell colSpan={6}>
                <Stack direction="row" spacing={1} alignItems="center">
                  <span>加载失败</span>
                  <Button size="small" onClick={refresh} disabled={busy || readOnly}>重试</Button>
                </Stack>
              </TableCell></TableRow>
            )}
            {loadState === 'ready' && (charges?.list || []).length === 0 && (
              <TableRow><TableCell colSpan={6} sx={{ color: 'text.secondary' }}>
                （暂无票券记录）
              </TableCell></TableRow>
            )}
            {chargesOwnerOk && charges !== null && (charges?.list || []).map((c) => (
              <TableRow key={c.chargeId} selected={Number(c.stock) > 0}>
                <TableCell sx={{ fontFamily: 'monospace' }}>{c.chargeId}</TableCell>
                <TableCell>{TICKETS.find((t) => t.id === c.chargeId)?.name || '—'}</TableCell>
                <TableCell align="right">{TICKETS.find((t) => t.id === c.chargeId)?.credit ?? '—'}</TableCell>
                <TableCell align="right">
                  {Number(c.stock) > 0
                    ? <Chip size="small" color="success" variant="outlined" label={`${c.stock} ★`} />
                    : <span style={{ opacity: 0.6 }}>{c.stock}</span>}
                </TableCell>
                <TableCell sx={{ opacity: 0.75 }}>{c.purchaseDate || '—'}</TableCell>
                <TableCell sx={{ opacity: 0.75 }}>{c.validDate || '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        </Box>

        {held.length > 0 && (
          <Alert severity="info" sx={{ mt: 1.5 }}>
            <Typography sx={{ fontWeight: 600, fontSize: 15 }}>
              当前持有 {held.length} 张功能票：{held.map((c) => {
                const t = TICKETS.find((x) => x.id === Number(c.chargeId))
                return `${t ? t.name : 'chargeId ' + c.chargeId}（到 ${c.validDate || '—'}）`
              }).join('、')}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              真机是「买完立刻被这一局用掉」，所以服务端正常状态 stock 恒为 0。
              持票期间再买会被 ChargeGuard 拦下（<strong>不发包</strong>）—— 先把它用掉再说。
            </Typography>
          </Alert>
        )}

        {guard && (
          <Alert severity={gateSeverity} sx={{ mt: 1.5 }}>
            ChargeGuard：{loadState !== 'ready'
              ? '票券状态未知，暂不能判断购买闸门。'
              : !guard.has_fresh_read
                ? '尚未查询过票券 —— 此时购买会被 ChargelogGuardError 拒绝（未发包）。点「刷新」即可登记。'
                : held.length > 0
                  ? '账号当前已持有功能票，闸门不允许购买。'
                  : hasPurchased
                    ? `本进程已购买过（chargeId ${purchased.join(', ')}），闸门不允许再次购买。`
                    : `已登记「刚查过票券」（${Number.isFinite(age) ? age.toFixed(0) : '—'} 秒前，新鲜度窗口 ${guard.fresh_sec} 秒）—— 允许购买`}
            {purchased.length > 0 && (
              <> · 本进程已买过：{purchased.join(', ')}（同账号同进程只允许买一次；票已在机台用掉时，勾选下方「允许重复购买」可再买）</>
            )}
          </Alert>
        )}
      </Section>

      {/* ---- 买票 ---- */}
      <Section
        title="购买功能票"
        subtitle="UpsertUserChargelogApi（不可撤销）"
      >
        {/* ★ 选中态由胶囊承载；输入框是与胶囊同规格的 32px 空心胶囊 ——
              列表外的值描边变主色，一眼可辨「自定义」 */}
        <Stack useFlexGap direction="row" spacing={1} alignItems="center" flexWrap="wrap" sx={{ gap: 1, rowGap: 1.5 }}>
          {TICKETS.map((t) => (
            <Chip
              key={t.id}
              label={`${t.id} · ${t.name}`}
              color={Number(chargeId) === t.id ? 'primary' : 'default'}
              variant={Number(chargeId) === t.id ? 'filled' : 'outlined'}
              onClick={() => setChargeId(t.id)}
            />
          ))}
          <Tooltip title="手动输入任意 chargeId —— 上列票种之外时用">
            <Box
              component="input"
              value={chargeId === '' ? '' : String(chargeId)}
              onChange={(e) => {
                const v = e.target.value.trim()
                setChargeId(v === '' ? '' : Math.max(0, Math.floor(Number(v) || 0)))
              }}
              inputMode="numeric"
              placeholder="chargeId"
              aria-label="chargeId"
              sx={{
                width: 88, height: 24, px: 1, borderRadius: '9999px',
                border: '1px solid',
                borderColor: customCharge ? 'primary.main' : 'outlineVariant',
                bgcolor: 'transparent', color: 'onSurface',
                font: 'inherit', fontSize: 12.5, textAlign: 'center',
                outline: 'none', minWidth: 0, flexShrink: 0,
                '&:focus': { borderColor: 'primary.main' },
                '&::placeholder': { color: 'text.disabled' },
                // 隐藏 number spinner（上下箭头会破坏 24px 胶囊）
                '&[type=number]::-webkit-inner-spin-button': { display: 'none' },
                '&[type=number]::-webkit-outer-spin-button': { display: 'none' },
                MozAppearance: 'textfield',
              }}
            />
          </Tooltip>
        </Stack>

        <Box sx={{ mt: 2 }}>
          <Tooltip title="同一后端进程里买过同一种票时，本地 ChargeGuard 会拦住第二次（不发包）。票已在机台消耗、账上没有持票时打开它即可再买；真正的重复购买风险仍由服务端持票检查兜底。">
            <Chip
              size="small"
              label={`允许重复购买：${allowRepeat ? '开' : '关'}`}
              color={allowRepeat ? 'primary' : 'default'}
              variant={allowRepeat ? 'filled' : 'outlined'}
              onClick={() => setAllowRepeat((v) => !v)}
            />
          </Tooltip>
        </Box>
        <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ConfirmationNumberIcon />}
            disabled={busy || readOnly || held.length > 0}
            onClick={() => buy(false)}>
            预检（不发包）
          </Button>
          <Button variant="contained" color="error" startIcon={<ConfirmationNumberIcon />}
            disabled={busy || readOnly || held.length > 0 || loadState !== 'ready'}
            onClick={openBuyConfirm}>
            真实购买
          </Button>
        </Stack>
      </Section>

      {/* ---- 用票 ---- */}
      <Section
        title="消耗功能票"
        subtitle="UpsertUserAll：目标票 stock - 1"
      >
        <Alert severity="info" sx={{ mb: 2 }}>
          GetUserChargeApi 与 UpsertUserAllApi 里的 userChargeList 格式完全相同，
          所以把该节点里目标票的 stock 减 1，再让 playlog 带上 useTicketId / playCredit，
          服务端就认为这张票被这一局用掉了。playCredit = 投币数(1) + creditNum。
        </Alert>

        {loadState === 'idle' ? (
          <Alert severity="info">登录后才能查看和消耗功能票。</Alert>
        ) : loadState === 'loading' && charges === null ? (
          <Alert severity="info">功能票加载中…</Alert>
        ) : loadState === 'error' ? (
          <Alert severity="warning">
            加载失败，暂不能判断是否有可消耗的功能票。
            <Button size="small" onClick={refresh} disabled={busy || readOnly}>重试</Button>
          </Alert>
        ) : held.length === 0 ? (
          <Alert severity="warning">账号当前没有持有任何功能票，没有可消耗的东西。想买票请用上面「购买功能票」。</Alert>
        ) : (
          <>
            <Stack useFlexGap direction="row" spacing={0.5} sx={{ mb: 2, flexWrap: 'wrap', gap: 0.5 }}>
              <Chip
                size="small"
                label="第一张持有的"
                color={ticketId === '' ? 'primary' : 'default'}
                variant={ticketId === '' ? 'filled' : 'outlined'}
                onClick={() => setTicketId('')}
              />
              {held.map((c) => (
                <Chip
                  key={c.chargeId}
                  size="small"
                  label={`chargeId ${c.chargeId} · stock ${c.stock}` +
                    (c.validDate ? ` · 至 ${String(c.validDate).slice(0, 10)}` : '')}
                  color={Number(ticketId) === Number(c.chargeId) ? 'primary' : 'default'}
                  variant={Number(ticketId) === Number(c.chargeId) ? 'filled' : 'outlined'}
                  onClick={() => setTicketId(String(c.chargeId))}
                />
              ))}
            </Stack>
            <Stack direction="row" spacing={2}>
              <Button variant="outlined" startIcon={<RemoveCircleIcon />} disabled={busy || readOnly}
                onClick={() => use_(false)}>
                预检（不发包）
              </Button>
              <Button variant="contained" color="error" startIcon={<RemoveCircleIcon />} disabled={busy || readOnly || loadState !== 'ready'}
                onClick={openUseConfirm}>
                真实消耗
              </Button>
            </Stack>
          </>
        )}
      </Section>

      {result && (
        <Section title="上次结果">
          <JsonBox data={result.result} maxHeight={360} />
        </Section>
      )}

      {/* SF-26：买票确认使用快照绑定；SF-25：确认回调执行后 refresh 仍走同一守卫。 */}
      <DangerConfirm
        open={confirmBuy}
        title="确认真实购买功能票？"
        body={{
          main: '即将购买一张功能票：',
          rows: [
            ['chargeId', buyBinding?.chargeId ?? chargeId],
            ['票种', TICKETS.find((t) => t.id === Number(buyBinding?.chargeId ?? chargeId))?.name || '—'],
            ['user_id', buyBinding?.user_id ?? session?.user_id ?? '—'],
            ['允许重复购买', (buyBinding?.allowRepeat ?? allowRepeat) ? '开（仅放开进程内闸门）' : '关'],
          ],
          detail: '会写入一条购买记录。真机是「买完立刻被这一局用掉」，账号已持票时服务端视为重复购买，有封号风险。',
        }}
        confirmWord="确认购买"
        busy={busy}
        onCancel={() => setConfirmBuy(false)}
        onOk={confirmBuyAction}
      />

      {/* SF-26：用票确认绑定 user_id、ticketId 与目标 chargeId。 */}
      <DangerConfirm
        open={confirmUse}
        title="确认真实消耗功能票？"
        body={{
          main: '即将消耗一张功能票（相当于用这张票打了一局）：',
          rows: [
            ['chargeId', useBinding?.chargeId ?? (ticketId === '' ? '（第一张持有的）' : ticketId)],
            ['user_id', useBinding?.user_id ?? session?.user_id ?? '—'],
          ],
          detail: '消耗方式是把 userChargeList 里该票的 stock 减 1，同时 playlog 带上 useTicketId —— 服务端即认为这张票被本局用掉。',
        }}
        confirmWord="确认消耗"
        busy={busy}
        onCancel={() => setConfirmUse(false)}
        onOk={confirmUseAction}
      />
    </Box>
  )
}
