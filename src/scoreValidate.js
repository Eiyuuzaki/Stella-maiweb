// 共享判定与达成率校验。
//
// 徽章编码来源：仓内 UpsertPage 的 COMBO_BADGES，0=无、1=FC、2=FC+、3=AP、4=AP+。
// 规则依据：FC 不允许 Miss，FC+ 不允许 Good 以下；AP 不允许 Great 以下。
// 仓内 AP+ 语义是无 Great 以下且绝赞全 CP（UpsertPage applyDerived），但聚合入参
// 没有 Break 分项，无法核验绝赞全 CP，因此这里只核验到 AP 层，Break 分项留给持有矩阵的调用方。
// AP 达成率范围为 100.5% 到 101%；全 Perfect 为 100.5%，全 CP 为 101%。
// 聚合 CP 比例口径为 achv = 100.5 + 0.5 * (CP / 总物量)。
// 判定聚合缺少音符类型权重，无法精确复算达成率；除下列确定不可能的组合外，采用保守原则不报错。

const JUDGE_KEYS = ['criticalPerfect', 'perfect', 'great', 'good', 'miss']
const JUDGE_NAMES = {
  criticalPerfect: 'Critical Perfect',
  perfect: 'Perfect',
  great: 'Great',
  good: 'Good',
  miss: 'Miss',
}

function readJudges(j) {
  const values = {}
  const errors = []

  for (const key of JUDGE_KEYS) {
    const value = j?.[key] === undefined ? 0 : j[key]
    values[key] = value
    if (!Number.isFinite(value)) {
      errors.push(`${JUDGE_NAMES[key]}判定数必须是有限数字`)
    } else if (value < 0) {
      errors.push(`${JUDGE_NAMES[key]}判定数不能为负数`)
    }
  }

  return { values, errors }
}

function hasValidJudges(values) {
  return JUDGE_KEYS.every((key) => Number.isFinite(values[key]) && values[key] >= 0)
}

// 把按 note 类型展开的判定矩阵（{tap:{CriticalPerfect,...},...}）聚合为校验入参形状。
// 已是聚合形状时原样归一化返回。协调者对齐 C1/C2/C3 三簇接口时补。
export function aggregateJudges(judge) {
  const agg = { criticalPerfect: 0, perfect: 0, great: 0, good: 0, miss: 0 }
  if (!judge || typeof judge !== 'object') return agg
  const keyMap = {
    CriticalPerfect: 'criticalPerfect', Perfect: 'perfect', Great: 'great', Good: 'good', Miss: 'miss',
    criticalPerfect: 'criticalPerfect', perfect: 'perfect', great: 'great', good: 'good', miss: 'miss',
  }
  const addRow = (row) => {
    if (!row || typeof row !== 'object') return
    for (const [k, v] of Object.entries(row)) {
      const target = keyMap[k]
      if (target) agg[target] += Number(v) || 0
    }
  }
  // 聚合形状：顶层直接是判定键
  if (Object.keys(judge).some((k) => keyMap[k])) {
    addRow(judge)
    return agg
  }
  for (const row of Object.values(judge)) addRow(row)
  return agg
}

export function badgeJudgeErrors(j, comboStatus) {
  const { values, errors } = readJudges(j)
  if (!Number.isInteger(comboStatus) || comboStatus < 0 || comboStatus > 4) {
    errors.push('徽章状态必须是 0 到 4 的整数')
    return errors
  }

  if (!hasValidJudges(values) || comboStatus === 0) return errors

  const badgeNames = { 1: 'FC', 2: 'FC+', 3: 'AP', 4: 'AP+' }
  const badge = badgeNames[comboStatus]
  const conflicts = []

  if (comboStatus === 1 && values.miss > 0) {
    conflicts.push(`Miss ${values.miss}`)
  } else if (comboStatus === 2) {
    if (values.miss > 0) conflicts.push(`Miss ${values.miss}`)
    if (values.good > 0) conflicts.push(`Good ${values.good}`)
  } else if (comboStatus === 3 || comboStatus === 4) {
    if (values.great > 0) conflicts.push(`Great ${values.great}`)
    if (values.good > 0) conflicts.push(`Good ${values.good}`)
    if (values.miss > 0) conflicts.push(`Miss ${values.miss}`)
  }

  if (conflicts.length) {
    errors.push(`${badge} 徽章与判定分布冲突：${conflicts.join('、')}`)
  }

  return errors
}

export function achievementJudgeErrors(achievementPct, j, totalCombo) {
  const { values, errors } = readJudges(j)

  if (!Number.isFinite(achievementPct)) {
    errors.push('达成率必须是有限数字')
  } else if (achievementPct < 0 || achievementPct > 101) {
    errors.push('达成率必须在 0 到 101 之间')
  }

  if (!Number.isFinite(totalCombo) || totalCombo < 0) {
    errors.push('总物量必须是非负有限数字')
  }

  if (!hasValidJudges(values) || !Number.isFinite(totalCombo) || totalCombo < 0) {
    return errors
  }

  const judgeTotal = JUDGE_KEYS.reduce((sum, key) => sum + values[key], 0)
  if (totalCombo > 0 && judgeTotal !== totalCombo) {
    errors.push(`判定总数 ${judgeTotal} 与总物量 ${totalCombo} 不一致`)
    return errors
  }

  if (!Number.isFinite(achievementPct) || achievementPct < 0 || achievementPct > 101) {
    return errors
  }

  const allCriticalPerfect = totalCombo > 0
    && values.criticalPerfect === totalCombo
    && values.perfect === 0
    && values.great === 0
    && values.good === 0
    && values.miss === 0

  const allMiss = totalCombo > 0
    && values.miss === totalCombo
    && values.criticalPerfect === 0
    && values.perfect === 0
    && values.great === 0
    && values.good === 0

  // 生成端的达成率量化到 4 位小数：非 101 的合法 AP（如 100.999%/100.9999%）带 Perfect
  // 时不得再被当成 101% 必须全 CP；全 CP 的达成率容差同步收紧到 4 位小数精度。
  if (achievementPct >= 101 - 1e-6 && !allCriticalPerfect) {
    errors.push('101% 达成率只可能是全 CP 判定')
  }

  // 101 - 100.9999 在 IEEE754 下是 0.0001000000000033，需带极小容差，
  // 否则 4 位小数精度边界上的全 CP（100.9999%）会被误判为超过 101% 容差。
  if (allCriticalPerfect && Math.abs(achievementPct - 101) > 0.0001 + 1e-9) {
    errors.push('全 CP 判定的达成率必须约为 101%')
  }

  const allPerfect = totalCombo > 0
    && values.criticalPerfect === 0
    && values.perfect === totalCombo
    && values.great === 0
    && values.good === 0
    && values.miss === 0

  if (allPerfect && Math.abs(achievementPct - 100.5) > 0.001 + 1e-9) {
    errors.push('全 Perfect 判定的达成率必须约为 100.5%')
  }

  if (values.great === 0
    && values.good === 0
    && values.miss === 0
    && values.perfect > 0
    && (achievementPct < 100.5 || achievementPct >= 101)) {
    errors.push('AP 档判定的达成率必须至少为 100.5% 且低于 101%')
  }

  if (achievementPct <= 0.001 && !allMiss) {
    errors.push('0% 达成率只可能是全 Miss 判定')
  }

  if (allMiss && Math.abs(achievementPct) > 0.001) {
    errors.push('全 Miss 判定的达成率必须约为 0%')
  }

  return errors
}
