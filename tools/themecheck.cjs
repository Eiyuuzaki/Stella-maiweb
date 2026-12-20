const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const ROOT = path.join(__dirname, '..')

try {
  const requireFromRoot = createRequire(path.join(ROOT, 'package.json'))
  let createTheme

  try {
    ;({ createTheme } = requireFromRoot('@mui/material/styles'))
  } catch (error) {
    console.error(`✗ 无法加载 @mui/material/styles 的 createTheme：${error.message}`)
    process.exitCode = 1
    return
  }

  let makeTheme
  try {
    const themePath = path.join(ROOT, 'src', 'theme.js')
    let src = fs.readFileSync(themePath, 'utf8')
    src = src.replace(/^import\s+\{[^}]*createTheme[^}]*\}\s+from\s+'@mui\/material\/styles'.*$/m, '')
    // theme.js 是 ESM 且有多个 export（makeTheme/logColors/导出表）：全部剥掉
    // export 前缀后在 Function 作用域内求值，取回 makeTheme。
    src = src.replace(/^export\s*\{[^}]*\}\s*;?\s*$/gm, '')
    src = src.replace(/^export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b|class\b)/gm, '')
    src = src.replace(/^export\s+default\s+/gm, 'const __defaultExport = ')
    makeTheme = new Function('createTheme', `${src}\nreturn makeTheme;`)(createTheme)
  } catch (error) {
    console.error(`✗ 无法求值 src/theme.js：${error.message}`)
    process.exitCode = 1
    return
  }

  const failures = []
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

      if (!Number.isFinite(theme.shape.borderRadius)) {
        failures.push(`${mode}: shape.borderRadius 不是有限数（实际为 ${String(theme.shape.borderRadius)}）`)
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

  if (failures.length > 0) {
    for (const failure of failures) console.log(`✗ ${failure}`)
    console.log(`=== ${failures.length} 项主题检查失败 ===`)
    process.exitCode = 1
  } else {
    console.log('OK 主题检查通过')
    console.log(`  light primary.main = ${themes.light.palette.primary.main}`)
    console.log(`  dark  primary.main = ${themes.dark.palette.primary.main}`)
  }
} catch (error) {
  console.error(`✗ 主题检查异常：${error.message}`)
  process.exitCode = 1
}
