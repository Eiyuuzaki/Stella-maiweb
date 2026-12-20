import test from 'node:test'
import assert from 'node:assert/strict'
import { achievementJudgeErrors, aggregateJudges } from '../src/scoreValidate.js'
import { judgesForDx } from '../src/dxStars.js'

const total = 100

function judges({ cp = 0, perfect = 0, great = 0, good = 0, miss = 0 }) {
  return {
    criticalPerfect: cp,
    perfect,
    great,
    good,
    miss,
  }
}

function errors(pct, distribution) {
  return achievementJudgeErrors(pct, distribution, total)
}

test('100.4 AP 报错', () => {
  assert.ok(errors(100.4, judges({ cp: 99, perfect: 1 })).length > 0)
})

test('100.5 全 Perfect 通过', () => {
  assert.deepEqual(errors(100.5, judges({ perfect: total })), [])
})

test('101 全 CP 通过', () => {
  assert.deepEqual(errors(101, judges({ cp: total })), [])
})

test('100.5 全 CP 报错', () => {
  assert.ok(errors(100.5, judges({ cp: total })).length > 0)
})

test('100.75 混合判定通过', () => {
  assert.deepEqual(errors(100.75, judges({ cp: 50, perfect: 50 })), [])
})

test('100.75 全 Perfect 报错', () => {
  assert.ok(errors(100.75, judges({ perfect: total })).length > 0)
})

const notes = { tap: 90, hold: 0, slide: 0, touch: 0, break: 10 }

test('100.5 全 Perfect 的 DX 为 200', () => {
  const matrix = judgesForDx(notes, 200, 'dx', 100.5)
  assert.equal(aggregateJudges(matrix).perfect, 100)
  assert.equal(Object.values(matrix).reduce((sum, row) => (
    sum + row.CriticalPerfect * 3 + row.Perfect * 2 + row.Great
  ), 0), 200)
})

test('100.75 Break Perfect 为 5、总 Perfect 为 50、DX 为 250，且无 Great 以下', () => {
  const matrix = judgesForDx(notes, 250, 'dx', 100.75)
  assert.equal(matrix.break.Perfect, 5)
  const aggregate = aggregateJudges(matrix)
  assert.equal(aggregate.perfect, 50)
  assert.equal(aggregate.great + aggregate.good + aggregate.miss, 0)
  assert.equal(Object.values(matrix).reduce((sum, row) => (
    sum + row.CriticalPerfect * 3 + row.Perfect * 2 + row.Great
  ), 0), 250)
})

test('100.4 包含 Great 且不是全 CP', () => {
  const matrix = judgesForDx(notes, 298, 'dx', 100.4)
  const aggregate = aggregateJudges(matrix)
  assert.ok(aggregate.great > 0)
  assert.notEqual(aggregate.criticalPerfect, total)
  assert.equal(aggregate.criticalPerfect + aggregate.perfect
    + aggregate.great + aggregate.good + aggregate.miss, total)
})

test('101 全 CP', () => {
  const matrix = judgesForDx(notes, 300, 'dx', 101)
  const aggregate = aggregateJudges(matrix)
  assert.equal(aggregate.criticalPerfect, total)
  assert.equal(aggregate.perfect + aggregate.great + aggregate.good + aggregate.miss, 0)
})
