// 用真实源码做主题冒烟：直接执行 src/theme.js（Node CJS 入口加载 @mui/material/styles），
// 不再手抄一份色板 —— 手抄副本必然漂移（历史上已经少了 n92/n94/n96 三个色阶）。
//
// 做法：读 theme.js 文本 → 把 ESM import/export 剥离 → new Function 执行
// → 断言 makeTheme(两套模式) 能实例化且关键值正确，logColors 结构完整。
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const ROOT = path.join(__dirname, '..')

function main() {
  const requireFromRoot = createRequire(path.join(ROOT, 'package.json'))
  const { createTheme } = requireFromRoot('@mui/material/styles')

  const themePath = path.join(ROOT, 'src', 'theme.js')
  let src = fs.readFileSync(themePath, 'utf8')
  src = src.replace(/^import\s+\{[^}]*createTheme[^}]*\}\s+from\s+'@mui\/material\/styles'.*$/m, '')
  // theme.js 是 ESM 且有多个 export（makeTheme/logColors/导出表）：全部剥掉
  // export 前缀后在 Function 作用域内求值，取回 makeTheme 等导出。
  src = src.replace(/^export\s*\{[^}]*\}\s*;?\s*$/gm, '')
  src = src.replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '')
  src = src.replace(/^export\s+default\s+/gm, 'const __defaultExport = ')
  const { makeTheme, logColors, SHAPE, roles } = new Function(
    'createTheme',
    `${src}\nreturn { makeTheme, logColors, SHAPE, roles };`,
  )(createTheme)

  const EXPECT = {
    dark: { primaryMain: '#9ecaff', paper: '#0a0c10', divider: '#43474e' },
    light: { primaryMain: '#0061a4', paper: '#ffffff', divider: '#c3c7cf' },
  }
  const colorPattern = /^(?:#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\()/
  const colorPaths = [
    'palette.primary.main',
    'palette.primary.light',
    'palette.primary.dark',
    'palette.primary.contrastText',
    'palette.secondary.main',
    'palette.error.main',
    'palette.background.default',
    'palette.background.paper',
    'palette.text.primary',
    'palette.text.secondary',
    'palette.divider',
    'palette.surfaceContainerLow',
    'palette.surfaceContainer',
    'palette.onSurface',
    'palette.onSurfaceVariant',
    'palette.outline',
    'palette.outlineVariant',
    'palette.primaryContainer',
    'palette.onPrimaryContainer',
    'palette.inverseSurface',
    'palette.inverseOnSurface',
  ]
  const valueAt = (object, dottedPath) =>
    dottedPath.split('.').reduce((value, key) => value?.[key], object)

  const failures = []
  const themes = {}
  for (const mode of ['light', 'dark']) {
    try {
      const theme = makeTheme(mode)
      themes[mode] = theme

      if (theme.palette.mode !== mode) {
        failures.push(`${mode}: palette.mode 应为 ${mode}，实际为 ${theme.palette.mode}`)
      }

      for (const field of colorPaths) {
        const value = valueAt(theme, field)
        if (typeof value !== 'string' || !colorPattern.test(value)) {
          failures.push(`${mode}: ${field} 不是合法色值字符串（实际为 ${String(value)}）`)
        }
      }

      const radius = theme.shape.borderRadius
      if (typeof radius !== 'number' || !Number.isFinite(radius)) {
        failures.push(`${mode}: shape.borderRadius 不是有限数（实际为 ${String(radius)}）`)
      }

      const expected = EXPECT[mode]
      const checks = [
        ['primary.main', theme.palette.primary.main, expected.primaryMain],
        ['background.paper', theme.palette.background.paper, expected.paper],
        ['divider', theme.palette.divider, expected.divider],
        ['surfaceContainerLow', theme.palette.surfaceContainerLow, roles(mode).surfaceContainerLow],
        ['onSurface', theme.palette.onSurface, roles(mode).onSurface],
        ['Switch track 44×24（宽×高）',
          theme.components.MuiSwitch.styleOverrides.root.width + 'x' + theme.components.MuiSwitch.styleOverrides.root.height, '44x24'],
        ['Switch thumb 纯白',
          theme.components.MuiSwitch.styleOverrides.switchBase['& .MuiSwitch-thumb'].backgroundColor, '#ffffff'],
        ['按钮 textTransform none', theme.components.MuiButton.styleOverrides.root.textTransform, 'none'],
      ]
      for (const [name, actual, expect] of checks) {
        if (actual !== expect) {
          failures.push(`${mode} ${name}: 期望 ${expect}，实际 ${actual}`)
        }
      }

      const lc = logColors(mode)
      for (const k of ['panelBg', 'panelBorder', 'time', 'banner', 'request', 'response', 'error', 'warn']) {
        if (!lc[k]) failures.push(`${mode} logColors.${k} 缺失`)
      }
    } catch (error) {
      failures.push(`${mode}: makeTheme 调用失败：${error.message}`)
    }
  }

  if (
    themes.light &&
    themes.dark &&
    themes.light.palette.primary.main === themes.dark.palette.primary.main
  ) {
    failures.push('light 与 dark 的 palette.primary.main 必须不同')
  }
  if (SHAPE.md !== 12 || SHAPE.full !== 9999) failures.push('SHAPE 刻度被改动')

  if (failures.length > 0) {
    for (const failure of failures) console.log(`✗ ${failure}`)
    console.log(`=== ${failures.length} 项主题检查失败 ===`)
    process.exitCode = 1
  } else {
    console.log('OK 主题检查通过')
    console.log(`  light primary.main = ${themes.light.palette.primary.main}`)
    console.log(`  dark  primary.main = ${themes.dark.palette.primary.main}`)
  }
}

try {
  main()
} catch (error) {
  console.error(`✗ 主题检查异常：${error.message}`)
  process.exitCode = 1
}
