// Only expose the bounded main document part. Never follow relationships or unpack files.
export function wordEntry(data) {
  const bytes = data,
    view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const u16 = (offset) => view.getUint16(offset, true)
  const u32 = (offset) => view.getUint32(offset, true)
  let end = bytes.length - 22
  while (end >= 0 && u32(end) !== 0x06054b50) end--
  if (end < 0) throw Error()
  let pos = u32(end + 16)
  for (let n = 0; n < u16(end + 10); n++) {
    if (u32(pos) !== 0x02014b50) throw Error()
    const name = new TextDecoder().decode(bytes.slice(pos + 46, pos + 46 + u16(pos + 28)))
    if (name === 'word/document.xml') {
      const off = u32(pos + 42),
        method = u16(pos + 10)
      if (u32(off) !== 0x04034b50 || u16(pos + 8) & 1 || ![0, 8].includes(method) || u32(pos + 24) > 4194304)
        throw Error()
      const start = off + 30 + u16(off + 26) + u16(off + 28)
      const stop = start + u32(pos + 20)
      if (stop > pos || u16(off + 8) !== method) throw Error('invalid_document')
      return { bytes: bytes.subarray(start, stop), method, size: u32(pos + 24) }
    }
    pos += 46 + u16(pos + 28) + u16(pos + 30) + u16(pos + 32)
  }
  throw Error()
}
