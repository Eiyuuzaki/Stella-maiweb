// 账号数据快照查看器 —— 读 data/<userId>.json。
import React from 'react'
import {
  Alert, Box, Chip, Paper, Stack, Typography,
  Table, TableBody, TableCell, TableHead, TableRow, Pagination,
} from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import { useApp } from './store.jsx'
import { api, fmtSize, fmtTime } from './api.js'
import { Section, StatusChip } from './components.jsx'
import { NeedLogin } from './UpsertPage.jsx'

const NODE_NAMES = {
  userData: '用户基础数据',
  userExtend: '扩展数据',
  userOption: '选项设置',
  userCharacterList: '角色列表',
  userMapList: '地图进度',
  userLoginBonusList: '登录奖励',
  userRatingList: 'Rating',
  userItemList: '道具',
  userMusicDetailList: '曲目成绩（按 musicId+level）',
  userCourseList: '段位课程',
  userChargeList: '功能票券',
  userFavoriteList: '收藏',
  userActivityList: '活动',
  userMissionDataList: '任务',
  userIntimateList: '好友亲密',
  userShopItemStockList: '商店库存',
  userFavoritemusicList: '收藏音乐',
  userKaleidxScopeList: 'KaleidxScope 门',
  userGhost: '幽灵对战',
}

export default function SnapshotPage() {
  const { session, act, notify } = useApp()
  const [saved, setSaved] = React.useState(null)
  const [viewed, setViewed] = React.useState(null)
  const [node, setNode] = React.useState('userData')
  const [currentBusy, setCurrentBusy] = React.useState(false)
  const [savedBusy, setSavedBusy] = React.useState(null)
  const [viewVersion, setViewVersion] = React.useState(0)
  const viewSeq = React.useRef(0)
  const savedSeq = React.useRef(0)
  const sessionRef = React.useRef(session)
  React.useEffect(() => { sessionRef.current = session }, [session])
  const userId = session?.user_id

  // MF-07/SF-24：存档读取不受登录门控；账号变化时清空已查看内容并作废在途请求，避免展示旧账号快照。
  React.useEffect(() => {
    ++viewSeq.current
    setViewed(null)
    // 在途请求被作废时其 seq 守卫会跳过 busy 清理，这里同步复位防 busy 卡死
    setCurrentBusy(false)
    setSavedBusy(null)
  }, [userId, session?.logged_in])

  // SF-25：存档列表使用独立序号，较晚发起的请求优先落地。
  async function refreshSaved() {
    const seq = ++savedSeq.current
    const out = await act(() => api.snapshots(), { refresh: false })
    if (seq === savedSeq.current && out) setSaved(out.result)
  }

  // SF-25：会话快照与存档查看共用序号；会话请求还须确认账号未变化。
  async function loadCurrent() {
    if (!session?.logged_in) {
      notify('info', '登录后才能刷新当前会话快照。')
      return
    }
    const requestUserId = session?.user_id
    const seq = ++viewSeq.current
    setCurrentBusy(true)
    const out = await act(() => api.snapshot(), { refresh: false })
    if (seq === viewSeq.current && requestUserId === sessionRef.current?.user_id && sessionRef.current?.logged_in && out) {
      setViewed({ source: 'session', user_id: requestUserId, data: out.result })
      setViewVersion((v) => v + 1)
      setNode((prev) => (out.result?.nodes?.[prev] !== undefined ? prev : 'userData'))
    }
    if (seq === viewSeq.current) setCurrentBusy(false)
  }

  // SF-25：发起存档查看会使更早的会话快照请求失效。
  async function viewSaved(savedUserId) {
    const seq = ++viewSeq.current
    setSavedBusy(savedUserId)
    const out = await act(() => api.savedSnapshot(savedUserId), { refresh: false })
    if (seq === viewSeq.current && out) {
      setViewed({ source: 'saved', user_id: savedUserId, data: out.result })
      setViewVersion((v) => v + 1)
      setNode('userData')
    }
    if (seq === viewSeq.current) setSavedBusy(null)
  }

  // MF-07：存档列表不受登录门控，挂载即加载；登录态变化时再刷新（savedSeq 防竞态）。
  React.useEffect(() => {
    refreshSaved()
  }, [session?.logged_in])

  // 渲染期账号校验：账号切换后 effect 清理前的一帧也不展示旧账号会话快照
  const visibleViewed = viewed && (viewed.source === 'saved' || viewed.user_id === userId) ? viewed : null
  const viewedData = visibleViewed?.data
  const title = visibleViewed?.source === 'saved'
    ? `存档快照 · userId ${visibleViewed.user_id}`
    : '当前会话快照'
  const statusLabel = visibleViewed?.source === 'saved' ? '存档快照' : '当前会话'
  const activeUserId = visibleViewed?.source === 'saved' ? visibleViewed.user_id : userId

  return (
    <Box>
      <Section
        title={title}
        subtitle={visibleViewed?.source === 'saved'
          ? '正在查看本地存档数据'
          : '登录时抓取的 19 个节点基线数据（上传成绩 / 解锁 / 用票的差分前提）'}
        right={
          <Stack direction="row" spacing={1}>
            <StatusChip ok={!!viewedData}>{viewedData ? statusLabel : '未抓取'}</StatusChip>
            <Chip
              size="small"
              variant="outlined"
              label="刷新"
              onClick={loadCurrent}
              disabled={!session?.logged_in || currentBusy || savedBusy !== null}
              icon={<RefreshIcon />}
            />
          </Stack>
        }
      >
        {!viewedData ? (
          <Alert severity={session?.logged_in ? 'info' : 'warning'}>
            {session?.logged_in
              ? '当前会话没有快照（登录时可能没勾「登录后抓取结算快照」）。点右上角「刷新」现在抓一份。'
              : '登录后可刷新当前会话快照；也可以在下方查看已存档的数据。'}
          </Alert>
        ) : (
          <>
            {viewedData.failed?.length > 0 && (
              <Alert severity="warning" sx={{ mb: 1.5 }}>
                {viewedData.failed.length} 个节点抓取失败：
                {viewedData.failed.map((f) => f.node).join('、')}
              </Alert>
            )}
            <NodeSummary summary={viewedData.summary} active={node} onPick={setNode} />
            <Box sx={{ mt: 2 }}>
              <Typography variant="subtitle2" sx={{ mb: 1 }}>
                {node} · {NODE_NAMES[node] || ''}
              </Typography>
              {/* SF-23：节点及来源身份变化时重建分页视图，防止沿用旧页码。 */}
              <NodeView
                key={`${node}:${visibleViewed?.source}:${activeUserId}:${viewVersion}`}
                value={viewedData.nodes?.[node]}
              />
            </Box>
          </>
        )}
      </Section>

      <NeedLogin
        title="数据快照"
        desc="查看账号在服务器上的完整基线数据 —— 19 个节点（角色、地图、Rating、道具、曲目成绩、票券、KaleidxScope 门…）。登录时抓取的快照会存到 Astral/data/<userId>.json，供上传成绩作差分基线；下方是已存档的数据，未登录也能浏览。"
      />

      <Section
        title="本地存档"
        subtitle="Astral/data/<userId>.json —— GetNeedUserData 抓完会自动落盘（覆盖式）"
      >
        {!saved?.length ? (
          <Alert severity="info">data/ 目录下还没有任何存档。</Alert>
        ) : (
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>userId</TableCell>
                <TableCell align="right">大小</TableCell>
                <TableCell align="right">修改时间</TableCell>
                <TableCell align="right">操作</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {saved.map((s) => (
                <TableRow key={s.user_id}>
                  <TableCell sx={{ fontFamily: 'monospace' }}>{s.user_id}</TableCell>
                  <TableCell align="right">{fmtSize(s.size)}</TableCell>
                  <TableCell align="right">{fmtTime(s.mtime)}</TableCell>
                  <TableCell align="right">
                    <Chip
                      size="small"
                      variant="outlined"
                      label="查看"
                      disabled={savedBusy !== null || currentBusy}
                      onClick={() => viewSaved(s.user_id)}
                    />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Section>
    </Box>
  )
}

function NodeSummary({ summary, active, onPick }) {
  const entries = Object.entries(summary || {}).sort((a, b) => b[1] - a[1])
  return (
    <Stack direction="row" spacing={0.75} flexWrap="wrap" sx={{ gap: 0.75 }}>
      {entries.map(([k, v]) => (
        <Chip
          key={k}
          size="small"
          label={`${k} · ${v}`}
          color={k === active ? 'primary' : 'default'}
          variant={k === active ? 'filled' : 'outlined'}
          onClick={() => onPick(k)}
        />
      ))}
    </Stack>
  )
}

function NodeView({ value }) {
  const { logColors } = useApp()
  const [page, setPage] = React.useState(0)
  const per = 50
  const rows = Array.isArray(value)
    ? value
    : Array.isArray(value?.userMusicList) ? value.userMusicList
    : Array.isArray(value?.userItemList) ? value.userItemList
    : null

  // SF-23：数据身份变化时回到第一页，并确保页码不超过新数据范围。
  const pages = rows ? Math.max(1, Math.ceil(rows.length / per)) : 1
  React.useEffect(() => {
    setPage(0)
  }, [value])
  React.useEffect(() => {
    setPage((oldPage) => Math.min(oldPage, pages - 1))
  }, [pages])

  if (value == null) return <Alert severity="warning">该节点没有数据。</Alert>
  if (rows) {
    const safePage = Math.min(page, pages - 1)
    const slice = rows.slice(safePage * per, safePage * per + per)
    const start = rows.length ? safePage * per + 1 : 0
    const end = Math.min(rows.length, (safePage + 1) * per)
    return (
      <Box>
        <Stack direction="row" spacing={1} alignItems="center" sx={{ mb: 1, flexWrap: 'wrap' }}>
          <Chip size="small" variant="outlined" label={`第 ${start}–${end} / 共 ${rows.length} 条`} />
          <Pagination
            count={pages}
            page={safePage + 1}
            onChange={(_, valuePage) => setPage(valuePage - 1)}
            size="small"
          />
        </Stack>
        <Paper variant="outlined" sx={{
          p: 1, maxHeight: 420, overflow: 'auto', bgcolor: logColors.panelBg,
          borderColor: logColors.panelBorder,
          fontFamily: 'Consolas, monospace', fontSize: 11.5, whiteSpace: 'pre',
        }}>
          {JSON.stringify(slice, null, 2)}
        </Paper>
      </Box>
    )
  }
  return (
    <Paper variant="outlined" sx={{
      p: 1, maxHeight: 420, overflow: 'auto', bgcolor: logColors.panelBg,
      borderColor: logColors.panelBorder,
      fontFamily: 'Consolas, monospace', fontSize: 11.5, whiteSpace: 'pre',
    }}>
      {JSON.stringify(value, null, 2)}
    </Paper>
  )
}
