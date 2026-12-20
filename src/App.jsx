import React from 'react'
import {
  AppBar, Avatar, Box, Button, Chip, CircularProgress, Container, Divider, Drawer,
  IconButton, List,
  ListItemButton, ListItemIcon, ListItemText, Snackbar, Alert, Toolbar,
  Tooltip, Typography, LinearProgress, Badge, Stack,
} from '@mui/material'
import MenuIcon from '@mui/icons-material/Menu'
import QrCode2Icon from '@mui/icons-material/QrCode2'
import CloudUploadIcon from '@mui/icons-material/CloudUpload'
import LockOpenIcon from '@mui/icons-material/LockOpen'
import CollectionsIcon from '@mui/icons-material/Collections'
import ConfirmationNumberIcon from '@mui/icons-material/ConfirmationNumber'
import StorageIcon from '@mui/icons-material/Storage'
import BuildIcon from '@mui/icons-material/Build'
import MemoryIcon from '@mui/icons-material/Memory'
import TerminalIcon from '@mui/icons-material/Terminal'
import LightModeIcon from '@mui/icons-material/LightMode'
import DarkModeIcon from '@mui/icons-material/DarkMode'
import DashboardIcon from '@mui/icons-material/Dashboard'
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome'
import { useApp, useLogs } from './store.jsx'
import {
  API_HOST, API_QUERY_FOREIGN, clearQueryApi, api,
} from './api.js'
import { StatusChip, BusyChip } from './components.jsx'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import LibraryMusicIcon from '@mui/icons-material/LibraryMusic'

// ★ 页面级懒加载：首屏只载外壳 + dashboard，其余页面点导航时按需拉取。
//   （单 chunk 1.6 MB 的主要来源就是 11 个页面全量同步 import。）
const PAGES = [
  { key: 'dashboard', label: '主页', icon: <DashboardIcon />, comp: React.lazy(() => import('./DashboardPage.jsx')) },
  { key: 'login', label: '登录 / 日志', icon: <QrCode2Icon />, comp: React.lazy(() => import('./LoginPage.jsx')) },
  { key: 'profiles', label: '机台预设', icon: <MemoryIcon />, comp: React.lazy(() => import('./ProfilesPage.jsx')) },
  { key: 'upsert', label: '上传成绩', icon: <CloudUploadIcon />, comp: React.lazy(() => import('./UpsertPage.jsx')) },
  { key: 'versions', label: '版本预设', icon: <LibraryMusicIcon />, comp: React.lazy(() => import('./VersionPresetPage.jsx')) },
  { key: 'unlock', label: '解锁歌曲', icon: <LockOpenIcon />, comp: React.lazy(() => import('./UnlockPage.jsx')) },
  { key: 'collections', label: '收藏品', icon: <CollectionsIcon />, comp: React.lazy(() => import('./CollectionPage.jsx')) },
  { key: 'charge', label: '功能票', icon: <ConfirmationNumberIcon />, comp: React.lazy(() => import('./ChargePage.jsx')) },
  { key: 'snapshot', label: '数据快照', icon: <StorageIcon />, comp: React.lazy(() => import('./SnapshotPage.jsx')) },
  { key: 'tools', label: '转生 / 更新包', icon: <BuildIcon />, comp: React.lazy(() => import('./ToolsPage.jsx')) },
  { key: 'about', label: '关于', icon: <InfoOutlinedIcon />, comp: React.lazy(() => import('./AboutPage.jsx')) },
]

//: MD3 侧边导航栏宽度（expanded 280dp / collapsed 88dp 的中间值）
const NAV_W = 264

// 懒加载页面拉取中的占位（线性进度条已挂在 AppBar 下方语境之外，这里用居中圈）
function PageFallback() {
  return (
    <Box sx={{ py: 10, display: 'grid', placeItems: 'center' }}>
      <CircularProgress size={28} />
    </Box>
  )
}

function Shell() {
  const { session, toast, busy, mode, toggleMode, page, setPage, clearToast } = useApp()
  const { streamState } = useLogs()
  const [navOpen, setNavOpen] = React.useState(false)
  const [showUserId, setShowUserId] = React.useState(false)
  const [batchProgress, setBatchProgress] = React.useState(null)

  React.useEffect(() => {
    let stop = false
    let hideTimer = null
    let hiddenSig = null
    const load = () => api.batchProgress().then((out) => {
      if (stop) return
      const p = out.progress
      const sig = JSON.stringify([p.running, p.done, p.total, p.message])
      // 完成态已自动隐藏过且内容没变 → 不再显示；新任务（running 或新内容）才恢复
      if (!p.running && sig === hiddenSig) return
      if (!stop) setBatchProgress(p)
      if (hideTimer) { clearTimeout(hideTimer); hideTimer = null }
      if (p.running) { hiddenSig = null; return }
      if (p.total > 0) {
        hiddenSig = sig
        hideTimer = setTimeout(() => {
          hideTimer = null
          if (!stop) setBatchProgress(null)
        }, 60000)
      }
    }).catch(() => {})
    load()
    const timer = setInterval(load, 3000)
    return () => { stop = true; clearInterval(timer); if (hideTimer) clearTimeout(hideTimer) }
  }, [])

  const current = PAGES.find((p) => p.key === page) || PAGES[0]
  const Comp = current.comp
  const loggedIn = !!session?.logged_in
  const streamOk = streamState === 'open'

  const navItems = PAGES.map((p) => (
    <ListItemButton
      key={p.key}
      selected={p.key === page}
      onClick={() => { setPage(p.key); setNavOpen(false) }}
      sx={{ py: 1 }}
    >
      <ListItemIcon sx={{ minWidth: 40, color: p.key === page ? 'primary.main' : 'inherit' }}>
        {p.icon}
      </ListItemIcon>
      <ListItemText
        primary={p.label}
        primaryTypographyProps={{ fontWeight: p.key === page ? 600 : 400 }}
      />
      {p.key === 'login' && streamState === 'closed' && (
        <Chip size="small" color="error" variant="outlined" label="断开" sx={{ height: 18, fontSize: 10 }} />
      )}
    </ListItemButton>
  ))

  const drawer = (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* 品牌区：Stella（前端名）+ 星光 logo */}
      <Toolbar variant="dense" sx={{ gap: 1.5, px: 2 }}>
        <Avatar sx={{ width: 30, height: 30, bgcolor: 'primary.main', fontSize: 15 }}>
          <AutoAwesomeIcon sx={{ fontSize: 17 }} />
        </Avatar>
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.2 }}>Stella</Typography>
          <Typography variant="caption" color="text.secondary" noWrap>
            舞萌 DX Web 控制台
          </Typography>
        </Box>
      </Toolbar>
      <Divider />
      <List sx={{ flex: 1, py: 1, display: 'flex', flexDirection: 'column', gap: '4px', '& > .MuiListItemButton-root': { flexGrow: 0 } }}>{navItems}</List>
      <Divider />
      {/* 底部：机台 + 主题（MD3：左对齐、16px 垂直节奏） */}
      <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 /* 16px */ }}>
        {/* 机台 */}
        <Box>
          <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
            机台
          </Typography>
          <Typography variant="body2" sx={{ fontFamily: 'Consolas, monospace', wordBreak: 'break-all' }}>
            {session?.machine?.client_id || '（未配置 CLIENT_ID）'}
          </Typography>
        </Box>

        {/* 主题切换：MD3 Icon Button —— 图标即语义（浅色态显示月亮=点去深色），无需文字说明 */}
        <Stack direction="row" alignItems="center">
          <Tooltip title={mode === 'dark' ? '切换到浅色' : '切换到深色'}>
            <IconButton
              onClick={toggleMode}
              sx={{
                width: 40, height: 40, borderRadius: '9999px',
                bgcolor: 'surfaceContainerHighest',
                '&:hover': { bgcolor: 'outlineVariant' },
              }}
            >
              {mode === 'dark'
                ? <LightModeIcon sx={{ fontSize: 20, color: 'onSurface' }} />
                : <DarkModeIcon sx={{ fontSize: 20, color: 'onSurface' }} />}
            </IconButton>
          </Tooltip>
        </Stack>
      </Box>
    </Box>
  )

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh' }}>
      {/* ---- 常驻侧边栏（桌面端） ---- */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          width: NAV_W,
          flexShrink: 0,
          '& .MuiDrawer-paper': {
            width: NAV_W,
            boxSizing: 'border-box',
            borderRight: '1px solid',
            borderColor: 'divider',
            backgroundColor: 'surfaceContainerLow',
          },
        }}
        open
      >
        {drawer}
      </Drawer>

      {/* ---- 临时抽屉（移动端） ---- */}
      <Drawer
        variant="temporary"
        open={navOpen}
        onClose={() => setNavOpen(false)}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { width: NAV_W, boxSizing: 'border-box' },
        }}
      >
        {drawer}
      </Drawer>

      {/* ---- 主区 ---- */}
      <Box component="main" sx={{ flexGrow: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <AppBar
          position="sticky"
          elevation={0}
          color="default"
          sx={{
            borderBottom: '1px solid',
            borderColor: 'divider',
            backgroundColor: 'transparent',
            backgroundImage: (theme) => theme.palette.mode === 'dark'
              ? 'linear-gradient(180deg, rgba(22,29,39,.62), rgba(22,29,39,.42))'
              : 'linear-gradient(180deg, rgba(255,255,255,.72), rgba(247,249,252,.5))',
            backdropFilter: 'blur(18px)',
          }}
        >
          <Toolbar variant="dense" sx={{ gap: 1.5 }}>
            <IconButton
              edge="start"
              onClick={() => setNavOpen(true)}
              sx={{ display: { md: 'none' } }}
            >
              <MenuIcon />
            </IconButton>
            <Typography variant="h6" sx={{ flexGrow: 1, fontWeight: 600, fontSize: 18 }}>
              {current.label}
            </Typography>
            {batchProgress?.total > 0 && (
              <StatusChip
                ok={batchProgress.running ? undefined : true}
                tone={batchProgress.running ? 'warning' : undefined}
                ellipsis
                sx={{ maxWidth: { xs: 170, sm: 260 } }}
                title={`${batchProgress.message || '批量任务'} · ${batchProgress.done}/${batchProgress.total}`}
              >
                {`${batchProgress.message || '批量任务'} · ${batchProgress.done}/${batchProgress.total}`}
              </StatusChip>
            )}
            <BusyChip busy={busy} />
            <Tooltip title={streamOk ? '实时日志（已连接）' : streamState === 'connecting' ? '实时日志（连接中）' : '实时日志（未连接）'}>
              <IconButton size="small" onClick={() => setPage('login')}>
                <Badge variant="dot" color={streamOk ? 'success' : streamState === 'connecting' ? 'warning' : 'error'} overlap="circular">
                  <TerminalIcon fontSize="small" />
                </Badge>
              </IconButton>
            </Tooltip>
            <Tooltip title={mode === 'dark' ? '切换到浅色' : '切换到深色'}>
              <IconButton size="small" onClick={toggleMode} sx={{ display: { md: 'none' } }}>
                {mode === 'dark' ? <LightModeIcon fontSize="small" /> : <DarkModeIcon fontSize="small" />}
              </IconButton>
            </Tooltip>
            <StatusChip ok={loggedIn} onClick={loggedIn ? () => setShowUserId((value) => !value) : undefined}
              ellipsis sx={{ maxWidth: 150 }} title={loggedIn ? `ID ${session.user_id} · ${session.preview?.userName || '未命名'}` : '未登录'}>
              {loggedIn
                ? (showUserId ? `ID ${session.user_id}` : (session.preview?.userName || '未命名'))
                : '未登录'}
            </StatusChip>
          </Toolbar>
          {busy && <LinearProgress color="secondary" />}
        </AppBar>

        {API_QUERY_FOREIGN && (
          <Alert
            severity="warning"
            sx={{ borderRadius: 0 }}
            action={
              <Button
                size="small"
                color="inherit"
                onClick={clearQueryApi}
                sx={{ whiteSpace: 'nowrap' }}
              >
                移除 ?api=
              </Button>
            }
          >
            当前后端目标主机为 {API_HOST}，由 URL 参数 ?api= 指定；登录凭据与写操作将发送到该主机。
          </Alert>
        )}

        <Container maxWidth="xl" sx={{ py: 3, px: { xs: 2, sm: 3 }, flex: 1, overflowX: 'hidden' }}>
          <React.Suspense fallback={<PageFallback />}>
            <Comp />
          </React.Suspense>
        </Container>
      </Box>

      <Snackbar
        key={toast?.id}
        open={!!toast}
        autoHideDuration={toast?.kind === 'error' ? 8000 : 4000}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        onClose={(event, reason) => {
          if (reason === 'clickaway') return
          clearToast()
        }}
      >
        <Alert
          severity={toast?.kind || 'info'}
          variant="filled"
          sx={{ width: '100%' }}
          onClose={clearToast}
        >
          {toast?.text}
        </Alert>
      </Snackbar>
    </Box>
  )
}

// ★ AppProvider 只由 main.jsx 提供一次（同时喂 ThemeProvider 和 Shell）。
//   这里再包一层会出现两个独立 context：Shell 读内层、ThemeProvider 读外层，
//   切主题时只有内层变 —— 外层 mode 不动，主题永远不切换。
export default function App() {
  return <Shell />
}
