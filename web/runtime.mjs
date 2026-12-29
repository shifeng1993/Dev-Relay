// Recreate the self-contained Hub dependencies for deployments without npm.
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const vendor = fileURLToPath(new URL('../pilot/live/vendor/', import.meta.url))
const modules = fileURLToPath(new URL('./node_modules/', import.meta.url))
const upstream = 'https://huggingface.co/Xenova/bge-small-zh-v1.5/resolve/75c43b069aac4d136ba6bc1122f995fedcfd2781/'

function modelAsset(path, sha256) {
  const name = basename(path)
  const dest = join(vendor, 'bge', name)
  const local = process.env.BGE_DIR
  const data = existsSync(dest) ? readFileSync(dest)
    : local ? readFileSync(join(local, name))
    : execFileSync('curl', ['-q', '-fsSL', '--proto', '=https', '--max-time', '180', upstream + path],
        { maxBuffer: 32 * 1024 * 1024 })
  if (createHash('sha256').update(data).digest('hex') !== sha256) {
    throw new Error('BGE checksum mismatch: ' + name)
  }
  if (!existsSync(dest)) writeFileSync(dest, data, { flag: 'wx' })
}

modelAsset('vocab.txt', '45bbac6b341c319adc98a532532882e91a9cefc0329aa57bac9ae761c27b291c')
modelAsset('onnx/model_quantized.onnx', '15b717c382bcb518ba457b93ea6850ede7f4f1cd8937454aa06972366cd19bcc')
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
