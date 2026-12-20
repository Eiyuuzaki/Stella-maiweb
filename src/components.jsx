// 通用小组件：结果 JSON 查看器、开关开关、确认对话框、只读字段行。
import React from 'react'
import {
  Alert, Box, Button, FormControlLabel,
  Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, Link, Paper, Stack, TextField, Tooltip, Typography,
  Switch,
} from '@mui/material'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import ErrorIcon from '@mui/icons-material/Error'
import HourglassEmptyIcon from '@mui/icons-material/HourglassEmpty'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { useApp } from './store.jsx'
import {
  API_BASE, API_HOST, API_QUERY_FOREIGN, API_SOURCE,
  clearQueryApi, confirmForeignApi, setApiBase,
} from './api.js'
import QrCodeIcon from '@mui/icons-material/QrCode'
import { SOURCE_LABELS } from './apibase.js'

// 后端连接设置 —— 严格按 MD3 规范的实现。
//
// 结构（自上而下，8px 网格）：
//   1. 头部：Title Large(22/500) 左 + MD3 Assist Chip（右上角，justify-between）
//   2. 当前后端信息行：body-medium 灰色 label 左，粗体地址右邻 Text Button
//   3. 输入区：Outlined Text Field + Filled Button(40/全圆角) + Text Button，12px 间距居中
//   4. 帮助区：surface-variant 圆角块包裹 + mt 24px，body-small on-surface-variant
export function BackendPanel() {
  const { health, recheckHealth, mode } = useApp()
  const dark = mode === 'dark'
  const [draft, setDraft] = React.useState('')
  const [probing, setProbing] = React.useState(false)
  const displayBase = API_BASE === '/api' ? '同源 /api' : API_BASE
  const sameOrigin = API_BASE === '/api'
  const ok = health?.ok !== false && health?.astral === 'imported'
  const suspiciousSameOrigin = sameOrigin && health?.ok === false

  // ★ 必须走 store 的 recheckHealth —— 直接调 api.health() 拿不到 setter，
  //   点了按钮状态胶囊与诊断块都不会变（历史 bug：按钮是空的）。
  async function probeNow() {
    setProbing(true)
    try { await recheckHealth() } finally { setProbing(false) }
  }

  return (
    // ★ 自渲染标准 Section：标题行与「机台标识 / 扫码登录」同构（title + right 槽），
    //   状态胶囊 + 探测按钮进右槽，正文只留数据行与操作行。
    <Section
      title="后端连接"
      right={
        <Stack useFlexGap direction="row" spacing={1} alignItems="center">
          <StatusChip
            ok={ok}
            label={ok ? '已连接' : (health?.astral === 'error' ? '后端异常' : '未连通')}
          />
          <Button
            variant="text"
            onClick={probeNow}
            disabled={probing}
            sx={{ px: 1.5, py: 0.5, minHeight: 0, borderRadius: '9999px' }}
          >
            {probing ? '探测中…' : '重新探测'}
          </Button>
        </Stack>
      }
    >
      {API_QUERY_FOREIGN && (
        <Alert
          severity="warning"
          sx={{ borderRadius: '12px', mb: 1.5 }}
          action={
            <Button
              size="small"
              color="inherit"
              onClick={clearQueryApi}
              sx={{ whiteSpace: 'nowrap' }}
            >
              移除 ?api= 参数
            </Button>
          }
        >
          当前后端由 URL 参数 ?api= 指定，目标主机 {API_HOST}；扫码登录凭据与全部写操作都会发送到该主机。
        </Alert>
      )}
      <Stack spacing={2}>
        {/* ---- 当前后端行：灰 label → 帮助 tooltip → 粗体地址 ---- */}
        <Stack
          direction="row"
          alignItems="center"
          flexWrap="wrap"
          sx={{ rowGap: 1, columnGap: 1.5 }}
        >
          <Typography variant="body2" color="text.secondary">
            当前后端
          </Typography>
          <Tooltip
            title={'地址来源优先级：' + Object.values(SOURCE_LABELS).join('  >  ')
              + '。留空走同源 /api；也可用 ?api=http://host:port 临时指定（不入本地存储）。'}
            arrow
            placement="top"
          >
            <Box component="span" sx={{ display: 'inline-flex', cursor: 'help' }}>
              <InfoOutlinedIcon sx={{ fontSize: 16, color: 'text.secondary' }} />
            </Box>
          </Tooltip>
          <Typography
            variant="body1"
            sx={{ fontWeight: 700, fontFamily: 'Consolas, monospace', minWidth: 0, wordBreak: 'break-all' }}
          >
            {displayBase}
          </Typography>
        </Stack>

        {/* ---- 输入与操作区：清除覆盖仅在存在覆盖时出现（没有覆盖就没有可清除的东西） ---- */}
        <Stack
          direction="row"
          alignItems="center"
          flexWrap="wrap"
          sx={{ columnGap: 1.5, rowGap: 1.5 }}
        >
          <TextField
            label="后端地址（留空 = 同源）"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="http://127.0.0.1:8765"
            sx={{ flex: '1 1 260px', minWidth: 0 }}
          />
          <Button
            variant="contained"
            onClick={() => setApiBase(draft)}
            sx={{ height: 40, borderRadius: '9999px', px: 2.5, flexShrink: 0 }}
          >
            应用并重载
          </Button>
          {!sameOrigin && (
            <Button
              variant="text"
              onClick={() => API_SOURCE === 'query' ? clearQueryApi() : setApiBase('')}
              sx={{ height: 40, px: 1.5, flexShrink: 0 }}
            >
              清除覆盖
            </Button>
          )}
        </Stack>
      </Stack>

      {/* ---- 4. 帮助区：已并入上方 tooltip（说明不占常驻版面） ---- */}

      {/* ---- 5. 诊断块（仅出错时）：灰底包裹，与操作区隔开 ---- */}
      {health?.ok === false && (
        <Box
          sx={{
            p: 2,
            borderRadius: '8px',
            bgcolor: dark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)',
          }}
        >
          <Typography variant="caption" sx={{ fontFamily: 'Consolas, monospace', display: 'block', whiteSpace: 'pre-wrap', wordBreak: 'break-all', color: 'text.secondary' }}>
            {`页面地址  ${typeof location !== 'undefined' ? location.origin + location.pathname : '?'}\nAPI_BASE  ${API_BASE}\n来源      ${API_SOURCE}\n探测错误  ${health.error || '(无)'}`}
          </Typography>
        </Box>
      )}

      {/* ---- 6. 错误修复建议（仅同源未连通时） ---- */}
      {suspiciousSameOrigin && (
        <Alert severity="error" sx={{ borderRadius: '12px' }}>
          <Typography variant="body2" sx={{ fontWeight: 500, mb: 0.5 }}>
            当前页面所在的源上没有 Astral 后端
          </Typography>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            「同源 /api」模式要求页面本身由后端（8765）或 Vite 代理（5173）提供。
            推荐直接从{' '}
            <Link href="http://127.0.0.1:8765" target="_blank">http://127.0.0.1:8765</Link>{' '}
            打开（后端自带页面托管），或一键把 API 指向本机后端：
          </Typography>
          <Button
            size="small"
            variant="contained"
            onClick={() => setApiBase('http://127.0.0.1:8765')}
            sx={{ borderRadius: '999px' }}
          >
            一键指向 http://127.0.0.1:8765
          </Button>
        </Alert>
      )}
    </Section>
  )
}

const JSON_ESTIMATE_LIMIT = 200000

function estimateJsonSize(data) {
  let total = 0
  let approximate = false
  let stopped = false
  const visiting = new WeakSet()

  const add = (size) => {
    if (stopped) return
    if (total + size > JSON_ESTIMATE_LIMIT) {
      total = JSON_ESTIMATE_LIMIT
      approximate = true
      stopped = true
      return
    }
    total += size
  }

  const walk = (value) => {
    if (stopped) return

    if (value === null) {
      add(4)
      return
    }

    const type = typeof value
    if (type === 'string') {
      // ★ 不完整序列化字符串，只按字符串长度估算 JSON 引号和转义开销
      add(value.length + 2)
      return
    }
    if (type === 'number' || type === 'boolean') {
      add(String(value).length)
      return
    }
    if (type === 'undefined' || type === 'function' || type === 'symbol') {
      return
    }

    if (visiting.has(value)) {
      approximate = true
      add(0)
      return
    }

    visiting.add(value)
    if (Array.isArray(value)) {
      add(2)
      value.forEach((item, index) => {
        if (index > 0) add(1)
        walk(item)
      })
    } else {
      const keys = Object.keys(value)
      add(2)
      keys.forEach((key, index) => {
        if (index > 0) add(1)
        add(key.length + 3)
        walk(value[key])
      })
    }
    visiting.delete(value)
  }

  walk(data)
  return { length: total, approximate }
}

export function JsonBox({ data, maxHeight = 260, defaultOpen = false }) {
  const { logColors: lc } = useApp()
  const [open, setOpen] = React.useState(defaultOpen)
  const text = React.useMemo(() => {
    if (!open) return null
    try {
      return JSON.stringify(data, null, 2) ?? '（无报文）'
    } catch {
      try {
        return String(data ?? '（无报文）')
      } catch {
        return '（无报文）'
      }
    }
  }, [open, data])

  const noPayload = data == null
    || typeof data === 'function'
    || typeof data === 'symbol'
  const estimate = React.useMemo(
    () => (noPayload ? null : estimateJsonSize(data)),
    [data, noPayload],
  )
  const charCount = open
    ? text.length.toLocaleString()
    : estimate
      ? `${estimate.approximate ? '约' : ''}${estimate.length.toLocaleString()}`
      : null

  return (
    <Box>
      <Button size="small" onClick={() => setOpen((v) => !v)} sx={{ mb: 0.5 }}>
        {open ? '收起报文' : '展开报文'}{charCount == null ? '' : `（${charCount} 字符）`}
      </Button>
      {open && (
        <Paper
          variant="outlined"
          sx={{
            p: 1,
            maxHeight,
            overflow: 'auto',
            bgcolor: lc.panelBg,
            borderColor: lc.panelBorder,
            fontFamily: 'Consolas, "Cascadia Mono", monospace',
            fontSize: 11.5,
            whiteSpace: 'pre',
            lineHeight: 1.45,
            color: lc.text,
          }}
        >
          {text}
        </Paper>
      )}
    </Box>
  )
}

export function Toggle({ label, checked, onChange, hint }) {
  return (
    <Tooltip title={hint || ''} arrow placement="top">
      <FormControlLabel
        // ★ 开关与文字之间留出明确间距，label 字重稍加重以看起来可点
        sx={{ gap: 1, mr: 0, ml: -0.5 }}
        slotProps={{ typography: { variant: 'body2', fontWeight: 500 } }}
        control={<Switch checked={!!checked} onChange={(e) => onChange(e.target.checked)} />}
        label={label}
      />
    </Tooltip>
  )
}

// ★ 数字输入框：既能清空，也能正常输入小数点。
//
// 两个坑都要避开：
//   1) type="number" + 空值转 0 → 退格键删不掉（清空后立刻弹回 0）
//   2) 受控 value 直接用 Number → 输入 "99." 时 Number 得 99，父组件回传 99，
//      末尾的小数点被吃掉，永远输不进 "99.5"
//
// 解法：组件内部维护「草稿字符串」draft。
//   - 用户输入什么就存什么（只要符合数字格式）
//   - 只有当 draft 能解析成完整数字时才 onChange 通知父组件
//   - 父组件的 value 变化（比如反推写入、程序重置）时，若与 draft 数值不同才同步回 draft
//   这样 "99." / "-" / "0." 这些中间态都留在输入框里，不会被打断。
export function NumField({ label, value, onChange, hint, allowEmpty = true, ...rest }) {
  const [draft, setDraft] = React.useState(String(value ?? ''))
  const focused = React.useRef(false)

  // 外部 value 变化时同步（跳过聚焦中的编辑，避免打断用户输入）
  React.useEffect(() => {
    if (focused.current) return
    const next = value == null ? '' : String(value)
    setDraft(next)
  }, [value])

  const handle = (raw) => {
    // 只接受「可选负号 + 数字 + 最多一个小数点」，其余字符忽略
    if (raw !== '' && !/^-?\d*\.?\d*$/.test(raw)) return
    setDraft(String(raw))

    if (raw === '') {
      onChange(allowEmpty ? '' : 0)
      return
    }
    // "99." / "-" / "." 这类中间态不通知父组件（还不是完整数字）
    if (raw === '-' || raw === '.' || raw === '-.' || raw.endsWith('.')) return
    const num = Number(raw)
    if (Number.isNaN(num)) return
    onChange(num)
  }

  return (
    <Tooltip title={hint || ''} arrow placement="top">
      <TextField
        label={label}
        size="small"
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => handle(e.target.value)}
        onFocus={() => { focused.current = true }}
        onBlur={() => {
          focused.current = false
          const current = String(draft)
          const parentValue = String(value ?? '')
          // 失焦时把中间态回退为父值，保持显示与提交值一致
          if (current === '-' || current === '.' || current === '-.') {
            setDraft(parentValue)
          } else if (current === '') {
            setDraft(allowEmpty ? '' : String(value ?? 0))
          } else if (current.endsWith('.')) {
            const normalized = String(Number(current.slice(0, -1)))
            onChange(Number(current.slice(0, -1)))
            setDraft(normalized)
          }
        }}
        fullWidth
        {...rest}
      />
    </Tooltip>
  )
}

export function TextField2({ label, value, onChange, hint, ...rest }) {
  return (
    <Tooltip title={hint || ''} arrow placement="top">
      <TextField
        label={label}
        size="small"
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value)}
        fullWidth
        multiline={rest.multiline}
        minRows={rest.minRows}
        maxRows={rest.maxRows}
        {...rest}
      />
    </Tooltip>
  )
}

// ============================================================================
// StatusChip —— MD3 Outlined Chip（状态标签）
// ============================================================================
// 规范要点：
//   - Stadium 形状（9999px）、高 32px、内部左右 padding 12px
//   - 背景 transparent，边框 1px outline-variant（带透明度的灰）
//   - 文字一律 on-surface —— 状态差异靠【图标颜色】表达，文字不变红
//       · error  态：Error 图标（红）     —— 如「未登录」
//       · ok     态：Check 图标（主蓝）   —— 如「机台已配置」「日志流已连接」
//       · neutral：无图标，纯文本         —— 如「后端：同源 /api」
//       · tone='warning'：Hourglass 图标（琥珀）—— 如「连接中」「执行中」
//   - hover：surface 状态层（bg-black/5），0.2s 过渡
export function StatusChip({ ok, icon, tone, label, children, onClick, ellipsis, sx, title }) {
  const { mode } = useApp()
  const dark = mode === 'dark'
  // 图标：显式 icon > ok 三态 > tone（warning 等中间态）> 无
  const lead = icon !== undefined
    ? icon
    : ok === undefined
      ? (tone === 'warning'
        ? <HourglassEmptyIcon sx={{ fontSize: 18, color: 'warning.main' }} />
        : null)
      : ok
        ? <CheckCircleIcon sx={{ fontSize: 18, color: 'primary.main' }} />
        : <ErrorIcon sx={{ fontSize: 18, color: 'error.main' }} />

  const clickable = typeof onClick === 'function'

  return (
    <Box
      onClick={onClick}
      title={title}
      sx={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 1,                                   // 图标与文字 gap 8px
        height: 32,                               // MD3 Chip 标准高度
        px: 1.5,                                  // 左右 12px
        borderRadius: '9999px',                   // Stadium
        border: '1px solid',                      // 1px outline
        borderColor: 'outlineVariant',
        bgcolor: 'transparent',
        color: 'onSurface',                       // 文字保持 on-surface
        transition: 'background 0.2s',
        // MD3 状态层：hover 时 bg-black/5（深色模式用白 5%）
        ...(clickable && {
          cursor: 'pointer',
          '&:hover': { bgcolor: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)' },
        }),
        minWidth: 0,
        ...(ellipsis && { overflow: 'hidden' }),   // ★ 配合 maxWidth 使用
        ...sx,
      }}
    >
      {lead}
      <Typography
        variant="body2"
        component="span"
        sx={{
          fontWeight: 400, whiteSpace: 'nowrap', lineHeight: 1, color: 'onSurface',
          ...(ellipsis && {
            overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0, flexShrink: 1,
          }),
        }}
      >
        {label ?? children}
      </Typography>
    </Box>
  )
}

export function BusyChip({ busy }) {
  // ★ 与全站状态胶囊同规格（StatusChip / 32px / 图标表达状态），不再用 MUI Chip
  return busy ? <StatusChip tone="warning">执行中…</StatusChip> : null
}

// 有副作用操作的二次确认。危险操作必须显式勾选 + 输入确认词。
// ============================================================================
// DangerConfirm —— 有副作用操作的统一确认对话框（警告式，无输入）
// ============================================================================
// 设计原则：
//   1. **不要求打字** —— 输入确认词对单手操作太重，MD3 的做法是用
//      「视觉重量」代替「操作成本」：图标 + 警示底色块 + 红色主按钮。
//   2. body 支持 string（纯文本，居中前的左对齐多行）或
//      { main, detail, rows: [[k, v], ...] } 结构（键值参数表）。
//   3. confirmWord 参数保留兼容但不再强制输入（传入也只作为按钮文案提示）。
export function DangerConfirm({ open, title, body, confirmWord, onCancel, onOk, busy }) {
  const { mode } = useApp()
  const dark = mode === 'dark'
  const [fired, setFired] = React.useState(false)
  const firedRef = React.useRef(false)
  const [confirming, setConfirming] = React.useState(false)
  const confirmingRef = React.useRef(false)
  const wasOpenRef = React.useRef(false)

  React.useEffect(() => {
    if (open && !wasOpenRef.current) {
      firedRef.current = false
      confirmingRef.current = false
      setConfirming(false)
      setFired(false)
    }
    wasOpenRef.current = open
  }, [open])

  // 结构化 body：{ main, detail, rows }
  const structured = body && typeof body === 'object'
  const rows = structured ? (body.rows || []) : []

  async function handleOk() {
    if (busy || firedRef.current || confirmingRef.current) return

    if (API_QUERY_FOREIGN) {
      confirmingRef.current = true
      setConfirming(true)
      try {
        const allowed = await confirmForeignApi('此操作')
        if (!allowed) return
      } finally {
        confirmingRef.current = false
        setConfirming(false)
      }
    }

    firedRef.current = true
    setFired(true)
    onOk()
  }

  const locked = busy || fired || confirming

  return (
    <Dialog open={open} onClose={locked ? undefined : onCancel} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1.5, pb: 1 }}>
        <WarningAmberIcon sx={{ color: 'warning.main', fontSize: 26 }} />
        <Typography variant="h6" component="span" sx={{ fontWeight: 600 }}>{title}</Typography>
      </DialogTitle>
      <DialogContent>
        {/* 主句 */}
        {structured ? (
          <>
            <DialogContentText sx={{ mb: 1.5 }}>{body.main}</DialogContentText>
            {/* 参数表：键值对逐行，灰底块包裹 —— 比 pre 文本清晰得多 */}
            {rows.length > 0 && (
              <Box sx={{
                px: 2, py: 1.25, borderRadius: '8px', my: 1,
                bgcolor: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.045)',
              }}>
                {rows.map(([k, v], i) => (
                  <Stack key={i} direction="row" spacing={1.5} alignItems="baseline"
                    sx={{ py: 0.4, borderBottom: i < rows.length - 1 ? '1px dashed' : 'none', borderColor: 'divider' }}>
                    <Typography variant="caption" color="text.secondary" sx={{ width: 110, flexShrink: 0 }}>
                      {k}
                    </Typography>
                    <Typography variant="body2" sx={{ fontFamily: /[A-Z_0-9]{4,}/.test(String(v)) || /^\d+$/.test(String(v)) ? 'Consolas, monospace' : undefined, fontWeight: 500, wordBreak: 'break-all' }}>
                      {String(v) || '（空）'}
                    </Typography>
                  </Stack>
                ))}
              </Box>
            )}
            {body.detail && (
              <DialogContentText variant="caption" sx={{ mt: 1, display: 'block', color: 'text.secondary' }}>
                {body.detail}
              </DialogContentText>
            )}
          </>
        ) : (
          <DialogContentText sx={{ whiteSpace: 'pre-wrap' }}>{body}</DialogContentText>
        )}

        {API_QUERY_FOREIGN && (
          <Alert severity="warning" sx={{ mt: 2, borderRadius: '8px' }}>
            当前操作目标主机为 {API_HOST}，此操作将发送到该主机。
          </Alert>
        )}

        {/* 警示条：代替原来的输入确认词 —— 明确说"不可撤销"，视觉上红底 */}
        <Alert severity="error" variant="outlined" sx={{ mt: 2, borderRadius: '8px' }}>
          <Typography variant="body2">
            {confirmWord
              ? `此操作不可撤销（原需输入「${confirmWord}」—— 现已免输入，请确认参数后执行）`
              : '此操作将真实写入服务器且不可撤销，请确认参数无误。'}
          </Typography>
        </Alert>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5 }}>
        <Button onClick={onCancel} disabled={locked} variant="text" sx={{ minWidth: 96 }}>
          取消
        </Button>
        <Button
          color="error"
          variant="contained"
          disabled={locked}
          onClick={handleOk}
          sx={{ minWidth: 110 }}
        >
          {busy ? '执行中…' : '确认执行'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

// MD3 Section：surface-container-low 卡片 + medium(12px) 圆角 + outline 边框。
// ★ sx 里的数字型 borderRadius 是 theme.shape.borderRadius 的**倍数**（12 → 144px！），
//   所以这里必须写显式 '12px'。
// ★ display:flex column：children 里写 flex:1 的元素可以撑满剩余高度
//   （LoginPage 的日志面板靠这个与左栏等高对齐）。
export function Section({ title, subtitle, children, right, compact, fill }) {
  return (
    <Paper
      elevation={2}
      sx={{
        p: compact ? 1.5 : 2.5,
        mb: 2,
        borderRadius: '12px',
        ...(fill && {
          display: 'flex',
          flexDirection: 'column',
          flex: 1,
          mb: 0,
          minHeight: 0,
          // Paper 内部直接是 children，让内容区可滚动
          overflow: 'hidden',
        }),
      }}
    >
      {/* ★ title 和 right 都没传时不渲染 header —— 否则空 Stack 的 mb 会
            把内容整体推下 16px（"后端连接"卡上方留白异常的根因） */}
      {(title || right) && (
        <Stack
          direction="row"
          alignItems="flex-start"
          justifyContent="space-between"
          flexWrap="wrap"
          sx={fill
            ? { mb: 1.5, flexShrink: 0, columnGap: 1.5, rowGap: 1 }
            : { mb: compact ? 1 : 2, columnGap: 1.5, rowGap: 1 }}
        >
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant="h6" sx={{ fontWeight: 600, fontSize: 17 }}>{title}</Typography>
            {subtitle && (
              <Typography variant="caption" color="text.secondary" sx={{ mt: 0.25, display: 'block' }}>
                {subtitle}
              </Typography>
            )}
          </Box>
          {/* ★ right 顶到标题行：alignSelf 抵消 flex-start；flexShrink:0 防窄屏被压出界 */}
          <Box sx={{ flexShrink: 0, alignSelf: 'center' }}>
            {right}
          </Box>
        </Stack>
      )}
      {fill ? <Box sx={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>{children}</Box> : children}
    </Paper>
  )
}
// 未登录横幅：显示在页面顶部 —— 页面内容照常渲染（只读预览），
// 提交类按钮由各页用 readOnly 禁用。横幅本身带「去登录」。
// ★ 放在 components.jsx 供全部页面共用（原在 UpsertPage，导致别的页面
//   不方便 import，出现各写各的 Alert 提示的不一致）。
export function NeedLogin({ title = '此页面', desc }) {
  const { setPage, session } = useApp()
  // ★ 登录后一律不显示 —— 各页面都是无条件渲染这个组件，判断放在组件内部，
  //   免得每个页面各写一遍 !session.logged_in 又漏一个（2026-11-12 修）。
  if (session?.logged_in) return null
  return (
    <Alert
      severity="info"
      icon={<QrCodeIcon />}
      sx={{ mb: 2.5, borderRadius: '12px', alignItems: 'flex-start', py: 1.5 }}
      action={
        <Button color="inherit" size="small" variant="outlined"
          onClick={() => setPage('login')}
          sx={{ borderRadius: '9999px', whiteSpace: 'nowrap', flexShrink: 0, mt: 0.25 }}>
          去登录
        </Button>
      }
    >
      {/* ★ 主句一行、说明一段：不挤在同一段里；窄屏下按钮浮到右上也不挡字 */}
      <Typography variant="body2" sx={{ fontWeight: 600 }}>
        未登录 —— 以下为{title}的只读预览，登录后才能执行操作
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
