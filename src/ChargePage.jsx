// 功能票页 —— 对应 buy_ticket.py / use_ticket.py。
// 重点是把 ChargeGuard 的安全闸门状态显式展示出来。
import React from 'react'
import {
  Alert, Box, Button, Chip, Stack, Tooltip, Typography,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow,
} from '@mui/material'
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber'
import RemoveCircleIcon from '@mui/icons-material/RemoveCircle'
import RefreshIcon from '@mui/icons-material/Refresh'
import { useApp } from './store.jsx'
import { api } from './api.js'
import { Section, JsonBox, DangerConfirm, StatusChip, Toggle } from './components.jsx'
import { NeedLogin } from './components.jsx'

const TICKETS = [
  { id: 2, name: '2倍チケット', credit: 1 },
  { id: 3, name: '3倍チケット', credit: 2 },
  { id: 4, name: '4倍チケット', credit: 3 },
  { id: 5, name: '5倍チケット', credit: 4 },
  { id: 6, name: '6倍チケット', credit: 5 },
]

export default function ChargePage() {
  const { session, busy, act } = useApp()
  const [charges, setCharges] = React.useState(null)
  const [guard, setGuard] = React.useState(null)
  const [chargeId, setChargeId] = React.useState(5)
  const [ticketId, setTicketId] = React.useState('')
  const [confirmBuy, setConfirmBuy] = React.useState(false)
  const [confirmUse, setConfirmUse] = React.useState(false)
  const [result, setResult] = React.useState(null)
  const [allowRepeat, setAllowRepeat] = React.useState(false)

  const held = charges?.held || []

  async function refresh() {
    const out = await act(() => api.chargeList(), { refresh: false })
    if (out) {
      setCharges(out.result)
      setGuard(out.result.guard)
    }
  }

  React.useEffect(() => {
    if (session?.logged_in) refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.logged_in])

  async function buy(send) {
    const out = await act(
      () => api.chargeBuy({ charge_id: Number(chargeId), confirm: send, allow_repeat: allowRepeat }),
      { successText: send ? '已购买' : '预检完成：未发包' },
    )
    if (out) { setResult(out); await refresh() }
  }

  async function use_(send) {
    const out = await act(
      () => api.chargeUse({ ticket_id: ticketId === '' ? null : Number(ticketId), confirm: send }),
      { successText: send ? '已消耗' : '预检完成：未发包' },
    )
    if (out) { setResult(out); await refresh() }
  }

  // chargeId 不在上列票种中 = 自定义输入（描边变主色提示）
  const customCharge = chargeId !== '' && !TICKETS.some((t) => t.id === Number(chargeId))

  // 未登录 = 只读预览
  const readOnly = !session?.logged_in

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
            <StatusChip ok={!held.length}>{held.length ? `持有 ${held.length} 张` : '未持票'}</StatusChip>
            <Button size="small" startIcon={<RefreshIcon />} onClick={refresh} disabled={busy}>刷新</Button>
          </Stack>
        }
      >
        {/* ★ TableContainer 自带 overflow-x auto：窄屏下表格横向滚动而不是被裁剪 */}
        <TableContainer>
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
            {(charges?.list || []).length === 0 && (
              <TableRow><TableCell colSpan={6} sx={{ color: 'text.secondary' }}>
                （暂无票券记录）
              </TableCell></TableRow>
            )}
            {(charges?.list || []).map((c) => (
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
        </TableContainer>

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
          <Alert severity={guard.has_fresh_read ? 'success' : 'warning'} sx={{ mt: 1.5 }}>
            ChargeGuard：{guard.has_fresh_read
              ? `已登记「刚查过票券」（${guard.last_read_age != null ? guard.last_read_age.toFixed(0) : 0} 秒前，新鲜度窗口 ${guard.fresh_sec} 秒）—— 允许购买`
              : '尚未查询过票券 —— 此时购买会被 ChargelogGuardError 拒绝（未发包）。点「刷新」即可登记。'}
            {guard.purchased?.length > 0 && (
              <> · 本进程已买过：{guard.purchased.join(', ')}（同账号同进程只允许买一次；票已在机台用掉时，勾选下方「允许重复购买」可再买）</>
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
          <Toggle
            label="允许重复购买"
            checked={allowRepeat}
            onChange={setAllowRepeat}
            hint="同一后端进程里买过同一种票时，本地 ChargeGuard 会拦住第二次（不发包）。票已在机台消耗、账上没有持票时打开它即可再买；真正的重复购买风险仍由服务端持票检查兜底。"
          />
        </Box>
        <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ConfirmationNumberIcon />}
            disabled={busy || readOnly || held.length > 0}
            onClick={() => buy(false)}>
            预检（不发包）
          </Button>
          <Button variant="contained" color="error" startIcon={<ConfirmationNumberIcon />}
            disabled={busy || readOnly || held.length > 0}
            onClick={() => setConfirmBuy(true)}>
            真实购买
          </Button>
        </Stack>
      </Section>

      {/* ---- 用票 ---- */}
      <Section
        title="消耗功能票"
        subtitle="UpsertUserAll：目标票 stock - 1"
      >
        {held.length === 0 ? (
          <Alert severity="warning">未持有任何功能票 —— 买票请用上方「购买功能票」。</Alert>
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
              <Button variant="contained" color="error" startIcon={<RemoveCircleIcon />} disabled={busy || readOnly}
                onClick={() => setConfirmUse(true)}>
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

      <DangerConfirm
        open={confirmBuy}
        title="确认真实购买功能票？"
        body={{
          main: '即将购买一张功能票：',
          rows: [
            ['chargeId', chargeId],
            ['票种', TICKETS.find((t) => t.id === Number(chargeId))?.name || '—'],
            ['user_id', session?.user_id ?? '—'],
            ['允许重复购买', allowRepeat ? '开（仅放开进程内闸门）' : '关'],
          ],
          detail: '会写入一条购买记录。真机是「买完立刻被这一局用掉」，账号已持票时服务端视为重复购买，有封号风险。',
        }}
        confirmWord="确认购买"
        busy={busy}
        onCancel={() => setConfirmBuy(false)}
        onOk={async () => { setConfirmBuy(false); await buy(true) }}
      />

      <DangerConfirm
        open={confirmUse}
        title="确认真实消耗功能票？"
        body={{
          main: '即将消耗一张功能票（相当于用这张票打了一局）：',
          rows: [
            ['chargeId', ticketId === '' ? '（第一张持有的）' : ticketId],
            ['user_id', session?.user_id ?? '—'],
          ],
          detail: '消耗方式是把 userChargeList 里该票的 stock 减 1，同时 playlog 带上 useTicketId —— 服务端即认为这张票被本局用掉。',
        }}
        confirmWord="确认消耗"
        busy={busy}
        onCancel={() => setConfirmUse(false)}
        onOk={async () => { setConfirmUse(false); await use_(true) }}
      />
    </Box>
  )
}