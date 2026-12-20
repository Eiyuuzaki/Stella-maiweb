// DX 星级按 DX 分 / (3×物量) 分档（用户实测校准 2026-10-28）：
// 0★ <85% · 1★ 85-89.99 · 2★ 90-92.99 · 3★ 93-94.99 · 4★ 95-96.99 · 5★ 97-100
const LOWER = { 5: 0.97, 4: 0.95, 3: 0.93, 2: 0.90, 1: 0.85, 0: 0 }

export function starBounds(star, totalNotes) {
  const theory = Math.max(0, Number(totalNotes) || 0) * 3
  const level = Number(star)
  const lowerRatio = LOWER[level] ?? 0.97
  const upperRatio = { 4: 0.97, 3: 0.95, 2: 0.93, 1: 0.90, 0: 0.85 }[level]
  const min = Math.ceil(theory * lowerRatio)
  // 5★ 区间含 DX 理论值（3×物量 = 全 Critical Perfect）
  const max = upperRatio == null ? theory : Math.max(min, Math.ceil(theory * upperRatio) - 1)
  return { min, max, theory }
}

export function dxForStar(star, totalNotes) {
  return starBounds(star, totalNotes).min
}

export function randomDxForStar(star, totalNotes) {
  const { min, max } = starBounds(star, totalNotes)
  return min + Math.floor(Math.random() * (max - min + 1))
}

// AP 区间的 Perfect 总数：t=100.5 允许全 Perfect；t>=101 为全 CP（不在本函数范围）。
// 100.5 < t < 101 且 total>=2 时钳位在 [1, total-1]：
// 既有至少 1 个 Perfect（不是全 CP），也有至少 1 个 CP（不是全 Perfect），
// 避免小谱面/高达成率四舍五入成全 Perfect 或全 CP 触发校验死区。
export function apPerfectCount(total, achievementPct) {
  const n = Number(total)
  const pct = Number(achievementPct)
  if (!(n > 0) || !(pct >= 100.5 && pct < 101)) return null
  let perfects = Math.min(n, Math.max(1, Math.round(n * (101 - pct) * 2)))
  if (pct > 100.5 && n >= 2) {
    perfects = Math.min(n - 1, Math.max(1, perfects))
  }
  return perfects
}

const JUDGE_KINDS = ['tap', 'hold', 'slide', 'touch', 'break']

// AP 区间（100.5 <= pct < 101）的判定矩阵：达成率决定 CP/Perfect 数量与分配。
// judgesForDx 与 UpsertPage.autoFillJudges 共用，保证生成端口径一致。
export function apJudgeMatrix(counts, achievementPct) {
  const safe = Object.fromEntries(JUDGE_KINDS.map((kind) => [
    kind, Math.max(0, Number(counts?.[kind]) || 0),
  ]))
  const total = JUDGE_KINDS.reduce((sum, kind) => sum + safe[kind], 0)
  const perfectTotal = apPerfectCount(total, achievementPct)
  if (perfectTotal == null) return null

  const breakCount = safe.break
  const breakPerfect = breakCount === 0
    ? 0
    : Math.min(breakCount, perfectTotal, Math.max(
      1,
      Math.round(breakCount * (101 - achievementPct) * 2),
    ))
  const otherNames = JUDGE_KINDS.filter((kind) => kind !== 'break')
  const otherTotal = otherNames.reduce((sum, kind) => sum + safe[kind], 0)
  const otherPerfectTotal = Math.max(0, perfectTotal - breakPerfect)
  const result = Object.fromEntries(JUDGE_KINDS.map((kind) => [kind, {
    CriticalPerfect: safe[kind],
    Perfect: 0,
    Great: 0,
    Good: 0,
    Miss: 0,
  }]))
  let assigned = 0

  for (const kind of JUDGE_KINDS) {
    let perfect = kind === 'break'
      ? breakPerfect
      : otherTotal > 0
        ? Math.floor(otherPerfectTotal * safe[kind] / otherTotal)
        : 0
    perfect = Math.min(safe[kind], Math.max(0, perfect))
    result[kind].CriticalPerfect = safe[kind] - perfect
    result[kind].Perfect = perfect
    assigned += perfect
  }

  for (const kind of otherNames) {
    if (assigned >= perfectTotal) break
    const moved = Math.min(safe[kind] - result[kind].Perfect, perfectTotal - assigned)
    if (moved > 0) {
      result[kind].CriticalPerfect -= moved
      result[kind].Perfect += moved
      assigned += moved
    }
  }

  return result
}

// 由实际 DX 分反推星级（与 starBounds 下限同口径）；达成率决定的 DX 星级展示用。
export function starOfDx(dx, totalNotes) {
  const total = Number(totalNotes)
  if (!(total > 0)) return 0
  const ratio = (Number(dx) || 0) / (3 * total)
  if (ratio >= 0.97) return 5
  if (ratio >= 0.95) return 4
  if (ratio >= 0.93) return 3
  if (ratio >= 0.90) return 2
  if (ratio >= 0.85) return 1
  return 0
}

// AP 区间按目标达成率确定 Perfect 数，其余 DX 按判定档位逐级降档。
export function judgesForDx(notes, targetDx, type, achievementPct) {
  const names = ['tap', 'hold', 'slide', 'touch', 'break']
  const counts = Object.fromEntries(names.map((name) => [
    name, name === 'touch' && type !== 'dx' ? 0 : Number(notes?.[name]) || 0,
  ]))
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0)
  const theory = total * 3
  const dx = Math.min(theory, Math.max(0, Number(targetDx) || 0))
  let perfects = theory - dx
  const judges = Object.fromEntries(names.map((name) => [
    name,
    {
      CriticalPerfect: counts[name],
      Perfect: 0,
      Great: 0,
      Good: 0,
      Miss: 0,
    },
  ]))

  const apJudges = apJudgeMatrix(counts, achievementPct)
  if (apJudges) return apJudges

  const downgrade = (from, to) => {
    for (const name of ['tap', 'hold', 'slide', 'touch', 'break']) {
      const moved = Math.min(judges[name][from], perfects)
      judges[name][from] -= moved
      judges[name][to] += moved
      perfects -= moved
    }
  }

  if (Number.isFinite(achievementPct) && achievementPct < 100.5 && total > 0) {
    // 低于 AP 区间时至少生成一个 Great：DX 压到 2*total-1 以下，
    // 降档单位超过 total 后才会出现 Perfect->Great。
    const effectiveDx = Math.min(dx, Math.max(0, total * 2 - 1))
    perfects = theory - effectiveDx
  }

  downgrade('CriticalPerfect', 'Perfect')
  downgrade('Perfect', 'Great')
  downgrade('Great', 'Good')
  downgrade('Good', 'Miss')

  return judges
}
