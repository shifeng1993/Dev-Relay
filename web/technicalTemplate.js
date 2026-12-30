// Import only the main Word document, never relationships, macros or embedded files.
const decode = (data) => new TextDecoder('utf-8', { fatal: true }).decode(data)
async function wordText(data) {
  const bytes = new Uint8Array(data),
    view = new DataView(data)
  const u16 = (offset) => view.getUint16(offset, true)
  const u32 = (offset) => view.getUint32(offset, true)
  let end = bytes.length - 22
  while (end >= 0 && u32(end) !== 0x06054b50) end--
  if (end < 0) throw Error()
  let pos = u32(end + 16)
  for (let n = 0; n < u16(end + 10); n++) {
    if (u32(pos) !== 0x02014b50) throw Error()
    const name = decode(bytes.slice(pos + 46, pos + 46 + u16(pos + 28)))
    if (name === 'word/document.xml') {
      const off = u32(pos + 42),
        method = u16(pos + 10)
      if (
        u32(off) !== 0x04034b50 ||
        u16(pos + 8) & 1 ||
        ![0, 8].includes(method) ||
        u32(pos + 24) > 4194304
      )
        throw Error()
      const start = off + 30 + u16(off + 26) + u16(off + 28)
      let stream = new Blob([bytes.slice(start, start + u32(pos + 20))]).stream()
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
      if (size !== u32(pos + 24)) throw Error()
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
    pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32)
  }
  throw Error()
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
