import './runtime.mjs'
import { build } from 'esbuild'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
process.chdir(dirname(fileURLToPath(import.meta.url)))
const outdir = '../pilot/live/ui'
const result = await build({
  absWorkingDir: process.cwd(),
  entryPoints: ['app.jsx', 'excel-worker.mjs'],
  outdir,
  bundle: true,
  metafile: true,
  minify: true,
  legalComments: 'inline',
  target: 'es2022',
  define: { 'process.env.NODE_ENV': '"production"' },
})
const packages = new Map()
for (const info of Object.values(result.metafile.outputs)) {
  for (const source of Object.keys(info.inputs)) {
    if (!source.includes('node_modules/')) continue
    let path = dirname(resolve(source))
    while (path !== dirname(path)) {
      if (existsSync(path + '/package.json')) {
        const pkg = JSON.parse(readFileSync(path + '/package.json'))
        if (pkg.name && pkg.version) {
          packages.set(pkg.name + '@' + pkg.version, { pkg, path })
          break
        }
      }
      path = dirname(path)
    }
  }
}
const notices = []
for (const [name, { path, pkg }] of [...packages.entries()].sort()) {
  const file = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'License', 'license', 'license.md'].find((t) =>
    existsSync(path + '/' + t),
  )
  const fallback = { '@ant-design/icons-svg': 'ant-design-icons', 'toggle-selection': 'toggle-selection' }[
    pkg.name
  ]
  if (!file && !fallback) throw Error('Missing license: ' + name)
  const license = file ? path + '/' + file : 'licenses/' + fallback + '.txt'
  notices.push(name + ' · ' + pkg.license + '\n' + readFileSync(license, 'utf8'))
}
writeFileSync(outdir + '/NOTICES.txt', notices.join('\n\n'))
