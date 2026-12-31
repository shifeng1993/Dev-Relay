// Recreate the self-contained Hub dependencies for deployments without npm.
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const vendor = fileURLToPath(new URL('../pilot/live/vendor/', import.meta.url))
const modules = fileURLToPath(new URL('./node_modules/', import.meta.url))

function modelAsset(name, sha256) {
  const dest = join(vendor, 'bge', name)
  const source = !existsSync(dest) && process.env.BGE_DIR ? join(process.env.BGE_DIR, name) : dest
  if (!existsSync(source)) {
    throw new Error('缺少本地模型文件 pilot/live/vendor/bge/' + name + '，请拉取完整仓库或设置 BGE_DIR。')
  }
  const data = readFileSync(source)
  if (createHash('sha256').update(data).digest('hex') !== sha256) {
    throw new Error('本地模型文件 SHA-256 校验失败，请核对文件内容和换行符：' + name)
  }
  if (source !== dest) writeFileSync(dest, data, { flag: 'wx' })
}

modelAsset('vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c')
modelAsset('model_quantized.onnx', '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc')
for (const [from, to] of [
  ['ldapts/dist/index.mjs', 'ldapts/index.mjs'],
  ['tweetnacl/nacl-fast.min.js', 'tweetnacl/nacl-fast.min.cjs'],
  ...['mjs', 'wasm'].map(ext => {
    const file = 'ort-wasm-simd-threaded.' + ext
    return ['onnxruntime-web/dist/' + file, 'bge/' + file]
  }),
]) copyFileSync(join(modules, from), join(vendor, to))

const options = { platform: 'node', bundle: true, minify: true, absWorkingDir: fileURLToPath(new URL('.', import.meta.url)) }
await build({ ...options, entryPoints: ['onnxruntime-web'], format: 'esm', outfile: join(vendor, 'bge/runtime.mjs') })
await build({
  ...options, entryPoints: [join(modules, 'ws/index.js')], format: 'cjs', outfile: join(vendor, 'ws/index.cjs'),
  define: { 'process.env.WS_NO_BUFFER_UTIL': 'true', 'process.env.WS_NO_UTF_8_VALIDATE': 'true' },
})

// The local agent also runs from a standalone Hub archive without npm.
const toolsVendor = fileURLToPath(new URL('../tools/vendor/', import.meta.url))
await build({ ...options, entryPoints: ['@babel/parser'], format: 'cjs', outfile: join(toolsVendor, 'parser/index.cjs') })
copyFileSync(join(modules, '@babel/parser/LICENSE'), join(toolsVendor, 'parser/LICENSE'))
await build({
  ...options, entryPoints: [join(modules, '@vue/compiler-dom/dist/compiler-dom.esm-browser.prod.js')],
  format: 'cjs', outfile: join(toolsVendor, 'parser/vue.cjs'),
})
copyFileSync(join(modules, '@vue/compiler-dom/LICENSE'), join(toolsVendor, 'parser/VUE-LICENSE'))
