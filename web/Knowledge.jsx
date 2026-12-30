import { createPortal } from 'react-dom'
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  Button,
  Card,
  Collapse,
  Descriptions,
  Dropdown,
  Empty,
  Flex,
  Input,
  Modal,
  Select,
  Tag,
  Tooltip,
  Typography,
  Upload,
} from 'antd'
import {
  BookOutlined,
  DownloadOutlined,
  EditOutlined,
  EllipsisOutlined,
  FileMarkdownOutlined,
  FileTextOutlined,
  PlusOutlined,
  RightOutlined,
  SearchOutlined,
  UploadOutlined,
} from '@ant-design/icons'
import { topicTitle } from './Workspace.jsx'
import { acceptKnowledge, classify, formats, planUpload, readKnowledgeFile } from './knowledgeImport.js'
import './knowledge.css'

const { Text } = Typography
const libraries = ['norms', 'implementation']
const levels = {
  must: '强制规范',
  default: '默认规范',
  reference: '参考资料',
  doc: '文档',
  code: '代码',
  api: '接口',
  ui: '界面',
  test: '自测',
}
const errors = {
  no_access: '没有该项目版本的写入权限，请联系项目经理。',
  sample_readonly: '演练资料只读，请切换至正式项目版本。',
  private_data: '资料含疑似凭据或本机路径，请脱敏后再上传。',
  stale_library: '其他成员刚更新了资料，已刷新列表。请重新选择文件。',
  invalid_knowledge_text: '请检查文件名，移除特殊字符后再上传。',
  document_size: '每份文档上限 500 KB，归档正文合计上限 1 MB。',
}
function Overview({ summary, go }) {
  const count = libraries.reduce((sum, lib) => sum + (summary[lib]?.count || 0), 0)
  const examples = summary.pinned?.slice(0, 3) ?? []
  return (
    <Card
      className="kb-overview"
      title="项目知识库"
      extra={
        <Button type="link" onClick={go}>
          查看
          <RightOutlined />
        </Button>
      }
    >
      <Flex gap={12} align="center">
        <span className="kb-icon">
          <BookOutlined />
        </span>
        <Flex vertical>
          <Text strong>{count ? '已收录 ' + count + ' 份资料' : '暂无项目资料'}</Text>
          <Text type="secondary">
            {summary.pinned?.length
              ? summary.pinned.length + ' 条规范随任务提供给 Agent'
              : '供项目成员和 Agent 按需检索'}
          </Text>
        </Flex>
      </Flex>
      {examples.map((row) => (
        <Text key={row.topic} className="kb-example" ellipsis={{ tooltip: row.text }}>
          {row.text}
        </Text>
      ))}
    </Card>
  )
}

function DocumentText({ row, query }) {
  const box = useRef(null)
  const pos = query ? row.document.toLowerCase().indexOf(query) : -1
  useLayoutEffect(() => {
    const match = box.current.querySelector('mark')
    box.current.scrollTop = match ? Math.max(0, match.offsetTop - 42) : 0
  }, [row, query])
  return (
    <div className="kb-document">
      <Flex align="center" gap={6}>
        <Tag bordered={false} color="purple">
          {formats[row.format]}
        </Tag>
        <Text type="secondary" copyable={{ text: row.document }}>
          正文 · {row.document.length.toLocaleString()} 字符
        </Text>
      </Flex>
      <div ref={box} className="kb-document-text" tabIndex={0} role="region" aria-label="文档正文">
        {pos < 0 ? (
          row.document
        ) : (
          <>
            {row.document.slice(0, pos)}
            <mark>{row.document.slice(pos, pos + query.length)}</mark>
            {row.document.slice(pos + query.length)}
          </>
        )}
      </div>
    </div>
  )
}

function rowsOf(data) {
  return libraries
    .flatMap((lib) =>
      (data[lib]?.items ?? []).map((row) => {
        const name = topicTitle(row.topic)
        const title = row.document ? row.source : name
        const category = classify(row)
        const description =
          row.text === '【' + category + '】' + row.value
            ? row.document
                ?.replace(/^\s*#+\s*/, '')
                .slice(0, 400)
                .replace(/\s+/g, ' ')
                .trim()
            : row.text
        return {
          key: lib + '/' + row.topic,
          row,
          name,
          lib,
          title,
          category,
          description,
          search: [
            title,
            row.topic,
            name,
            category,
            row.value,
            row.text,
            row.source,
            row.applies,
            row.document,
          ]
            .join(' ')
            .toLowerCase(),
        }
      }),
    )
    .sort((a, b) => Number(!!b.row.document) - Number(!!a.row.document))
}

const ruleName = (r) =>
  ({
    'display.pageSize': '每页 ' + r.value + ' 条',
    'technical.timeout': '请求超时 ' + r.value + ' 秒',
    'business.retention': '保留 ' + r.value + ' 天',
  })[r.topic] || r.topic + ' = ' + r.value

function Detail({ item, pack, edit, close, query, data, adopt }) {
  const [chosen, setChosen] = useState(null)
  const [scope, setScope] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const leads =
    data.knowledge?.index?.suggestions.filter((t) => t.library === item.lib && t.id === item.row.topic) ?? []
  async function publish() {
    if (saving || !scope.trim()) return
    setSaving(true)
    try {
      await adopt(chosen, scope.trim())
      close()
    } catch (e) {
      setError(errors[e.message] || '发布失败，请刷新后核对文档和权限。')
    } finally {
      setSaving(false)
    }
  }
  const { row, title, name, category } = item
  return (
    <Modal
      open
      title={<span className="kb-title">{title}</span>}
      width={800}
      onCancel={close}
      footer={
        edit ? (
          <Button icon={<EditOutlined />} onClick={edit}>
            编辑条目
          </Button>
        ) : null
      }
    >
      <Flex vertical gap={15}>
        <Flex gap={6} align="center" wrap>
          <Tag bordered={false} color="geekblue">
            {category}
          </Tag>
          <Tag bordered={false}>{levels[row.level]}</Tag>
          <Text type="secondary">
            {pack.baseline} · 修订 {pack.revision}
          </Text>
        </Flex>
        {leads.map((r) => (
          <Flex align="center" gap={8} key={r.line} wrap>
            <Tag color={r.conflict ? 'orange' : r.official ? 'green' : 'blue'}>
              {r.conflict ? '口径不同' : r.official ? '已发布' : '规范建议'}
            </Tag>
            <Text>{ruleName(r)}</Text>
            <Text type="secondary">第 {r.line} 行</Text>
            {r.conflict && (
              <Text type="secondary">
                {r.official ? '已发布 ' + r.official + ' ' : ''}
                {r.observed ? '代码 ' + r.observed : ''}
              </Text>
            )}
            {!r.conflict && !r.official && adopt && (
              <Button
                size="small"
                type="link"
                onClick={() => {
                  setChosen(r)
                  setScope(r.topic === 'display.pageSize' ? '普通列表' : '')
                  setError('')
                }}
              >
                设为{levels[r.level]}
              </Button>
            )}
          </Flex>
        ))}
        {chosen && (
          <Modal
            title={'发布' + levels[chosen.level]}
            open
            onCancel={() => setChosen(null)}
            confirmLoading={saving}
            onOk={publish}
            okText="确认发布"
            okButtonProps={{ disabled: !scope.trim() }}
          >
            <Flex vertical gap={12}>
              <Text>
                {ruleName(chosen)} · {chosen.source} 第 {chosen.line} 行
              </Text>
              <Input
                aria-label="适用范围"
                addonBefore="适用范围"
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                maxLength={80}
                placeholder="例如 普通列表"
              />
              {error && <Alert type="warning" message={error} />}
            </Flex>
          </Modal>
        )}
        {row.document && <DocumentText row={row} query={query} />}
        <Descriptions
          size="small"
          column={1}
          items={[
            ...(name !== title ? [{ key: 'name', label: '主题', children: name }] : []),
            { key: 'applies', label: '适用范围', children: row.applies },
            ...(row.value !== name ? [{ key: 'value', label: '结论', children: row.value }] : []),
            { key: 'text', label: 'Agent 摘要', children: row.text },
            ...(!row.document ? [{ key: 'source', label: '来源', children: row.source }] : []),
          ]}
        />
      </Flex>
    </Modal>
  )
}

function download(pack) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }))
  link.download = [pack.projectNo, pack.projectVersion, pack.library, pack.revision].join('-') + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

function Browser({ a, store, open, actions }) {
  const [local, setLocal] = useState(null)
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('')
  const [active, setActive] = useState(null)
  const [notice, setNotice] = useState(null)
  const [busy, setBusy] = useState(false)
  const uploading = useRef(false)
  const current = useRef(false)
  useLayoutEffect(() => {
    current.current = true
    return () => {
      current.current = false
    }
  }, [])
  const data =
    local && local.revision > (store[local.library]?.revision ?? 0)
      ? { ...store, [local.library]: local }
      : store
  const sample = data.norms?.sample || data.implementation?.sample
  const writable = (lib) => !sample && (data.rights?.[lib] ?? data.manage)
  const editable = libraries.find(writable)
  const uploadOnly = !editable && !sample && data.rights?.upload
  const target = editable || (uploadOnly ? 'implementation' : null)
  const rows = useMemo(() => rowsOf(data), [data.norms, data.implementation])
  const index = data.knowledge?.index
  const pending = data.maintenance?.pending ?? []
  const sources = data.maintenance?.sources ?? []
  const differences = data.knowledge?.differences ?? []
  const query = search.trim().toLowerCase()
  const categories = [...new Set(rows.map((item) => item.category))]
  const selected = categories.includes(filter) ? filter : ''
  const [matches, match] = useState([])
  React.useEffect(() => {
    match([])
    if (query.length < 2 || query.length > 120) return
    let active = true
    const timer = setTimeout(
      () =>
        a
          .api('semantic', { projectNo: data.projectNo, projectVersion: data.projectVersion, query })
          .then((r) => {
            if (active) match(r.hits.map((t) => t.library + '/' + t.topic))
          })
          .catch(() => {}),
      450,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [query, data.projectNo, data.projectVersion, data.norms?.revision, data.implementation?.revision])
  const results = rows
    .filter(
      (item) =>
        (!selected || item.category === selected) &&
        (item.search.includes(query) || matches.includes(item.key)),
    )
    .sort(
      (a, b) =>
        (a.search.includes(query) ? -1 : matches.indexOf(a.key)) -
        (b.search.includes(query) ? -1 : matches.indexOf(b.key)),
    )
  const detail = rows.find((item) => item.key === active)
  const clear = () => {
    setSearch('')
    setFilter('')
  }
  function refresh() {
    window.PatrolUI?.refresh?.()
    a.retry?.()
  }
  async function upload(files) {
    if (!target || uploading.current) return
    uploading.current = true
    setBusy(true)
    setNotice(null)
    try {
      if (files.some((f) => /\.json$/i.test(f.name))) {
        if (files.length !== 1) throw Error('JSON 快照需单独导入，请只选一个文件。')
        const { pack } = await readKnowledgeFile(files[0])
        const entries = Array.isArray(pack) ? pack : pack?.items
        const lib =
          pack?.library ||
          (['must', 'default', 'reference'].includes(entries?.[0]?.level) ? 'norms' : 'implementation')
        if (!libraries.includes(lib) || !writable(lib)) throw Error('no_access')
        if (current.current) open('workspace', lib, files[0])
        return
      }
      if (files.length > 200 || files.reduce((sum, f) => sum + f.size, 0) > 1024 * 1024)
        throw Error('每次最多上传 200 份资料，文件总大小不超过 1 MB。')
      const contents = await Promise.all(
        files.map(async (f) => ({
          name: f.name,
          ...(await readKnowledgeFile(f)),
        })),
      )
      if (!current.current) return
      const { request, added, skipped } = planUpload(data, target, contents)
      if (!added.length) {
        setNotice({
          type: 'info',
          message: '同名文档内容一致，已跳过重复上传。',
        })
        return
      }
      const result = uploadOnly
        ? await a.workspaceApi('upload', { ...request, items: added })
        : await a.workspaceApi('publish', request)
      if (!current.current) return
      setLocal({
        projectNo: data.projectNo,
        projectVersion: data.projectVersion,
        library: target,
        sample: false,
        baseline: request.baseline,
        revision: result.revision,
        items: request.items,
      })
      clear()
      const names = [...new Set(added.map(classify))]
      setNotice({
        type: 'success',
        message:
          added.length +
          ' 份文档已归档至「' +
          names.join('、') +
          '」' +
          (skipped ? '，跳过 ' + skipped + ' 份重复文档' : '') +
          '。',
      })
      refresh()
    } catch (e) {
      if (!current.current) return
      setNotice({
        type: 'error',
        message:
          e instanceof SyntaxError
            ? 'JSON 格式错误，请检查文件。'
            : errors[e.message] ||
              (/[\u4e00-\u9fff]/.test(e.message) ? e.message : '上传未确认，请刷新列表后重试。'),
      })
      if (['no_access', 'stale_library'].includes(e.message)) refresh()
    } finally {
      uploading.current = false
      if (current.current) setBusy(false)
    }
  }
  const menu = [
    ...libraries
      .filter((lib) => writable(lib) && (data[lib]?.items.length || 0) < 200)
      .map((lib) => ({
        key: 'add-' + lib,
        label: lib === target ? '新增条目' : '新增代码资料',
        icon: <PlusOutlined />,
        onClick: () => open('workspace', lib, null),
      })),
    ...libraries
      .filter((lib) => data[lib])
      .map((lib) => ({
        key: 'json-' + lib,
        label: lib === 'norms' ? '导出文档快照 JSON' : '导出代码资料快照 JSON',
        icon: <DownloadOutlined />,
        onClick: () => download(data[lib]),
      })),
  ]
  return (
    <Card className="kb-main">
      <Flex vertical gap={16}>
        <Flex gap={10} align="center" wrap>
          <Input
            aria-label="搜索项目知识"
            placeholder="搜索标题、摘要或正文"
            className="kb-search"
            prefix={<SearchOutlined />}
            allowClear
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            aria-label="文档分类"
            value={selected}
            style={{ width: 155 }}
            onChange={setFilter}
            options={[
              { label: '全部分类', value: '' },
              ...categories.map((value) => ({ value, label: value })),
            ]}
          />
          <Text className="kb-total" type="secondary">
            {results.length} 份
          </Text>
          {actions &&
            createPortal(
              <>
                {target ? (
                  <Upload
                    accept={uploadOnly ? '.md,.markdown,.html,.htm,.txt' : acceptKnowledge}
                    multiple
                    showUploadList={false}
                    disabled={busy}
                    beforeUpload={(file, list) => {
                      if (file === list[0]) upload(list)
                      return Upload.LIST_IGNORE
                    }}
                  >
                    <Tooltip
                      title={
                        uploadOnly
                          ? '可新增 Markdown、TXT 或 HTML，每份最多 500 KB'
                          : 'Markdown、TXT 或 HTML，每份最多 500 KB。JSON 快照可单独导入。'
                      }
                    >
                      <Button type="primary" loading={busy} icon={<UploadOutlined />}>
                        导入文档
                      </Button>
                    </Tooltip>
                  </Upload>
                ) : (
                  <Tooltip title={sample ? '演练资料只读' : '当前角色没有文档上传或编辑权限'}>
                    <span>
                      <Button disabled icon={<UploadOutlined />}>
                        导入文档
                      </Button>
                    </span>
                  </Tooltip>
                )}
              </>,
              actions,
            )}
          {!!menu.length && (
            <Dropdown disabled={busy} trigger={['click']} menu={{ items: menu }} placement="bottomRight">
              <Button icon={<EllipsisOutlined />} aria-label="更多操作" />
            </Dropdown>
          )}
        </Flex>
        {(pending.length > 0 || sources.length > 0 || differences.length > 0) && (
          <Collapse
            size="small"
            ghost
            items={[
              {
                key: 'updates',
                label: (
                  <Flex gap={8} align="center" wrap>
                    <Text strong>项目实现</Text>
                    {!!sources.length && <Text type="secondary">{sources.length} 个分支已跟踪</Text>}
                    {!!pending.length && <Tag color="orange">{pending.length} 项等待 Agent 复核</Tag>}
                    {!!differences.length && <Tag color="gold">{differences.length} 项与规范不同</Tag>}
                  </Flex>
                ),
                children: (
                  <Flex vertical gap={8}>
                    {sources.map((s) => (
                      <Text key={JSON.stringify([s.repository, s.branch])}>
                        {s.repository} · {s.branch}　
                        <Text code>
                          {s.gap ? '等待核对分支' : s.deleted ? '分支已删除' : s.head.slice(0, 10)}
                        </Text>{' '}
                        <Text type="secondary">
                          {s.via === 'push' ? 'Git 推送' : 'Agent 采集'} · {new Date(s.at).toLocaleString()}
                        </Text>
                      </Text>
                    ))}
                    {pending.map((t) => (
                      <Text key={t.topic}>
                        {topicTitle(t.topic)} · {t.path} <Text type="secondary">已暂停引用</Text>
                      </Text>
                    ))}
                    {differences.map((t) => (
                      <Text key={t.topic}>
                        {topicTitle(t.topic)} · 规范 {t.expected} · 代码 {t.observed}{' '}
                        <Text type="secondary">{t.source}</Text>
                      </Text>
                    ))}
                  </Flex>
                ),
              },
            ]}
          />
        )}
        {notice && (
          <Alert {...notice} key={notice.message} showIcon closable onClose={() => setNotice(null)} />
        )}
        {!results.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={rows.length ? '没有匹配的资料' : '暂无项目资料'}
          >
            {rows.length ? (
              <Button onClick={clear}>清除筛选</Button>
            ) : (
              <Text type="secondary">
                {target ? '上传后自动归档，供成员和 Agent 检索。' : '仅有查看权限'}
              </Text>
            )}
          </Empty>
        ) : (
          <div className="kb-list">
            {results.map((item) => {
              const { row, key, title, category, description, name } = item
              const rules =
                index?.suggestions.filter((r) => r.library === item.lib && r.id === row.topic) ?? []
              const copy = index?.duplicates.find((r) => r.library === item.lib && r.id === row.topic)
              const Icon =
                row.format === 'markdown'
                  ? FileMarkdownOutlined
                  : row.document
                    ? FileTextOutlined
                    : BookOutlined
              return (
                <div key={key} className="kb-row">
                  <span className="kb-icon">
                    <Icon />
                  </span>
                  <div className="kb-summary">
                    <Button
                      type="text"
                      className="kb-open"
                      aria-label={'查看文档 ' + title}
                      title={title}
                      onClick={() => setActive(key)}
                    >
                      {title}
                    </Button>
                    <div className="kb-excerpt">{description}</div>
                  </div>
                  {row.document && name.match(/ \d+$/) && name !== title.replace(/\.[^.]+$/, '') && (
                    <Text type="secondary" className="kb-copy">
                      {name}
                    </Text>
                  )}
                  {!item.search.includes(query) && <Tag color="cyan">语义相关</Tag>}
                  {copy && (
                    <Tooltip title={'与 ' + copy.original + ' 正文相同'}>
                      <Tag>相同内容</Tag>
                    </Tooltip>
                  )}
                  {rules.some((r) => r.conflict) ? (
                    <Tag color="orange">口径不同</Tag>
                  ) : (
                    rules.some((r) => !r.official) && (
                      <Tag color="blue">{rules.filter((r) => !r.official).length} 条规范建议</Tag>
                    )
                  )}
                  {['must', 'default'].includes(row.level) && (
                    <Tag color="purple" bordered={false}>
                      {levels[row.level]}
                    </Tag>
                  )}
                  <Tag className="kb-category" color="geekblue" bordered={false}>
                    {category}
                  </Tag>
                  {!['must', 'default'].includes(row.level) && (
                    <Text type="secondary" className="kb-kind">
                      {formats[row.format] || levels[row.level]}
                    </Text>
                  )}
                  <RightOutlined className="kb-arrow" />
                </div>
              )
            })}
          </div>
        )}
      </Flex>
      {detail && (
        <Detail
          data={data}
          adopt={
            writable('norms') && !busy
              ? async (r, applies) => {
                  await a.workspaceApi('adopt', {
                    projectNo: data.projectNo,
                    projectVersion: data.projectVersion,
                    base: data.norms?.revision ?? 0,
                    implementationRevision: data.implementation?.revision ?? 0,
                    id: r.id,
                    line: r.line,
                    library: r.library,
                    applies,
                  })
                  setNotice({
                    type: 'success',
                    message: '规范已发布，Agent 下次读取项目时生效。',
                  })
                  refresh()
                }
              : null
          }
          item={detail}
          query={query}
          pack={data[detail.lib]}
          close={() => setActive(null)}
          edit={
            writable(detail.lib) && !busy
              ? () => {
                  setActive(null)
                  open('workspace', detail.lib, detail.row.topic)
                }
              : null
          }
        />
      )}
    </Card>
  )
}

export function Knowledge({ full = false, a, d, open, store, actions }) {
  if (!full) return <Overview summary={d.doc.knowledge} go={() => a.go('knowledge')} />
  return (
    <Browser
      actions={actions}
      key={store.projectNo + '/' + store.projectVersion}
      a={a}
      store={store}
      open={open}
    />
  )
}
