#!/usr/bin/env node
/**
 * mock/server.mjs —— Astral Web UI 的独立 mock 后端
 * ============================================================================
 *
 * 纯 Node 零依赖，覆盖 src/api.js 的全部路由：
 * health、status、login、logout、logout/force、upsert、upsert/verify、
 * batch/progress、unlock、unlock/plan、charge/list、charge/game、charge/buy、
 * charge/use、snapshot、
 * snapshots、snapshot/:id、config、config/write、authv1、reincarnate、
 * score/chart、score/derive、delivery/list、delivery/download、stream。
 *
 * 已知差异：假数据是静态构造的；derive 是启发式近似，不是真实求解器；
 * verify 只回显核对结果，不查询真实落库；ChargeGuard 是简化模型；
 * 快照是静态构造；SSE 只推送本进程日志。
 *
 * 用来：
 *   - 不装 Python / 不准备 Astral 工程也能开发前端界面
 *   - 演示交互、给 CI 跑冒烟测试
 *
 * 启动：
 *   npm run mock                          # 默认 127.0.0.1:8765
 *   node mock/server.mjs --port 9000      # 指定端口
 *
 * 返回的全部是假数据 —— 不会真的连任何服务器。
 */

import http from 'node:http'
import { URL } from 'node:url'

const argv = process.argv.slice(2)
const portIdx = argv.indexOf('--port')
const PORT = Number(portIdx >= 0 ? argv[portIdx + 1] : 8765) || 8765
const HOST = '127.0.0.1'

const MACHINE = {
  client_id: 'A63E01DEMO01',
  region_id: 1,
  place_id: 1000,
  place_name: 'Mock 店铺',
  region_name: 'Mock 区域',
}

function makeKeychip(clientId, placeId) {
  return clientId.slice(0, 4) + '-' + clientId.slice(4) + String(placeId)
}

// ---- 内存状态 --------------------------------------------------------------
const state = {
  loggedIn: false,
  continuable: false,
  userId: 0,
  loginDt: 0,
  progress: { running: false, done: 0, total: 0, message: '' },
  charges: [
    { chargeId: 2, stock: 0, purchaseDate: '', validDate: '', extNum1: 0 },
    { chargeId: 3, stock: 0, purchaseDate: '', validDate: '', extNum1: 0 },
    { chargeId: 5, stock: 0, purchaseDate: '', validDate: '', extNum1: 0 },
  ],
  chargeRead: false,       // ChargeGuard：查过票券才允许买
  purchased: [],           // ChargeGuard：同进程已买过的 chargeId
  logs: [],                // SSE 历史
  snapshot: null,
}

const subscribers = new Set()

// ---- 工具 ------------------------------------------------------------------
const ok = (obj) => JSON.stringify({ ok: true, ...obj })
const fail = (code, message, status = 400) =>
  JSON.stringify({ ok: false, code, message })

function log(text) {
  state.logs.push({ ts: Date.now() / 1000, level: 'info', text })
  if (state.logs.length > 500) state.logs.shift()

  const item = state.logs[state.logs.length - 1]
  for (const fn of subscribers) {
    try { fn(item) } catch { /* 连接已断 */ }
  }
}

function session() {
  return {
    logged_in: state.loggedIn,
    user_id: state.userId,
    login_dt: state.loginDt,
    preview: state.loggedIn
      ? {
          userId: state.userId,
          userName: 'MockPlayer',
          playerRating: 15234,
          lastPlayVersion: '1.56.00',
          isLogin: true,
          loginDeltaTime: 0,
        }
      : null,
    machine: {
      ...MACHINE,
      ready: true,
    },
  }
}

function bodyError(code, message, status = 400) {
  const error = new Error(message)
  error.status = status
  error.code = code
  return error
}

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const limit = 10 * 1024 * 1024
    let total = 0
    let tooLarge = false

    req.on('data', (chunk) => {
      if (tooLarge) return

      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buffer.length
      if (total > limit) {
        tooLarge = true
        chunks.length = 0
        return
      }
      chunks.push(buffer)
    })

    req.on('error', reject)

    req.on('end', () => {
      if (tooLarge) {
        reject(bodyError('payload_too_large', '请求体超过 10 MiB 限制', 413))
        return
      }

      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw) {
        resolve({})
        return
      }

      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        reject(bodyError('bad_json', '请求体不是合法 JSON', 400))
        return
      }

      if (!isObject(parsed)) {
        reject(bodyError('bad_json', '请求体必须是 JSON 对象', 400))
        return
      }

      resolve(parsed)
    })
  })
}

function fakeSnapshot() {
  return {
    _userId: state.userId,
    _failed: [],
    userData: [{ userId: state.userId, userName: 'MockPlayer', playCount: 1257, currentPlay: 185, playerRating: 15234, point: 88000, totalPoint: 231000 }],
    userExtend: [{ userId: state.userId, categoryIndex: 2022, musicIndex: 10, extraFlag: 1721 }],
    userOption: [{ userId: state.userId, selectionCategory: 0 }],
    userCharacterList: Array.from({ length: 5 }, (_, i) => ({
      characterId: [395, 101, 400402, 400401, 200401][i],
      level: [3800, 4455, 134, 134, 134][i],
      awakening: [5, 5, 3, 3, 3][i],
    })),
    userMapList: Array.from({ length: 104 }, (_, i) => ({ mapId: 550001 + (i % 3), distance: 1424000 + i * 100 })),
    userLoginBonusList: [],
    userRatingList: [{ ratingList: [{ musicId: 11414, level: 4, achievement: 1008413, deluxscore: 906 }] }],
    userItemList: Array.from({ length: 1070 }, (_, i) => ({ itemKind: 5, itemId: 1000 + i, stock: 1, isValid: true })),
    userMusicDetailList: Array.from({ length: 739 }, (_, i) => ({
      musicId: 1 + i, level: 3, playCount: 3, achievement: 980000 + i, deluxscoreMax: 850,
      scoreRank: 12, comboStatus: 1, syncStatus: 1,
    })),
    userCourseList: [],
    userChargeList: state.charges,
    userFavoriteList: [],
    userActivityList: [],
    userMissionDataList: [],
    userIntimateList: [],
    userShopItemStockList: [],
    userFavoritemusicList: [],
    userKaleidxScopeList: Array.from({ length: 8 }, (_, i) => ({
      gateId: i + 1, isGateFound: true, isKeyFound: i < 3, isClear: i < 2,
      totalRestLife: 0, totalAchievement: 970000, totalDeluxscore: 780,
      bestAchievement: 1005000, bestDeluxscore: 880,
      bestAchievementDate: '2026-10-01 12:00:00.0', bestDeluxscoreDate: '2026-10-01 12:00:00.0',
      playCount: 12, clearDate: '2026-10-01 12:30:00.0', lastPlayDate: '2026-10-10 20:00:00.0',
      isInfoWatched: true,
    })),
    userGhost: [],
  }
}

function clearSession() {
  state.loggedIn = false
  state.continuable = false
  state.userId = 0
  state.loginDt = 0
  state.snapshot = null
  state.chargeRead = false
  state.purchased = []
}

// ---- 路由 ------------------------------------------------------------------
async function handleRequest(req, res) {
  const json = (code, body) => {
    // ★ 防御：同一请求二次响应直接忽略（PS5.1 等客户端的 100-continue 预发送
    //   曾让兜底 404 二次 writeHead 崩掉整个 mock 进程）
    if (res.headersSent || res.writableEnded) return
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(body)
  }

  const url = new URL(req.url, `http://${HOST}:${PORT}`)
  const p = url.pathname
  const method = req.method

  // CORS（只允许本机开发 origin）
  const origin = req.headers.origin
  if (origin && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
  if (method === 'OPTIONS') {
    res.writeHead(204)
    return res.end()
  }

  // ---- SSE ----
  if (p === '/api/stream' && method === 'GET') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.write('event: hello\ndata: {}\n\n')
    for (const l of state.logs.slice(-100)) {
      res.write('data: ' + JSON.stringify(l) + '\n\n')
    }

    let cleaned = false
    const onLog = (l) => {
      try { res.write('data: ' + JSON.stringify(l) + '\n\n') } catch { /* 连接已断 */ }
    }
    const timer = setInterval(() => {
      try { res.write(': ping\n\n') } catch { /* 连接已断 */ }
    }, 15000)
    const cleanup = () => {
      if (cleaned) return
      cleaned = true
      clearInterval(timer)
      subscribers.delete(onLog)
    }

    subscribers.add(onLog)
    res.on('close', cleanup)
    return
  }

  // ---- 健康 / 状态 ----
  if (p === '/api/health') {
    return json(200, ok({
      astral_root: '(mock)',
      astral: 'mock',
      session: session(),
    }))
  }
  if (p === '/api/status') {
    return json(200, ok({ session: session() }))
  }

  // ---- 登录 / 登出 ----
  if (p === '/api/login' && method === 'POST') {
    const body = await readBody(req)
    if (hasOwn(body, 'qr') && typeof body.qr !== 'string') {
      return json(400, fail('bad_request', '二维码必须是字符串', 400))
    }

    const isContinue = body.is_continue === true
    if (isContinue) {
      if (state.loggedIn) {
        return json(200, ok({
          result: {
            user_id: state.userId,
            login_dt: state.loginDt,
            login_id: state.loginDt * 1000,
            preview: session().preview,
          },
          session: session(),
        }))
      }
      if (state.continuable && state.userId) {
        state.loggedIn = true
        state.continuable = false
        state.loginDt = Math.floor(Date.now() / 1000)
        return json(200, ok({
          result: {
            user_id: state.userId,
            login_dt: state.loginDt,
            login_id: state.loginDt * 1000,
            preview: session().preview,
          },
          session: session(),
        }))
      }
      return json(409, fail('no_continuable_session', '没有可续关的会话：请先扫码登录', 409))
    }

    const qr = body.qr || ''
    log('=== ParseQRCode 开始运行 ===')
    log('  [接口说明] 解析二维码并换取 userId 与 token。')
    log('  [位置参数] (qr 长度 ' + qr.length + ')')
    if (state.loggedIn) {
      log('[错误] 已登录，请先登出')
      return json(409, fail('already_logged_in', '已登录：请先登出再扫码新账号', 409))
    }
    if (!qr) {
      log('[错误] 二维码为空')
      return json(400, fail('bad_request', '二维码不能为空', 400))
    }
    log('  [运行结果] 成功 tuple(2 项)（耗时 42 ms）')
    log('=== ParseQRCode 运行结束 ===')
    log('=== Ping 开始运行 ===')
    log('  [运行结果] 成功 True（耗时 11 ms）')
    log('=== Ping 运行结束 ===')

    state.loggedIn = true
    state.continuable = false
    state.userId = 10000000 + Math.floor(Math.random() * 89999999)
    state.loginDt = Math.floor(Date.now() / 1000)
    state.snapshot = null

    const result = {
      user_id: state.userId,
      login_dt: state.loginDt,
      login_id: state.loginDt * 1000,
      preview: session().preview,
    }
    if (body.pull_snapshot !== false) {
      log('=== GetNeedUserData 开始运行 ===')
      state.snapshot = fakeSnapshot()
      result.snapshot_summary = Object.fromEntries(
        Object.entries(state.snapshot)
          .filter(([k]) => !k.startsWith('_'))
          .map(([k, v]) => [k, Array.isArray(v) ? v.length : v && typeof v === 'object' ? 1 : 0]),
      )
      result.snapshot_failed = []
      log('  [运行结果] 成功 dict(' + Object.keys(result.snapshot_summary).length + ' 键)（耗时 812 ms）')
      log('=== GetNeedUserData 运行结束 ===')
    }
    log('=== UserLogin 开始运行 ===')
    log('  [运行结果] 成功 UserLoginResponseVO(5 字段)（耗时 168 ms）')
    log('=== UserLogin 运行结束 ===')
    return json(200, ok({ result, session: session() }))
  }

  if (p === '/api/logout' && method === 'POST') {
    const body = await readBody(req)
    log('=== UserLogout 开始运行 ===')
    const was = state.loggedIn
    const continueSession = body.continue_session === true

    if (continueSession && state.loggedIn) {
      state.loggedIn = false
      state.continuable = true
      log('  [运行结果] 成功 True（保留会话以便续关，耗时 55 ms）')
      log('=== UserLogout 运行结束 ===')
      return json(200, ok({
        result: { logged_out: true, continue_session: true, error: '' },
        session: session(),
      }))
    }

    clearSession()
    log('  [运行结果] 成功 True（耗时 55 ms）')
    log('=== UserLogout 运行结束 ===')
    return json(200, ok({
      result: { logged_out: was, continue_session: false, error: '' },
      session: session(),
    }))
  }

  if (p === '/api/logout/force' && method === 'POST') {
    await readBody(req) // 消费请求体，避免 keep-alive 连接残留
    const was = state.loggedIn
    clearSession()
    return json(200, ok({
      result: { forced: true, logged_out: was, error: '' },
      session: session(),
    }))
  }

  const needLogin = () => {
    if (state.loggedIn) return null
    return json(409, fail('not_logged_in', '尚未登录：请先扫码登录', 409))
  }

  // ---- 成绩核对 ----
  if (p === '/api/upsert/verify' && method === 'POST') {
    const denied = needLogin()
    if (denied) return denied
    const body = await readBody(req)
    if (!Array.isArray(body.plays)) {
      return json(400, fail('bad_request', 'plays 必须是数组', 400))
    }
    for (const play of body.plays) {
      if (!isObject(play) || !Number.isFinite(play.music_id) || !Number.isFinite(play.music_level)) {
        return json(400, fail('bad_request', 'plays 中每项必须包含有限数 music_id 和 music_level', 400))
      }
    }
    return json(200, ok({
      result: {
        user_id: Number(body.user_id) || state.userId,
        checked: body.plays.length,
        verified: body.plays.map((play) => ({
          music_id: play.music_id,
          music_level: play.music_level,
          achievement: play.achievement ?? null,
          found: true,
          matches: true,
        })),
      },
    }))
  }

  // ---- 批处理进度 ----
  if (p === '/api/batch/progress' && method === 'GET') {
    return json(200, ok({ progress: state.progress }))
  }
  if (p === '/api/batch/progress' && method === 'POST') {
    const body = await readBody(req)
    if (hasOwn(body, 'running') && typeof body.running !== 'boolean') {
      return json(400, fail('bad_request', 'running 必须是布尔值', 400))
    }
    if (hasOwn(body, 'done') && (!Number.isFinite(body.done) || body.done < 0)) {
      return json(400, fail('bad_request', 'done 必须是大于等于 0 的有限数', 400))
    }
    if (hasOwn(body, 'total') && (!Number.isFinite(body.total) || body.total < 0)) {
      return json(400, fail('bad_request', 'total 必须是大于等于 0 的有限数', 400))
    }
    if (hasOwn(body, 'message') && typeof body.message !== 'string') {
      return json(400, fail('bad_request', 'message 必须是字符串', 400))
    }
    if (hasOwn(body, 'running')) state.progress.running = body.running
    if (hasOwn(body, 'done')) state.progress.done = Math.floor(body.done)
    if (hasOwn(body, 'total')) state.progress.total = Math.floor(body.total)
    if (hasOwn(body, 'message')) state.progress.message = body.message
    return json(200, ok({ progress: state.progress }))
  }

  // ---- 成绩图表与推导 ----
  if (p === '/api/score/chart' && method === 'POST') {
    const body = await readBody(req)
    if (!Number.isFinite(body.music_id) || !Number.isInteger(body.music_id) || body.music_id <= 0) {
      return json(400, fail('bad_request', 'music_id 必须是有限正整数', 400))
    }
    if (!Number.isFinite(body.level) || !Number.isInteger(body.level) || body.level < 0) {
      return json(400, fail('bad_request', 'level 必须是大于等于 0 的有限整数', 400))
    }

    const musicId = body.music_id
    const counts = {
      tap: 400 + (musicId % 200),
      hold: 20 + (musicId % 30),
      slide: 30 + (musicId % 40),
      touch: 10 + (musicId % 20),
      break: 5 + (musicId % 10),
    }
    const total = Object.values(counts).reduce((sum, value) => sum + value, 0)
    return json(200, ok({
      result: {
        music_id: musicId,
        base_id: musicId % 10000,
        level: body.level,
        title: 'Mock 谱面 ' + musicId,
        chart_type: musicId >= 10000 ? 'dx' : 'standard',
        level_text: String(body.level),
        counts,
        total,
      },
    }))
  }

  if (p === '/api/score/derive' && method === 'POST') {
    const body = await readBody(req)
    const keys = ['tap', 'hold', 'slide', 'touch', 'break']
    if (!isObject(body.counts) || keys.some((key) =>
      !Number.isFinite(body.counts[key]) ||
      !Number.isInteger(body.counts[key]) ||
      body.counts[key] < 0
    )) {
      return json(400, fail('bad_request', 'counts 必须包含 tap、hold、slide、touch、break 五个非负有限整数', 400))
    }
    if (!Number.isFinite(body.target_achievement_pct) ||
        body.target_achievement_pct <= 0 ||
        body.target_achievement_pct > 101) {
      return json(400, fail('bad_request', 'target_achievement_pct 必须大于 0 且小于等于 101', 400))
    }
    if (hasOwn(body, 'limit') && !Number.isFinite(body.limit)) {
      return json(400, fail('bad_request', 'limit 必须是有限数', 400))
    }
    if (hasOwn(body, 'target_dx') &&
        body.target_dx !== null &&
        !Number.isFinite(body.target_dx)) {
      return json(400, fail('bad_request', 'target_dx 必须是有限数或 null', 400))
    }

    const pct = body.target_achievement_pct
    const limit = hasOwn(body, 'limit')
      ? Math.max(1, Math.min(10, Math.floor(body.limit)))
      : 5
    const total = keys.reduce((sum, key) => sum + body.counts[key], 0)

    const allocate = (target, available) => {
      const entries = keys.map((key) => ({ key, value: available[key] }))
      const availableTotal = entries.reduce((sum, item) => sum + item.value, 0)
      let remaining = Math.min(Math.max(0, Math.round(target)), availableTotal)
      const result = Object.fromEntries(keys.map((key) => [key, 0]))
      if (!remaining || !availableTotal) return result

      const raw = entries.map((item) => ({
        ...item,
        exact: remaining * item.value / availableTotal,
      }))
      for (const item of raw) {
        result[item.key] = Math.min(item.value, Math.floor(item.exact))
      }
      let left = remaining - Object.values(result).reduce((sum, value) => sum + value, 0)
      raw.sort((a, b) => (b.exact - Math.floor(b.exact)) - (a.exact - Math.floor(a.exact)))
      while (left > 0) {
        let changed = false
        for (const item of raw) {
          if (left <= 0) break
          if (result[item.key] < item.value) {
            result[item.key] += 1
            left -= 1
            changed = true
          }
        }
        if (!changed) break
      }
      return result
    }

    const makeMatrix = () => {
      const matrix = Object.fromEntries(keys.map((key) => [key, {
        CriticalPerfect: body.counts[key],
        Perfect: 0,
        Great: 0,
        Good: 0,
        Miss: 0,
      }]))

      if (pct >= 101 || total === 0) return matrix

      if (pct >= 100.5) {
        // AP 区间按聚合 CP 比例计算 Perfect 数，并按音符物量分配（包含 Break）。
        // 100.5 < pct < 101 且 total>=2 时钳位在 [1, total-1]：至少 1 个 Perfect、至少 1 个 CP。
        let perfectTotal = Math.min(total, Math.max(1, Math.round(total * (101 - pct) * 2)))
        if (pct > 100.5 && total >= 2) {
          perfectTotal = Math.min(total - 1, Math.max(1, perfectTotal))
        }
        const allocation = allocate(perfectTotal, body.counts)
        for (const key of keys) {
          matrix[key].Perfect = allocation[key]
          matrix[key].CriticalPerfect = body.counts[key] - allocation[key]
        }
        return matrix
      }

      const deficit = Math.max(0, (100.5 - pct) / 100)
      const missTotal = Math.round(total * deficit * 0.6)
      const greatTotal = Math.round(total * deficit * 0.3)
      const goodTotal = Math.round(total * deficit * 0.1)
      const assigned = Object.fromEntries(keys.map((key) => [key, 0]))

      const assign = (field, amount) => {
        const available = Object.fromEntries(keys.map((key) => [
          key,
          body.counts[key] - assigned[key],
        ]))
        const allocation = allocate(amount, available)
        for (const key of keys) {
          matrix[key][field] = allocation[key]
          assigned[key] += allocation[key]
          matrix[key].CriticalPerfect = body.counts[key] - assigned[key]
        }
      }

      assign('Miss', missTotal)
      assign('Great', greatTotal)
      assign('Good', goodTotal)
      if (pct < 100.5
        && total > 0
        && keys.every((key) => matrix[key].Miss === 0
          && matrix[key].Great === 0
          && matrix[key].Good === 0)) {
        const key = keys.find((name) => matrix[name].CriticalPerfect > 0)
        if (key) {
          matrix[key].CriticalPerfect -= 1
          matrix[key].Great += 1
        }
      }
      return matrix
    }

    const moveOneToPerfect = (matrix, key) => {
      if (matrix[key] && matrix[key].CriticalPerfect > 0) {
        matrix[key].CriticalPerfect -= 1
        matrix[key].Perfect += 1
        return true
      }
      return false
    }

    const countCriticalPerfect = (matrix) => keys.reduce((sum, key) => (
      sum + matrix[key].CriticalPerfect
    ), 0)

    // 候选行扰动（CP→Perfect）必须保持达成率自洽：
    // 101% 只允许全 CP；100.5% < pct < 101% 至少保留 1 个 CP（否则变全 Perfect）。
    const safeMoveOneToPerfect = (matrix, key) => {
      if (pct >= 101) return false
      if (pct > 100.5 && countCriticalPerfect(matrix) <= 1) return false
      return moveOneToPerfect(matrix, key)
    }

    const baseMatrix = makeMatrix()
    const rows = Array.from({ length: Math.min(limit, 3) }, (_, index) => {
      const judgeMatrix = Object.fromEntries(keys.map((key) => [
        key,
        { ...baseMatrix[key] },
      ]))
      if (index >= 1) safeMoveOneToPerfect(judgeMatrix, 'tap')
      if (index >= 2) safeMoveOneToPerfect(judgeMatrix, 'hold')
      const dxOf = (m) => keys.reduce((s, k) => s
        + m[k].CriticalPerfect * 3 + m[k].Perfect * 2 + m[k].Great * 1, 0)
      const judgesTotal = keys.reduce((totals, key) => {
        totals.cp += judgeMatrix[key].CriticalPerfect
        totals.perfect += judgeMatrix[key].Perfect
        totals.great += judgeMatrix[key].Great
        totals.good += judgeMatrix[key].Good
        totals.miss += judgeMatrix[key].Miss
        return totals
      }, { cp: 0, perfect: 0, great: 0, good: 0, miss: 0 })
      const dx = dxOf(judgeMatrix)
      return {
        judges_total: judgesTotal,
        judge_matrix: judgeMatrix,
        exact: false,
        verified: false,
        achievement_pct: pct,
        achievement_min_pct: Math.max(0, pct - 0.05),
        achievement_max_pct: Math.min(101, pct + 0.05),
        covers_target: true,
        error_pct: 0,
        dx,
        dx_min: Math.round(total * 3 * 0.9),
        dx_max: Math.round(total * 3),
      }
    })

    return json(200, ok({
      result: {
        music_id: Number(body.music_id),
        level: Number(body.level),
        chart_path: null,
        song_name: null,
        from_counts: !body.chart_path,
        max_achievement_pct: total > 0 && body.counts.break > 0 ? 101 : 100,
        target_pct: pct,
        target_dx: body.target_dx ?? null,
        mode: 'mock',
        fallback_note: 'mock 后端不跑真实求解器，返回的是自洽近似解',
        truncated: false,
        rows,
        total_notes: total,
      },
    }))
  }

  // ---- 写操作 ----
  for (const [name, label] of [
    ['/api/upsert', '上传成绩'],
    ['/api/unlock', '解锁歌曲'],
    ['/api/charge/buy', '购买功能票'],
    ['/api/charge/use', '消耗功能票'],
  ]) {
    if (p === name && method === 'POST') {
      log('\n------------------------------------------------------------\n' + label + '\n------------------------------------------------------------')
      const denied = needLogin()
      if (denied) return denied
      const body = await readBody(req)
      const confirm = body.confirm === true

      if (name === '/api/charge/buy') {
        const heldBefore = state.charges
          .filter((charge) => charge.stock > 0)
          .map((charge) => ({ ...charge }))
        const cid = Number(body.charge_id)
        if (!hasOwn(body, 'charge_id') ||
            !Number.isInteger(cid) ||
            !state.charges.some((charge) => charge.chargeId === cid)) {
          return json(400, fail('bad_charge_id', 'charge_id 不合法：必须是已知的票种 ID', 400))
        }
        if (heldBefore.length) {
          log('[错误] 账号已持有功能票，拒绝购买')
          return json(409, fail('charge_guard_already_held', '账号已持有功能票，拒绝购买（重复购买有封号风险）', 409))
        }
        if (!state.chargeRead) {
          log('[错误] 未查询过票券，ChargelogGuardError')
          return json(409, fail('charge_guard_no_fresh_read', '买票前必须先查过 GetUserCharge', 409))
        }
        if (state.purchased.includes(cid)) {
          return json(409, fail('charge_guard_already_purchased', '同账号同进程只允许买一次票', 409))
        }

        if (confirm) {
          const row = state.charges.find((charge) => charge.chargeId === cid)
          row.stock = 1
          row.purchaseDate = new Date().toISOString().slice(0, 19).replace('T', ' ')
          row.validDate = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10) + ' 04:00:00.0'
          state.purchased.push(cid)
        }
        log('=== UpsertUserChargelog 开始运行 ===')
        log('  [运行结果] ' + (confirm ? '成功 UpsertResponseVO(3 字段)' : '成功 UserChargelogRequestVO(6 字段)') + '（耗时 96 ms）')
        log('=== UpsertUserChargelog 运行结束 ===')
        return json(200, ok({
          dry_run: !confirm,
          result: {
            held_before: heldBefore,
            held_after: state.charges
              .filter((charge) => charge.stock > 0)
              .map((charge) => ({ ...charge })),
          },
        }))
      }

      if (name === '/api/charge/use') {
        if (body.ticket_id != null) {
          const ticketId = Number(body.ticket_id)
          if (!Number.isInteger(ticketId)) {
            return json(400, fail('bad_request', 'ticket_id 必须是整数', 400))
          }
        }

        const held = state.charges.filter((charge) => charge.stock > 0)
        if (!held.length) {
          return json(409, fail('no_held_ticket', '账号当前没有持有任何功能票，没有可消耗的东西', 409))
        }
        const ticketId = body.ticket_id != null ? Number(body.ticket_id) : null
        const target = ticketId == null
          ? held[0]
          : held.find((charge) => charge.chargeId === ticketId)
        if (!target) {
          return json(409, fail('ticket_not_held', '指定的 chargeId 当前并不持有', 409))
        }
        if (confirm) target.stock = Math.max(0, target.stock - 1)
        return json(200, ok({
          dry_run: !confirm,
          result: {
            ticket: 'Mockチケット',
            ticket_id: target.chargeId,
            credit_num: 1,
            play_credit: 2,
            stock_after: target.stock,
            still_held: target.stock > 0,
          },
        }))
      }

      if (name === '/api/upsert') {
        if (hasOwn(body, 'plays') && !Array.isArray(body.plays)) {
          return json(400, fail('bad_request', 'plays 必须是数组', 400))
        }
        if (hasOwn(body, 'play') && !isObject(body.play)) {
          return json(400, fail('bad_request', 'play 必须是对象', 400))
        }
      }

      if (name === '/api/unlock') {
        if (!Array.isArray(body.music_ids) ||
            body.music_ids.length === 0 ||
            body.music_ids.some((id) => !Number.isFinite(id))) {
          return json(400, fail('bad_request', 'music_ids 不能为空且元素必须是有限数', 400))
        }
      }

      log('=== UpsertUserAll 开始运行 ===')
      log('  [接口说明] 上传一局成绩（UpsertUserAllApi，★ 有副作用）')
      log('  [运行结果] ' + (confirm ? '成功 UpsertResponseVO(3 字段)（耗时 1342 ms）' : '成功 UserAllRequestVO(7 字段)（耗时 38 ms）'))
      if (confirm) log('  ★ 落库回查：lastPlayDate 已更新，确认写入 ✅')
      log('=== UpsertUserAll 运行结束 ===')
      return json(200, ok({
        dry_run: !confirm,
        result: {
          returnCode: confirm ? 1 : null,
          dryRun: !confirm,
          nodes: confirm ? 36 : 36,
          mock: true,
          echo: { play: body.play || null, music_ids: body.music_ids || null },
        },
      }))
    }
  }

  // ---- 票券查询 ----
  if (p === '/api/charge/list' && method === 'POST') {
    log('\n------------------------------------------------------------\n查询票券\n------------------------------------------------------------')
    const denied = needLogin()
    if (denied) return denied
    state.chargeRead = true
    log('=== GetUserCharge 开始运行 ===')
    log('  [运行结果] 成功 dict(3 键)（耗时 62 ms）')
    log('=== GetUserCharge 运行结束 ===')
    return json(200, ok({
      result: {
        list: state.charges,
        held: state.charges.filter((charge) => charge.stock > 0),
        guard: {
          has_fresh_read: true,
          last_read_age: 0,
          purchased: state.purchased,
          fresh_sec: 600,
        },
      },
    }))
  }

  // ---- 快照 ----
  if (p === '/api/snapshot' && method === 'GET') {
    const denied = needLogin()
    if (denied) return denied
    if (!state.snapshot) return json(404, fail('no_snapshot', '当前会话没有快照（登录时没抓）', 404))
      const { _userId, _failed, ...nodes } = state.snapshot
      return json(200, ok({
        result: {
          summary: Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])),
          failed: [...(_failed || [])],
          user_id: _userId,
          nodes,
        },
      }))
    }
    if (p === '/api/snapshots' && method === 'GET') {
      return json(200, ok({
        result: state.loggedIn
          ? [{ user_id: state.userId, size: 584600, mtime: Math.floor(Date.now() / 1000) }]
          : [],
      }))
    }
    if (p.startsWith('/api/snapshot/') && method === 'GET') {
      const id = Number(p.split('/').pop())
      if (!state.loggedIn || id !== state.userId || !state.snapshot) {
        return json(404, fail('not_found', '没有 user_id=' + id + ' 的存档', 404))
      }
      const { _userId, _failed, ...nodes } = state.snapshot
      return json(200, ok({
        result: {
          summary: Object.fromEntries(Object.entries(nodes).map(([k, v]) => [k, Array.isArray(v) ? v.length : 1])),
          failed: [...(_failed || [])],
          user_id: id,
          nodes,
        },
      }))
    }

    // ---- config.py 机台标识 ----
    if (p === '/api/config' && method === 'GET') {
      return json(200, ok({
        result: {
          ...MACHINE,
          keychip_id: makeKeychip(MACHINE.client_id, MACHINE.place_id),
          authv1_write_config: false,
          config_exists: true,
          config_path: '(mock)/config.py',
        },
      }))
    }
    if (p === '/api/config/write' && method === 'POST') {
      const denied = needLogin()
      if (denied) return denied
      const body = await readBody(req)
      const clientId = String(body.client_id || '').trim()
      if (!clientId) {
        return json(400, fail('bad_request', 'CLIENT_ID 不能为空', 400))
      }
      const rawRegionId = Number(body.region_id || 0)
      const rawPlaceId = Number(body.place_id || 0)
      const regionId = Number.isFinite(rawRegionId) ? rawRegionId : 0
      const placeId = Number.isFinite(rawPlaceId) ? rawPlaceId : 0

      log('=== write_back_config 开始运行 ===')
      log('  [已备份] (mock)/config.py.bak')
      log('  [已写回] (mock)/config.py')
      log('=== write_back_config 运行结束 ===')
      return json(200, ok({
        result: {
          written: body.write_file !== false,
          backup: '(mock)/config.py.bak',
          path: '(mock)/config.py',
          values: {
            client_id: clientId,
            region_id: regionId,
            place_id: placeId,
            place_name: body.place_name || '',
            region_name: body.region_name || '',
          },
          keychip_id: makeKeychip(clientId, placeId),
        },
        session: session(),
      }))
    }
    if (p === '/api/authv1' && method === 'POST') {
      const body = await readBody(req)
      const kc = String(body.keychip || '').trim()
      if (!kc) return json(400, fail('bad_request', 'keychip 不能为空', 400))
      const normalized = kc.replace(/-/g, '').toUpperCase()
      if (normalized.length < 12) {
        return json(400, fail('bad_request', 'keychip 格式不正确', 400))
      }
      const clientId = normalized.slice(0, 12)
      const suffix = normalized.slice(12)
      const placeId = /^\d+$/.test(suffix) ? Number(suffix) : MACHINE.place_id
      return json(200, ok({
        result: {
          client_id: clientId,
          region_id: MACHINE.region_id,
          place_id: placeId,
          place_name: MACHINE.place_name,
          region_name: MACHINE.region_name,
          keychip: kc,
          result: 1,
        },
      }))
    }

    // ---- 转生 ----
    if (p === '/api/reincarnate' && method === 'POST') {
      const denied = needLogin()
      if (denied) return denied
      const body = await readBody(req)
      if (!body.dst_qr) return json(400, fail('bad_request', 'dst_qr 不能为空', 400))
      if (!body.src_json && !body.src_qr) return json(400, fail('bad_request', 'src_json 和 src_qr 至少要给一个', 400))
      if (![1, 3, 4].includes(Number(body.per_packet || 4))) {
        return json(400, fail('bad_request', 'per_packet 只能是 1/3/4', 400))
      }
      const per = Number(body.per_packet || 4)
      let total
      if (!hasOwn(body, 'limit')) {
        total = 739
      } else {
        total = Number(body.limit)
        if (!Number.isFinite(total) || !Number.isInteger(total) || total < 0) {
          return json(400, fail('bad_request', 'limit 必须是大于等于 0 的有限整数', 400))
        }
      }
      total = Math.min(total, 1000)

      const batches = []
      for (let n = total; n > 0; n -= per) batches.push(Math.min(per, n))
      log('=== reincarnate 开始运行 ===')
      log('  计划：共 ' + total + ' 首 -> ' + batches.length + ' 包，每包 ' + batches.slice(0, 12).join('/') + (batches.length > 12 ? '...' : ''))
      log('  ★ 已避开 2 首包')
      log('=== reincarnate 运行结束 ===')
      return json(200, ok({
        result: {
          exit_code: 0,
          meaning: 'ok',
          plan_only: body.confirm !== true,
          argv: [],
          batches,
          total,
        },
      }))
    }

    // ---- 更新包 ----
    if (p === '/api/delivery/list' && method === 'POST') {
      const body = await readBody(req)
      log('\n------------------------------------------------------------\n更新包清单\n------------------------------------------------------------')
      const items = [
        { idx: 1, kind: 'app', section: 'COMMON', key: 'INSTALL1', url: 'https://example.invalid/a000.app', name: 'A000.app', size: 1288490188, note: '', info_name: 'patch_info' },
        { idx: 2, kind: 'app', section: 'COMMON', key: 'INSTALL2', url: 'https://example.invalid/a001.app', name: 'A001.app', size: 214748364, note: '', info_name: 'patch_info' },
        { idx: 3, kind: 'opt', section: 'OPTION', key: 'OPT1', url: 'https://example.invalid/option.opt', name: 'option.opt', size: 52428800, note: '', info_name: 'option_info' },
      ]
      return json(200, ok({
        result: {
          items,
          meta: {
            dli_raw: 'result=1&uri=https://example.invalid/patch_info|https://example.invalid/option_info',
            title_ver: body.ver || '1.55',
            client_id: body.keychip || MACHINE.client_id,
            instructions: [],
            infos: {},
          },
        },
      }))
    }
    if (p === '/api/delivery/download' && method === 'POST') {
      const body = await readBody(req)
      const indexes = hasOwn(body, 'indexes') ? body.indexes : []
      if (!Array.isArray(indexes) || indexes.some((index) => !Number.isInteger(index))) {
        return json(400, fail('bad_request', 'indexes 必须是整数数组', 400))
      }
      const files = indexes.map((i) => ({
        idx: i,
        name: ['A000.app', 'A001.app', 'option.opt'][i - 1] || `pkg${i}.bin`,
        dest: `(mock)/download/pkg${i}.bin`,
        ok: true,
        size: 1024,
      }))
      return json(200, ok({ result: { out_dir: '(mock)/download', files } }))
    }

    // ---- 解锁缺口计算（只读）----
    if (p === '/api/unlock/plan' && method === 'POST') {
      const denied = needLogin()
      if (denied) return denied
      const body = await readBody(req)
      if (hasOwn(body, 'music_ids') && !Array.isArray(body.music_ids)) {
        return json(400, fail('bad_request', 'music_ids 必须是数组', 400))
      }
      if (hasOwn(body, 'unlock_master') && typeof body.unlock_master !== 'boolean') {
        return json(400, fail('bad_request', 'unlock_master 必须是布尔值', 400))
      }
      if (hasOwn(body, 'unlock_remaster') && typeof body.unlock_remaster !== 'boolean') {
        return json(400, fail('bad_request', 'unlock_remaster 必须是布尔值', 400))
      }
      const ids = [...new Set((body.music_ids || []).map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b)
      // mock：视作全部已解锁 → 永远 0 缺口，前端会显示"无需发包"
      log('=== unlock_plan 开始运行 ===')
      log('  输入 ' + ids.length + ' 个 musicId（mock：全部视为已解锁）')
      log('=== unlock_plan 运行结束 ===')
      return json(200, ok({ result: {
        input_ids: ids.length,
        gap_ids: [],
        will_add: 0,
        by_kind: {},
        missing_ids: [],
        skipped_ids: ids,
        notes_sample: [],
        unlock_master: !!body.unlock_master,
        unlock_remaster: !!body.unlock_remaster,
      } }))
    }

    // ---- 计费档位（只读，真实实现不要求登录）----
    if (p === '/api/charge/game' && method === 'POST') {
      return json(200, ok({ result: {
        gameChargeList: [2, 3, 4, 5, 6].map((id) => ({ chargeId: id, name: id + '倍チケット', stock: 1 })),
      } }))
    }

  return json(404, fail('not_found', '未知路径：' + method + ' ' + p, 404))
}

// 顶层兜底：任何 handler 异常都收成 JSON 错误响应，不让进程崩溃（MF-25）。
const server = http.createServer((req, res) => {
  handleRequest(req, res).catch((error) => {
    if (!res.headersSent) {
      res.writeHead(error?.status || 500, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(fail(
        error?.code || 'internal_error',
        error?.message || 'mock 内部错误',
        error?.status || 500,
      ))
    } else {
      res.end()
    }
  })
})

server.on('error', (error) => console.error('[mock] server error', error))

server.listen(PORT, HOST, () => {
  console.log(`[mock] Astral Web UI mock 后端运行在 http://${HOST}:${PORT}`)
  console.log(`[mock] 全部数据均为假数据，不会连接任何真实服务器`)
  console.log(`[mock] SSE: http://${HOST}:${PORT}/api/stream`)
})
