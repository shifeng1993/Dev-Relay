export const topics = {
  'display.pageSize': '每页条数',
  'display.page': '页面展示',
  'display.layout': '页面布局',
  'display.copy': '界面文案',
  'display.defaultDevice': '默认设备',
  'business.retention': '文件保留期限',
  'business.exportScope': '导出范围',
  'business.exportFormat': '导出格式',
  'business.exportLimit': '导出数量限制',
  'business.historyEntry': '历史记录入口',
  'permission.history': '历史记录查看权限',
  'permission.owner': '数据归属权限',
  'permission.export': '导出权限',
  'technical.quota': '资源配额',
  'technical.export': '导出实现',
  'technical.i18n': '国际化',
}
export const encodedTopic = /^(display|business|permission|technical)\.u1_([A-Za-z0-9_-]+)$/
export const unsafe =
  /[<>\x00-\x1f]|https?:\/\/|(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]|[A-Z]:[\\/]|\/Users\/|\/home\/|-----BEGIN|\bsk-[\w-]{10,}|bearer\s+\S+/i

// The server uses stable ASCII topic IDs for routing and comparison. Preserve all
// existing IDs. New short labels round-trip without a second project dictionary.
export function customTopic(category, title) {
  if (!title || unsafe.test(title)) return ''
  const name = btoa(String.fromCharCode(...new TextEncoder().encode(title)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
  return category + '.u1_' + name
}
export function topicTitle(topic) {
  if (Object.hasOwn(topics, topic)) return topics[topic]
  const match = encodedTopic.exec(topic)
  if (match) {
    try {
      const raw = atob(match[2].replaceAll('-', '+').replaceAll('_', '/'))
      const label = new TextDecoder('utf-8', { fatal: true }).decode(
        Uint8Array.from(raw, (c) => c.charCodeAt(0)),
      )
      if (customTopic(match[1], label) === topic) return label
    } catch {
      /* Unknown IDs remain readable and editable as supplied. */
    }
  }
  return topic
}
