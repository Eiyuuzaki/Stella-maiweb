// 测试辅助：用 esbuild 打包单个页面组件，并把 UI/接口依赖替换为测试桩，
// 以便在 jsdom + React 18 StrictMode 下直接挂载真实页面组件。
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const cacheDir = path.join(repoRoot, 'node_modules', '.cache', 'stella-page-harness')

let counter = 0

export async function loadPage(entryPath, replacements) {
  fs.mkdirSync(cacheDir, { recursive: true })
  const outfile = path.join(cacheDir, `page-${process.pid}-${Date.now()}-${++counter}.mjs`)
  const replacementMap = new Map(
    Object.entries(replacements || {}).map(([key, source]) => [
      key.startsWith('.') ? path.resolve(path.dirname(entryPath), key) : key,
      source,
    ]),
  )

  const stubPlugin = {
    name: 'stella-page-stubs',
    setup(buildApi) {
      buildApi.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return null
        if (replacementMap.has(args.path)) return { path: args.path, namespace: 'stella-stub' }
        if (args.path.startsWith('@mui/material')) return { path: '@mui/material', namespace: 'stella-stub' }
        if (args.path.startsWith('@mui/icons-material/')) return { path: '@mui/icons-material', namespace: 'stella-stub' }
        if (args.path.startsWith('.')) {
          const resolved = path.resolve(path.dirname(args.importer), args.path)
          if (replacementMap.has(resolved)) return { path: resolved, namespace: 'stella-stub' }
        }
        return null
      })
      buildApi.onLoad({ filter: /.*/, namespace: 'stella-stub' }, (args) => {
        const source = replacementMap.get(args.path)
          || (args.path === '@mui/material' ? muiStub() : iconStub())
        return { contents: source, loader: 'js' }
      })
    },
  }

  await build({
    entryPoints: [entryPath],
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile,
    jsx: 'transform',
    loader: { '.jsx': 'jsx', '.js': 'js' },
    external: ['react', 'react-dom', 'react-dom/client'],
    plugins: [stubPlugin],
    logLevel: 'silent',
  })

  try {
    return await import(pathToFileURL(outfile).href)
  } finally {
    try { fs.unlinkSync(outfile) } catch { /* Windows 可能延迟释放 */ }
  }
}

function muiStub() {
  return `
import React from 'react'
const clean = (props) => {
  const out = {}
  for (const key of ['onClick', 'disabled', 'value', 'type', 'placeholder', 'aria-label']) {
    if (props[key] != null) out[key] = props[key]
  }
  if (props.onChange) out.onChange = props.onChange
  return out
}
const div = (tag) => function Stub({ children, ...rest }) {
  return React.createElement(tag, clean(rest), children)
}
export const Alert = ({ children, action, severity }) => React.createElement('div', { role: 'alert', 'data-severity': severity || '' }, children, action || null)
export const Box = ({ children, component, selected, ...rest }) => {
  if (component === 'button') {
    return React.createElement('button', { ...clean(rest), type: 'button', 'data-selected': String(Boolean(selected)) }, children)
  }
  if (component === 'img') return React.createElement('img', { alt: rest.alt || '' })
  return React.createElement('div', clean(rest), children)
}
export const Button = ({ children, startIcon, endIcon, ...rest }) => React.createElement('button', clean(rest), startIcon || null, children, endIcon || null)
export const Chip = ({ label, children, ...rest }) => React.createElement('span', clean(rest), label ?? children)
export const Typography = ({ children, ...rest }) => React.createElement('span', clean(rest), children)
export const Stack = ({ children, ...rest }) => React.createElement('div', clean(rest), children)
export const Paper = ({ children, ...rest }) => React.createElement('div', clean(rest), children)
export const Table = div('table')
export const TableHead = div('thead')
export const TableBody = div('tbody')
export const TableRow = div('tr')
export const TableCell = div('td')
export const Pagination = ({ count, page, onChange }) => React.createElement('div', { 'data-pagination': String(count) }, String(page))
export const LinearProgress = ({ value = 0 }) => React.createElement('div', { role: 'progressbar', 'data-value': String(value) })
export const TextField = ({ children, value, onChange, label, helperText, ...rest }) => React.createElement('label', null, label || '', React.createElement('select', { value: String(value ?? ''), onChange: (e) => onChange && onChange(e) }, children), helperText || null)
export const MenuItem = ({ children, value }) => React.createElement('option', { value: String(value ?? '') }, children)
export const Tooltip = ({ children }) => React.createElement(React.Fragment, null, children)
export const Grid = ({ children }) => React.createElement('div', null, children)
export const Accordion = ({ children }) => React.createElement('div', null, children)
export const AccordionSummary = ({ children }) => React.createElement('div', null, children)
export const AccordionDetails = ({ children }) => React.createElement('div', null, children)
export const Link = ({ children, ...rest }) => React.createElement('a', { href: rest.href }, children)
export const Dialog = ({ open, children }) => (open ? React.createElement('div', { role: 'dialog' }, children) : null)
export const DialogTitle = ({ children }) => React.createElement('h3', null, children)
export const DialogContent = ({ children }) => React.createElement('div', null, children)
export const DialogActions = ({ children }) => React.createElement('div', null, children)
export const DialogContentText = ({ children }) => React.createElement('p', null, children)
export const FormControlLabel = ({ control, label }) => React.createElement('label', null, control, label)
export const Switch = ({ checked, onChange }) => React.createElement('input', { type: 'checkbox', checked: Boolean(checked), onChange })
export const Divider = () => React.createElement('hr')
export const Avatar = ({ children }) => React.createElement('span', null, children)
export const IconButton = ({ children, onClick, title }) => React.createElement('button', { type: 'button', onClick, title }, children)
export const Snackbar = ({ open, children }) => (open ? React.createElement('div', null, children) : null)
export const AppBar = div('header')
export const Toolbar = div('div')
export const Badge = ({ children }) => React.createElement('span', null, children)
export const Drawer = ({ children }) => React.createElement('div', null, children)
export const List = div('div')
export const ListItemButton = ({ children, onClick }) => React.createElement('button', { type: 'button', onClick }, children)
export const ListItemIcon = ({ children }) => React.createElement('span', null, children)
export const ListItemText = ({ primary }) => React.createElement('span', null, primary)
export const Container = div('div')
export const CssBaseline = () => null
`
}

function iconStub() {
  return `
import React from 'react'
const Icon = () => React.createElement('span', { 'data-icon': 'icon' })
export default Icon
`
}
