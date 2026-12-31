import { wordEntry } from '../tools/word-entry.mjs'
// Import only the main Word document, never relationships, macros or embedded files.
const decode = (data) => new TextDecoder('utf-8', { fatal: true }).decode(data)
async function wordText(data) {
  const { bytes, method, size: expected } = wordEntry(new Uint8Array(data))
  let stream = new Blob([bytes]).stream()
  if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'))
  const reader = stream.getReader(),
    chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > 4194304) {
      await reader.cancel()
      throw Error()
    }
    chunks.push(value)
  }
  if (size !== expected) throw Error()
  const xml = decode(await new Blob(chunks).arrayBuffer())
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error()
  const doc = new DOMParser().parseFromString(xml, 'application/xml')
  if (doc.querySelector('parsererror')) throw Error()
  return Array.from(doc.getElementsByTagNameNS('*', 'p'), (p) => {
    const style = p.getElementsByTagNameNS('*', 'pStyle')[0]?.getAttribute('w:val') || ''
    const heading = style.match(/^(?:heading|标题)?\s*([1-6])$/i)
    return (
      (heading ? '#'.repeat(Number(heading[1])) + ' ' : '') +
      Array.from(p.getElementsByTagNameNS('*', 't'), (t) => t.textContent).join('')
    )
  }).join('\n')
}
export async function readTemplate(file) {
  if (!/\.(md|markdown|txt|docx)$/i.test(file.name) || file.size > 5242880) throw Error()
  const bytes = await file.arrayBuffer()
  const text = (/\.docx$/i.test(file.name) ? await wordText(bytes) : decode(bytes))
    .trim()
    .replace(/\r\n?/g, '\n')
  if (!text || text.length > 32000) throw Error()
  return { text, name: file.name }
}
