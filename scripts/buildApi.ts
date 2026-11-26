/** 把 server/explain.ts 和所有依賴打包成 api/explain.js（Vercel 函式）。 */
import { build } from 'esbuild'

await build({
  entryPoints: ['server/explain.ts'],
  outfile: 'api/explain.js',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  minify: true,
  legalComments: 'none',
  banner: { js: '// 自動產生，請改 server/explain.ts 後執行 npm run build:api' },
})
console.log('api/explain.js 已產生')
