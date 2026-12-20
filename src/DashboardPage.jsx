// 主页 / Dashboard —— 信息管理型首页（2026-11-14 信息架构改版）。
//
// 组织结构：
//   1. 欢迎区（surfaceContainerLow）：品牌 + 动态说明句 + 4 个状态磁贴
//   2. 注意区：有待办 → errorContainer 列表；无待办 → 一行正常态
//   3. 主区两栏（lg）：左侧功能入口三组（常用大卡 / 游戏与维护紧凑入口），
//      右侧系统概况 + 最近动态（真实日志）
//   4. 底部安全说明（caption 轻量）
//
// ★ 只展示真实可获取的数据（store / session / health / logs / profiles），
//   不虚构统计与图表；空状态显式呈现。
import React from 'react'
import {
  Box, Button, Card, CardActionArea, Chip,
  Grid, Paper, Stack, Tooltip, Typography,
} from '@mui/material'
import QrCode2Icon from '@mui/icons-material/QrCode2'
import MemoryIcon from '@mui/icons-material/Memory'
import CloudUploadIcon from '@mui/icons-material/CloudUpload'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import CollectionsIcon from '@mui/icons-material/Collections'
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber'
import StorageIcon from '@mui/icons-material/Storage'
import LibraryMusicIcon from '@mui/icons-material/LibraryMusic'
import BuildIcon from '@mui/icons-material/Build'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import CheckCircleIcon from '@mui/icons-material/CheckCircle'
import PersonIcon from '@mui/icons-material/Person'
import TerminalIcon from '@mui/icons-material/Terminal'
import DnsIcon from '@mui/icons-material/Dns'
import { useApp, useLogs, fmtTime } from './store.jsx'
import { API_BASE, API_SOURCE_LABELS } from './api.js'
import { useProfiles } from './profiles.js'

// ---- 功能入口定义（三组，按使用场景分组）----
// 常用操作：大卡（带描述）；其余两组：紧凑入口。
const GROUPS = [
  {
    title: '常用操作',
    tone: 'primary',
    size: 'large',
    items: [
      { key: 'login', label: '扫码登录', desc: '框选屏幕上的二维码建立会话。', icon: <QrCode2Icon />, to: 'login' },
      { key: 'upsert', label: '上传成绩', desc: '单局精修或反推判定分布。', icon: <CloudUploadIcon />, to: 'upsert' },
      { key: 'profiles', label: '机台预设', desc: '多套机台身份一键切换。', icon: <MemoryIcon />, to: 'profiles' },
    ],
  },
  {
    title: '游戏内容',
    tone: 'secondary',
    items: [
      { key: 'unlock', label: '解锁歌曲', icon: <LockOpenIcon />, to: 'unlock' },
      { key: 'collections', label: '收藏品', icon: <CollectionsIcon />, to: 'collections' },
      { key: 'charge', label: '功能票', icon: <ConfirmationNumberIcon />, to: 'charge' },
    ],
  },
  {
    title: '数据与维护',
    tone: 'tertiary',
    items: [
      { key: 'snapshot', label: '数据快照', icon: <StorageIcon />, to: 'snapshot' },
      { key: 'versions', label: '版本预设', icon: <LibraryMusicIcon />, to: 'versions' },
      { key: 'tools', label: '转生 / 更新包', icon: <BuildIcon />, to: 'tools' },
    ],
  },
]

// ---- 状态磁贴（欢迎区右侧 2×2）----
function StatusTile({ icon, label, value, sub, ok, to }) {
  const toneIcon = React.cloneElement(icon, {
    fontSize: 'small',
    sx: { color: ok ? 'primary.main' : 'text.secondary' },
  })
  const inner = (
    <Box sx={{
      bgcolor: 'surfaceContainerHighest', borderRadius: '12px',
      p: 1.5, height: '100%', minWidth: 0,
      ...(to && { cursor: 'pointer' }),
    }}>
      <Stack direction="row" spacing={0.75} alignItems="center" sx={{ mb: 0.5 }}>
        {toneIcon}
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.2 }}>{label}</Typography>
      </Stack>
      <Typography variant="body2" sx={{
        fontWeight: 600, lineHeight: 1.3,
        color: ok ? 'onSurface' : 'text.secondary',
        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
      }}>
        {value}
      </Typography>
      {sub && (
        <Typography variant="caption" color="text.secondary" sx={{
          display: 'block', mt: 0.25,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {sub}
        </Typography>
      )}
    </Box>
  )
  return to ? (
    <Box component="button" type="button" onClick={to}
      sx={{ p: 0, border: 'none', bgcolor: 'transparent', font: 'inherit', textAlign: 'left', cursor: 'pointer' }}>
      {inner}
    </Box>
  ) : inner
}

// ---- 大卡（常用操作）----
function LargeCard({ item }) {
  const { setPage } = useApp()
  return (
    <Card elevation={0} sx={{
      height: '100%', bgcolor: 'surfaceContainerLowest',
      border: '1px solid', borderColor: 'outlineVariant', borderRadius: '12px',
    }}>
      <CardActionArea onClick={() => setPage(item.to)}
        sx={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'stretch', p: 2, '&:hover': { bgcolor: 'action.hover' } }}>
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mb: 1 }}>
          <Box sx={{
            width: 40, height: 40, borderRadius: '8px', flexShrink: 0,
            display: 'grid', placeItems: 'center',
            bgcolor: 'primaryContainer', color: 'onPrimaryContainer',
          }}>
            {item.icon}
          </Box>
          <Typography variant="body1" sx={{ fontWeight: 600, flexGrow: 1 }}>{item.label}</Typography>
          <ArrowForwardIcon fontSize="small" sx={{ opacity: 0.4 }} />
        </Stack>
        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>{item.desc}</Typography>
      </CardActionArea>
    </Card>
  )
}

// ---- 紧凑入口（游戏内容 / 数据与维护）----
function CompactTile({ item, tone }) {
  const { setPage } = useApp()
  const toneBg = { secondary: 'secondaryContainer', tertiary: 'tertiaryContainer' }[tone] || 'primaryContainer'
  const toneFg = { secondary: 'onSecondaryContainer', tertiary: 'onTertiaryContainer' }[tone] || 'onPrimaryContainer'
  return (
    <Box
      component="button" type="button"
      onClick={() => setPage(item.to)}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1.25,
        p: 1.25, borderRadius: '12px', cursor: 'pointer', font: 'inherit', textAlign: 'left',
        bgcolor: 'surfaceContainerLow', border: '1px solid', borderColor: 'transparent',
        width: '100%', minWidth: 0,
        '&:hover': { borderColor: 'outlineVariant', bgcolor: 'surfaceContainer' },
      }}
    >
      <Box sx={{
        width: 32, height: 32, borderRadius: '8px', flexShrink: 0,
        display: 'grid', placeItems: 'center', bgcolor: toneBg, color: toneFg,
      }}>
        {React.cloneElement(item.icon, { fontSize: 'small' })}
      </Box>
      <Typography variant="body2" sx={{ fontWeight: 600, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
        {item.label}
      </Typography>
      <ArrowForwardIcon fontSize="inherit" sx={{ ml: 'auto', opacity: 0.35, fontSize: 16 }} />
    </Box>
  )
}

// ---- 最近动态（右栏，真实日志末 5 条；唯一的增量信息，不再重复欢迎区已表达的概况）----
function RecentLogs({ logs, to }) {
  const recent = logs.slice(-5).reverse()
  return (
    <Paper variant="outlined" sx={{ bgcolor: 'surfaceContainerLow', borderColor: 'transparent', borderRadius: '12px', p: 2 }}>
      <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ mb: 1.5 }}>
        <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>最近动态</Typography>
        <Button size="small" variant="text" onClick={to} sx={{ px: 1, minHeight: 0, borderRadius: '9999px' }}>
          全部日志
        </Button>
      </Stack>
      {recent.length === 0 ? (
        <Typography variant="caption" color="text.secondary">
          暂无日志 —— 执行操作后这里会出现实时记录。
        </Typography>
      ) : (
        <Stack spacing={0.75}>
          {recent.map((l, i) => (
            <Stack key={i} direction="row" spacing={1} alignItems="baseline" sx={{ minWidth: 0 }}>
              <Typography variant="caption" color="text.disabled" sx={{ flexShrink: 0, fontFamily: 'Consolas, monospace' }}>
                {fmtTime(l.ts)}
              </Typography>
              <Typography variant="caption" sx={{
                minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                fontFamily: 'Consolas, monospace', color: 'text.secondary',
              }}>
                {l.text}
              </Typography>
            </Stack>
          ))}
        </Stack>
      )}
    </Paper>
  )
}

// ---- 主组件 ----
export default function DashboardPage() {
  const { session, health, setPage } = useApp()
  const { logs, streamState } = useLogs()
  const { active } = useProfiles()

  const machine = session?.machine || {}
  const loggedIn = !!session?.logged_in
  const streamOk = streamState === 'open'

  // ---- 待处理事项（与各页面真实约束一致）----
  const problems = []
  if (health?.ok === false) {
    problems.push({ text: '后端未就绪：' + (health.error || '无法连接或导入失败'), to: 'login' })
  }
  if (!machine.ready) {
    problems.push({ text: '尚未配置机台标识 —— 到「机台预设」填写', to: 'profiles' })
  }
  if (!loggedIn) {
    problems.push({ text: '尚未登录 —— 先扫码建立会话', to: 'login' })
  }
  if (streamState === 'timeout') {
    problems.push({ text: '实时日志流连不上 —— 请确认后端已启动', to: 'login' })
  }

  // ---- 动态说明句（按系统状态生成）----
  let headline = '扫码登录后，即可上传成绩与管理账号。'
  if (!machine.ready) {
    headline = '先到「机台预设」配置机台标识，再连接游戏服务器。'
  } else if (health?.ok === false) {
    headline = '后端未就绪 —— 请确认 Astral 服务正在运行。'
  } else if (loggedIn) {
    headline = `${session?.preview?.userName || '玩家 ' + session.user_id}，会话就绪 —— 随时可以开始。`
  }

  return (
    <Stack spacing={2.5}>
      {/* ---- 1. 欢迎区：品牌 + 动态说明 + 状态磁贴（surface 层次区分） ---- */}
      <Box sx={{
        bgcolor: 'surfaceContainerLow', borderRadius: '16px',
        p: { xs: 2.5, md: 3 },
      }}>
        <Grid container spacing={3}>
          <Grid item xs={12} md={5}>
            <Typography variant="h4" sx={{ fontWeight: 650, lineHeight: 1.2 }}>Stella</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1, lineHeight: 1.6 }}>
              {headline}
            </Typography>
            <Stack direction="row" spacing={1} alignItems="center" sx={{ mt: 1.5, flexWrap: 'wrap', rowGap: 0.5 }}>
              {active && <Chip size="small" variant="outlined" label={`预设：${active.name}`} />}
              <Tooltip title={`后端地址来源：${API_SOURCE_LABELS}`}>
                <Chip size="small" variant="outlined"
                  label={`后端：${API_BASE === '/api' ? '同源 /api' : API_BASE}`} />
              </Tooltip>
            </Stack>
          </Grid>
          <Grid item xs={12} md={7} sx={{ mt: { xs: -1, md: 0 } }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', sm: '1fr 1fr' }, gap: 1 }}>
              <StatusTile
                icon={<PersonIcon />} label="登录状态" ok={loggedIn}
                value={loggedIn ? `user ${session.user_id}` : '未登录'}
                sub={loggedIn && session.preview?.rating != null ? `Rating ${session.preview.rating}` : undefined}
                to={loggedIn ? undefined : () => setPage('login')}
              />
              <StatusTile
                icon={<MemoryIcon />} label="机台" ok={machine.ready}
                value={machine.ready ? machine.client_id : '未配置'} mono
                to={machine.ready ? undefined : () => setPage('profiles')}
              />
              <StatusTile
                icon={<DnsIcon />} label="后端 API" ok={health?.ok !== false}
                value={health?.ok === false ? '未连通' : '已连接'}
                sub={API_SOURCE_LABELS}
                to={() => setPage('login')}
              />
              <StatusTile
                icon={<TerminalIcon />} label="日志流" ok={streamOk}
                value={streamOk ? '已连接' : streamState === 'connecting' ? '连接中' : '未连接'}
                sub={`${logs.length} 条记录`}
                to={() => setPage('login')}
              />
            </Box>
          </Grid>
        </Grid>
      </Box>

      {/* ---- 2. 注意区：有待办强调 / 无待办正常态 ---- */}
      {problems.length > 0 ? (
        <Paper
          elevation={0}
          sx={{ p: 2, borderRadius: '12px', bgcolor: 'errorContainer' }}
        >
          <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1 }}>
            <WarningAmberIcon fontSize="small" sx={{ color: 'onErrorContainer' }} />
            <Typography variant="subtitle2" sx={{ fontWeight: 600, color: 'onErrorContainer' }}>
              还有 {problems.length} 件事需要处理
            </Typography>
          </Stack>
          <Stack spacing={1}>
            {problems.map((p, i) => (
              <Stack key={i} direction="row" alignItems="center" spacing={1.5}
                sx={{ px: 1.5, py: 1, borderRadius: '8px', bgcolor: 'surfaceContainerLowest' }}>
                <Typography variant="body2" sx={{ flex: 1, minWidth: 0 }}>{p.text}</Typography>
                {p.to && (
                  <Button size="small" variant="contained" endIcon={<ArrowForwardIcon />}
                    onClick={() => setPage(p.to)} sx={{ flexShrink: 0 }}>
                    去处理
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
        </Paper>
      ) : (
        <Paper elevation={0} sx={{
          px: 2, py: 1.25, borderRadius: '12px',
          bgcolor: 'surfaceContainerLow', display: 'flex', alignItems: 'center', gap: 1,
        }}>
          <CheckCircleIcon sx={{ fontSize: 18, color: 'primary.main' }} />
          <Typography variant="body2" color="text.secondary">一切就绪 —— 机台、后端与日志流均正常。</Typography>
        </Paper>
      )}

      {/* ---- 3. 主区两栏：功能入口（左） + 概况/动态（右） ---- */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 320px' }, gap: 2.5 }}>
        {/* 左：三组功能入口 */}
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          {GROUPS.map((g) => (
            <Box key={g.title}>
              <Typography variant="subtitle2" sx={{ fontWeight: 600, mb: 1.25, color: 'text.secondary' }}>
                {g.title}
              </Typography>
              {g.size === 'large' ? (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 1.5 }}>
                  {g.items.map((item) => <LargeCard key={item.key} item={item} />)}
                </Box>
              ) : (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(3, 1fr)' }, gap: 1 }}>
                  {g.items.map((item) => <CompactTile key={item.key} item={item} tone={g.tone} />)}
                </Box>
              )}
            </Box>
          ))}
        </Stack>

        {/* 右：最近动态（唯一增量信息） */}
        <Stack spacing={2.5} sx={{ minWidth: 0 }}>
          <RecentLogs logs={logs} to={() => setPage('login')} />
        </Stack>
      </Box>

      {/* ---- 4. 安全说明（轻量） ---- */}
      <Typography variant="caption" color="text.secondary" sx={{ px: 0.5, lineHeight: 1.7 }}>
        写操作默认只执行预检（不发包）；真实写入前会弹出参数确认框。请遵守游戏服务条款，不要用于破坏游戏公平性。
      </Typography>
    </Stack>
  )
}
