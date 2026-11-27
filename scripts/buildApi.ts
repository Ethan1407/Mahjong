/** 把 server/*.ts 和所有依賴打包成 api/*.js（Vercel 函式）。 */
import { build } from 'esbuild'

for (const name of ['explain', 'recognize']) {
  await build({
    entryPoints: [`server/${name}.ts`],
    outfile: `api/${name}.js`,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    minify: true,
    legalComments: 'none',
    banner: { js: `// 自動產生，請改 server/${name}.ts 後執行 npm run build:api` },
  })
  console.log(`api/${name}.js 已產生`)
}
