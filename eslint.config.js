// ESLint 扁平配置（v9）。
// 目标只有两个：
//   1. react-hooks/rules-of-hooks —— 钩子调用顺序错误（白屏级 bug）必须报 error
//   2. react-hooks/exhaustive-deps —— 依赖数组遗漏报 warn，由人工逐条判断：
//      真缺失的补上；刻意的保留 eslint-disable 注释（这时注释才真正生效）
// 顺带开 no-unused-vars，死代码不再靠人眼攒。
import js from '@eslint/js'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

export default [
  { ignores: ['dist/**', 'node_modules/**', 'mock/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: 'module',
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // ★ 关闭：本项目大量「挂载时拉一次数据」的 effect（store 健康探测、
      //   profiles 能力探测、页面拉快照），都是 await 之后才 setState，
      //   规则的启发式把"调了一个内部会 setState 的函数"也误报为同步级联。
      //   React 18 下这些模式合法且是既定约定，不为此重构。
      'react-hooks/set-state-in-effect': 'off',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'off',          // main.jsx 的全局错误捕获刻意用 console.error
    },
  },
]
