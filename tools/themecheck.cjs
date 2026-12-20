// 用真实源码做主题冒烟：直接执行 src/theme.js（Node CJS 入口加载 @mui/material/styles），
// 不再手抄一份色板 —— 手抄副本必然漂移（历史上已经少了 n92/n94/n96 三个色阶）。
//
// 做法：读 theme.js 文本 → 把唯一的 ESM import 换成 CJS require → new Function 执行
// → 断言 makeTheme(两套模式) 能实例化且关键值正确，logColors 结构完整。
const fs = require('node:fs')
const path = require('node:path')

const src = fs.readFileSync(path.join(process.cwd(), 'src', 'theme.js'), 'utf8')
if (!/^import \{ createTheme \} from '@mui\/material\/styles'$/m.test(src)) {
  console.log('FAIL  theme.js 的 import 语句与预期不符，加载 shim 需要同步更新')
  process.exit(1)
}
const code = src
  .replace(/^import \{ createTheme \} from '@mui\/material\/styles'$/m,
           "const { createTheme } = require('@mui/material/styles');")
  .replace(/^export (function|const|let|class)/gm, '$1')   // export function → function
  .replace(/^export \{[^}]*\}\s*$/m, '')                    // 末尾的 export { ... } 去掉
  + '\n;return { makeTheme, logColors, SHAPE, roles, MONO, FONT };'

const { makeTheme, logColors, SHAPE, roles } = new Function('require', code)(require)

const EXPECT = {
  dark: { primaryMain: '#9ecaff', paper: '#0a0c10', divider: '#43474e' },
  light: { primaryMain: '#0061a4', paper: '#ffffff', divider: '#c3c7cf' },
}

let failed = false
for (const mode of ['light', 'dark']) {
  try {
    const t = makeTheme(mode)
    const e = EXPECT[mode]
    const checks = [
      ['primary.main', t.palette.primary.main, e.primaryMain],
      ['background.paper', t.palette.background.paper, e.paper],
      ['divider', t.palette.divider, e.divider],
      ['surfaceContainerLow', t.palette.surfaceContainerLow, roles(mode).surfaceContainerLow],
      ['onSurface', t.palette.onSurface, roles(mode).onSurface],
      ['Switch track 44×24（宽×高）',
        t.components.MuiSwitch.styleOverrides.root.width + 'x' + t.components.MuiSwitch.styleOverrides.root.height, '44x24'],
      ['Switch thumb 纯白',
        t.components.MuiSwitch.styleOverrides.switchBase['& .MuiSwitch-thumb'].backgroundColor, '#ffffff'],
      ['按钮 textTransform none', t.components.MuiButton.styleOverrides.root.textTransform, 'none'],
    ]
    for (const [name, actual, expect] of checks) {
      if (actual !== expect) {
        console.log(`FAIL  ${mode} ${name}: 期望 ${expect}，实际 ${actual}`)
        failed = true
      }
    }
    const lc = logColors(mode)
    for (const k of ['panelBg', 'panelBorder', 'time', 'banner', 'request', 'response', 'error', 'warn']) {
      if (!lc[k]) { console.log(`FAIL  ${mode} logColors.${k} 缺失`); failed = true }
    }
    if (!failed) console.log(`OK    ${mode}  primary=${t.palette.primary.main}  paper=${t.palette.background.paper}  divider=${t.palette.divider}`)
  } catch (err) {
    console.log(`FAIL  ${mode}: ${err.message}`)
    failed = true
  }
}
// 圆角刻度本身
if (SHAPE.md !== 12 || SHAPE.full !== 9999) {
  console.log('FAIL  SHAPE 刻度被改动')
  failed = true
}
process.exitCode = failed ? 1 : 0
