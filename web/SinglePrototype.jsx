import React, { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { StyleProvider } from '@ant-design/cssinjs'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Collapse,
  ConfigProvider,
  Descriptions,
  Empty,
  Flex,
  Form,
  Input,
  Result,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from 'antd'
import zhCN from 'antd/es/locale/zh_CN'
import { Copy, MessageSquareText, RotateCcw, Search } from 'lucide-react'
import './single-prototype.css'

const { Text, Title } = Typography
const states = ['正常', '空白', '加载中', '失败', '无权限']
const theme = {
  token: {
    colorPrimary: '#594ae5',
    colorText: '#202534',
    colorTextSecondary: '#72798c',
    colorBorder: '#dfe2ea',
    borderRadius: 8,
    fontSize: 14,
    controlHeight: 35,
    fontFamily: 'Inter, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
  },
}

// A single observer handles the page's previews, including previews mounted
// in React dialogs. Status refreshes can detach and reattach the same host.
const mounted = new Map()
let observer
function dispose(host) {
  const root = mounted.get(host)
  if (!root) return
  mounted.delete(host)
  if (!mounted.size) {
    observer.disconnect()
    observer = null
  }
  root.unmount()
}

export function singlePrototype(parent, id, p, send) {
  const host = document.createElement('div')
  host.className = 'pw single-prototype'
  host.dataset.key = JSON.stringify([id, p.version, p.accepted, p.feedback])
  parent.append(host)
  const root = createRoot(host)
  mounted.set(host, root)
  host.dispose = () => dispose(host)
  if (!observer) {
    observer = new MutationObserver((records) => {
      if (records.some((record) => record.removedNodes.length)) {
        for (const node of mounted.keys()) if (!node.isConnected) dispose(node)
      }
    })
    observer.observe(document.body, { childList: true, subtree: true })
  }
  // The single-page demo is local even when collaborative sending is enabled.
  root.render(
    <StyleProvider hashPriority="high">
      <ConfigProvider locale={zhCN} theme={theme} button={{ autoInsertSpace: false }}>
        <Prototype id={id} prototype={p} />
      </ConfigProvider>
    </StyleProvider>,
  )
  return host
}

function ExampleTable({ p, rows, selection, setSelection, clear }) {
  const [filters, setFilters] = useState([])
  const [page, setPage] = useState(0)
  const size = p.pageSize || rows.length
  const matches = rows
    .map((row, key) => ({ row, key }))
    .filter(({ row }) =>
      p.filters.every((field, i) => {
        const column = p.fields.indexOf(field)
        const content = column < 0 ? row.join(' ') : row[column]
        return content.toLowerCase().includes((filters[i] || '').trim().toLowerCase())
      }),
    )
  const visible = matches.slice(page * size, (page + 1) * size)
  const checked = visible.filter((item) => selection.has(item.key)).length
  function changeFilters(next) {
    clear()
    setFilters(next)
    setPage(0)
    setSelection(new Set())
  }
  function toggle(keys, value) {
    clear()
    const next = new Set(selection)
    keys.forEach((key) => (value ? next.add(key) : next.delete(key)))
    setSelection(next)
  }
  function turn(delta) {
    clear()
    setPage(page + delta)
  }
  const columns = [
    {
      width: 46,
      key: 'select',
      align: 'center',
      title: (
        <Checkbox
          aria-label="选择本页"
          checked={checked > 0 && checked === visible.length}
          disabled={!visible.length}
          indeterminate={checked > 0 && checked < visible.length}
          onChange={(e) =>
            toggle(
              visible.map((item) => item.key),
              e.target.checked,
            )
          }
        />
      ),
      render: (_, item) => (
        <Checkbox
          aria-label={'勾选第 ' + (item.key + 1) + ' 项'}
          checked={selection.has(item.key)}
          onChange={(e) => toggle([item.key], e.target.checked)}
        />
      ),
    },
    ...p.fields.map((title, i) => ({ title, key: 'field-' + i, render: (_, item) => item.row[i] })),
  ]
  return (
    <Flex vertical gap={14}>
      {!!p.filters.length && (
        <Flex wrap gap={8} align="center">
          {p.filters.map((field, i) => (
            <Input
              key={field}
              type="search"
              allowClear
              aria-label={field}
              prefix={<Search size={14} />}
              placeholder={'筛选 · ' + field}
              value={filters[i] || ''}
              style={{ maxWidth: 224 }}
              onChange={(e) => {
                const next = filters.slice()
                next[i] = e.target.value
                changeFilters(next)
              }}
            />
          ))}
          <Button type="text" icon={<RotateCcw size={14} />} onClick={() => changeFilters([])}>
            重置
          </Button>
        </Flex>
      )}
      <div style={{ overflowX: 'auto' }}>
        <Table
          columns={columns}
          dataSource={visible}
          size="middle"
          pagination={false}
          style={{ minWidth: 46 + p.fields.length * 108 }}
          locale={{ emptyText: '没有匹配的记录' }}
        />
      </div>
      <Flex wrap justify="space-between" align="center" gap={12}>
        <Text type="secondary" aria-live="polite">
          共 {matches.length} 项　已选 {selection.size}
          {p.pageSize ? '　每页 ' + size + ' 条' : ''}
        </Text>
        {matches.length > size && (
          <Space>
            <Button size="small" disabled={page === 0} onClick={() => turn(-1)}>
              上一页
            </Button>
            <Text>
              {page + 1} / {Math.ceil(matches.length / size)}
            </Text>
            <Button size="small" disabled={(page + 1) * size >= matches.length} onClick={() => turn(1)}>
              下一页
            </Button>
          </Space>
        )}
      </Flex>
    </Flex>
  )
}

function StatePreview({ mode, reset }) {
  return (
    <Flex vertical gap={15} align="center" justify="center" className="sp-state">
      {mode === 1 && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无内容" />}
      {mode === 2 && (
        <Space>
          <Spin />
          正在加载…
        </Space>
      )}
      {mode === 3 && <Result status="error" title="加载失败，请重试" />}
      {mode === 4 && <Result status="warning" title="当前账号无权访问" />}
      <Button onClick={reset}>{mode === 3 ? '重试' : '返回正常状态'}</Button>
    </Flex>
  )
}

function Feedback({ context }) {
  const [draft, setDraft] = useState('')
  const [status, setStatus] = useState('')
  const input = useRef(null)
  async function copy() {
    if (!draft.trim()) {
      setStatus('请先填写修改意见。')
      input.current?.focus()
      return
    }
    const prefix = context + ' — '
    const content = draft.startsWith(prefix) ? draft : prefix + draft.trim()
    try {
      await navigator.clipboard.writeText(content)
      setStatus('已复制，请粘贴回原会话。')
    } catch {
      // The intranet HTTP host may not have Clipboard API access.
      setDraft(content)
      setStatus('已选中，请使用系统复制。')
      requestAnimationFrame(() => input.current?.focus({ cursor: 'all' }))
    }
  }
  return (
    <Collapse
      size="small"
      items={[
        {
          key: 'feedback',
          label: (
            <Space>
              <MessageSquareText size={15} />
              把修改意见带回原会话
            </Space>
          ),
          children: (
            <Flex vertical gap={10}>
              <Input.TextArea
                ref={input}
                rows={3}
                value={draft}
                aria-label="修改意见"
                placeholder="例如把下载状态挪到文件名后，再增加一个来源筛选。"
                onChange={(e) => {
                  setDraft(e.target.value)
                  setStatus('')
                }}
              />
              <Flex justify="space-between" align="center" wrap gap={8}>
                <Text type="secondary" role="status">
                  {status || '只在本页起草，复制后发给原 Agent。'}
                </Text>
                <Button icon={<Copy size={15} />} onClick={copy}>
                  复制意见
                </Button>
              </Flex>
            </Flex>
          ),
        },
      ]}
    />
  )
}

function Prototype({ id, prototype: p }) {
  const list = p.layout === 'list'
  const identity = id + ' · v' + p.version
  const rows = p.rows.length
    ? p.rows
    : Array.from({ length: list ? 3 : 1 }, (_, i) => p.fields.map((field) => field + ' ' + (i + 1)))
  const [mode, setMode] = useState(0)
  const [selection, setSelection] = useState(() => new Set())
  const [values, setValues] = useState(() =>
    p.fields.map((_, i) => (p.layout === 'form' && !p.rows.length ? '' : rows[0][i])),
  )
  const [action, setAction] = useState('')
  const [done, setDone] = useState(false)
  const feedback = useRef(null)
  useEffect(() => {
    if (action) feedback.current?.scrollIntoView({ block: 'nearest' })
  }, [action, done])
  const clear = () => {
    setAction('')
    setDone(false)
  }
  function changeMode(next) {
    clear()
    setMode(next)
  }
  const actions = (
    <Flex wrap gap={8}>
      {p.actions.map((name, i) => (
        <Button
          key={name}
          type={i ? 'default' : 'primary'}
          onClick={() => {
            setDone(false)
            setAction(name)
          }}
        >
          {name}
        </Button>
      ))}
    </Flex>
  )
  const summary = list
    ? selection.size
      ? '已选择 ' + selection.size + ' 项　' + [...selection].map((index) => rows[index][0]).join('、')
      : '尚未勾选记录，请核对操作范围。'
    : p.fields.map((name, i) => name + ' · ' + (values[i] || '未填写')).join('　')
  return (
    <Flex vertical gap={14}>
      <Flex align="center" justify="space-between" wrap gap={10}>
        <Space>
          <Text type="secondary">{identity}　/　低保真</Text>
          <Tag color={p.accepted ? 'success' : p.feedback ? 'warning' : 'purple'}>
            {p.accepted ? '已确认' : p.feedback ? '待修改' : '讨论中'}
          </Tag>
        </Space>
        <Space.Compact size="small">
          {states.map((label, i) => (
            <Button
              key={label}
              aria-pressed={mode === i}
              type={mode === i ? 'primary' : 'default'}
              onClick={() => changeMode(i)}
            >
              {label}
            </Button>
          ))}
        </Space.Compact>
      </Flex>
      <Card size="small" title={<Text type="secondary">交互演示 · 仅示例数据</Text>}>
        <Flex vertical gap={18}>
          <Flex wrap align="center" justify="space-between" gap={12}>
            <Title level={4} style={{ margin: 0 }}>
              {p.title}
            </Title>
            {list && mode === 0 && actions}
          </Flex>
          <div hidden={mode !== 0}>
            {list ? (
              <ExampleTable
                p={p}
                rows={rows}
                selection={selection}
                setSelection={setSelection}
                clear={clear}
              />
            ) : (
              <Flex vertical gap={18}>
                {p.layout === 'detail' ? (
                  <Descriptions
                    size="small"
                    bordered
                    column={2}
                    items={p.fields.map((name, i) => ({ key: i, label: name, children: values[i] }))}
                  />
                ) : (
                  <Form layout="vertical" component={false}>
                    <div className="sp-fields">
                      {p.fields.map((name, i) => (
                        <Form.Item key={name} label={name}>
                          <Input
                            aria-label={name}
                            placeholder={'填写' + name}
                            value={values[i]}
                            onChange={(e) => {
                              const next = values.slice()
                              next[i] = e.target.value
                              setValues(next)
                              clear()
                            }}
                          />
                        </Form.Item>
                      ))}
                    </div>
                  </Form>
                )}
                {actions}
              </Flex>
            )}
          </div>
          {mode !== 0 && <StatePreview mode={mode} reset={() => changeMode(0)} />}
          <div ref={feedback} aria-live="polite" hidden={!action}>
            {action &&
              (done ? (
                <Alert
                  showIcon
                  type="success"
                  message={'已模拟「' + action + '」。没有发送数据或执行操作。'}
                  action={
                    <Button size="small" onClick={clear}>
                      关闭
                    </Button>
                  }
                />
              ) : (
                <Alert
                  showIcon
                  message={action + '　/　模拟操作'}
                  description={
                    <Flex vertical gap={12}>
                      {summary}
                      <Space>
                        <Button onClick={clear}>取消</Button>
                        <Button type="primary" onClick={() => setDone(true)}>
                          模拟完成
                        </Button>
                      </Space>
                    </Flex>
                  }
                />
              ))}
          </div>
        </Flex>
      </Card>
      <Alert
        type="info"
        message="这版请看"
        description={
          <Flex vertical gap={6}>
            {p.note}
            {p.feedback && <Text type="secondary">已记录意见　{p.feedback}</Text>}
          </Flex>
        }
      />
      <Feedback
        context={identity + ' · ' + p.title + ' · ' + states[mode] + (action ? ' · ' + action : '')}
      />
    </Flex>
  )
}
