import { read, utils } from '@e965/xlsx'

// Limit expansion before the workbook parser sees a compressed Office document.
function checkArchive(bytes) {
  const data = new DataView(bytes)
  if (data.getUint32(0) === 0xd0cf11e0) return // binary Excel workbook
  if (data.getUint32(0, true) !== 0x04034b50) throw Error()
  let end = data.byteLength - 22
  while (end > 0 && end >= data.byteLength - 65557 && data.getUint32(end, true) !== 0x06054b50) end--
  if (end <= 0 || data.getUint32(end, true) !== 0x06054b50) throw Error()
  const n = data.getUint16(end + 10, true)
  if (n > 3000) throw Error('large')
  let offset = data.getUint32(end + 16, true),
    total = 0
  for (let i = 0; i < n; i++) {
    if (data.getUint32(offset, true) !== 0x02014b50) throw Error()
    total += data.getUint32(offset + 24, true)
    if (total > 48 * 1024 * 1024) throw Error('large')
    offset +=
      46 +
      data.getUint16(offset + 28, true) +
      data.getUint16(offset + 30, true) +
      data.getUint16(offset + 32, true)
  }
}

export function parseExcel(buffer) {
  checkArchive(buffer)
  const wb = read(buffer, {
    type: 'array',
    cellHTML: false,
    cellStyles: true,
    cellText: true,
    bookVBA: false,
    cellFormula: false,
  })
  const sheets = []
  let cells = 0,
    chars = 0
  for (const [i, name] of wb.SheetNames.entries()) {
    if (wb.Workbook?.Sheets?.[i]?.Hidden) continue
    const ws = wb.Sheets[name]
    if (!ws || ws['!type']) continue
    const rows = new Map()
    for (const k of Object.keys(ws)) {
      if (!/^[A-Z]+[0-9]+$/.test(k)) continue
      const { r, c } = utils.decode_cell(k)
      if (ws['!rows']?.[r]?.hidden || ws['!cols']?.[c]?.hidden) continue
      const cell = ws[k]
      if (cell.v == null || cell.t === 'z') continue
      const value = String(cell.w ?? cell.v)
        .replace(/\r\n?/g, '\n')
        .trim()
      if (!value) continue
      chars += value.length
      if (++cells > 75000 || chars > 1500000) throw Error('large')
      if (!rows.has(r)) rows.set(r, [])
      rows.get(r).push([c, value])
    }
    if (!rows.size) continue
    const lines = Array.from(rows, ([r, items]) => [
      r + 1,
      items
        .sort(([a], [b]) => a - b)
        .map(([, v]) => v)
        .join(' ｜ '),
    ]).sort(([a], [b]) => a - b)
    sheets.push({ name, lines })
  }
  return sheets
}
if (typeof self !== 'undefined')
  self.onmessage = async ({ data: file }) => {
    try {
      const sheets = parseExcel(await file.arrayBuffer())
      self.postMessage({ sheets })
    } catch (e) {
      self.postMessage({
        error:
          e.message === 'large'
            ? '工作簿内容过多，请只保留需要导入的工作表。'
            : '无法读取文件。请检查格式、去除密码保护，或另存为 .xlsx 后重试。',
      })
    }
  }
