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

  if (Number.isFinite(achievementPct) && achievementPct >= 100.5 && achievementPct < 101) {
    const perfectTotal = Math.min(total, Math.max(
      1,
      Math.round(total * (101 - achievementPct) * 2),
    ))
    const breakPerfect = counts.break === 0
      ? 0
      : Math.min(counts.break, perfectTotal, Math.max(
        1,
        Math.round(counts.break * (101 - achievementPct) * 2),
      ))
    const otherNames = names.filter((name) => name !== 'break')
    const otherTotal = otherNames.reduce((sum, name) => sum + counts[name], 0)
    const otherPerfectTotal = Math.max(0, perfectTotal - breakPerfect)
    let assigned = 0

    for (const name of names) {
      let perfect = name === 'break'
        ? breakPerfect
        : otherTotal > 0
          ? Math.floor(otherPerfectTotal * counts[name] / otherTotal)
          : 0
      perfect = Math.min(counts[name], Math.max(0, perfect))
      judges[name].CriticalPerfect = counts[name] - perfect
      judges[name].Perfect = perfect
      assigned += perfect
    }

    for (const name of otherNames) {
      if (assigned >= perfectTotal) break
      const moved = Math.min(
        counts[name] - judges[name].Perfect,
        perfectTotal - assigned,
      )
      judges[name].CriticalPerfect -= moved
      judges[name].Perfect += moved
      assigned += moved
    }

    return judges
  }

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
