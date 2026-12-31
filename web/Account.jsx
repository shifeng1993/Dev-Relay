import { RoleTags } from './RoleTags.jsx'
import React, { useEffect, useRef, useState } from 'react'
import {
  Alert,
  App,
  Dropdown,
  Button,
  Collapse,
  Empty,
  Flex,
  Form,
  Input,
  List,
  Modal,
  Popconfirm,
  Tooltip,
  Select,
  Skeleton,
  Space,
  Switch,
  Tag,
  Typography,
} from 'antd'
import { Copy, Eye, EyeOff, Ellipsis, RefreshCw, ShieldCheck, Search } from 'lucide-react'
import './account.css'

const { Text } = Typography
const roles = {
  pm: '项目经理',
  product: '产品经理',
  front: '前端',
  back: '后端',
  ui: 'UI',
  devtest: '研发自测',
  admin: '管理端',
}
const options = (pairs) => pairs.map(([value, label]) => ({ value, label }))
const wide = { width: '100%', minWidth: 0 }
const mono = { fontFamily: 'ui-monospace, Consolas, monospace', fontSize: 13, resize: 'none' }

function Access({ data, run, busy }) {
  const { modal, message } = App.useApp()
  const [visible, show] = useState(false)
  const [format, choose] = useState('通用 JSON')
  const [fallback, setFallback] = useState('')
  const url = location.origin + '/mcp'
  const formats = ['通用 JSON', 'Codex TOML', 'VS Code']
  const key = data.key
  function config(token) {
    const headers = { Authorization: 'Bearer ' + token }
    if (format === 'Codex TOML')
      return (
        '[mcp_servers."patrol"]\nurl = "' +
        url +
        '"\nhttp_headers = { Authorization = "' +
        headers.Authorization +
        '" }'
      )
    return JSON.stringify(
      { [format === 'VS Code' ? 'servers' : 'mcpServers']: { patrol: { type: 'http', url, headers } } },
      null,
      2,
    )
  }
  async function copy(kind) {
    setFallback('')
    const token = kind === '地址' ? null : key || (await run('key_read'))?.key
    const value = kind === '地址' ? url : !token ? null : kind === '配置' ? config(token) : token
    if (!value) return
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(value)
      else {
        const el = document.createElement('textarea')
        el.value = value
        el.readOnly = true
        el.style.cssText = 'position:fixed;top:0;left:0;opacity:0'
        document.body.append(el)
        try {
          el.select()
          if (!document.execCommand('copy')) throw Error()
        } finally {
          el.remove()
        }
      }
      message.success(kind + '已复制')
    } catch {
      if (kind === '地址') message.warning('请手动复制地址')
      else
        modal.confirm({
          title: '复制失败，显示含 Key 的内容？',
          okText: '显示后手动复制',
          cancelText: '取消',
          onOk: () => setFallback(value),
        })
    }
  }
  function manage({ key: op }) {
    const label = op === 'key_reset' ? '重置' : '撤销'
    modal.confirm({
      title: label + '个人 Key？',
      content: '所有项目的旧 Key 将立即失效。',
      okText: label,
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        setFallback('')
        show(false)
        return run(op)
      },
    })
  }
  const copyBtn = (label) => (
    <Tooltip title={'复制' + label}>
      <Button
        disabled={!!busy}
        type="text"
        aria-label={'复制' + label}
        icon={<Copy size={16} />}
        onClick={() => copy(label)}
      />
    </Tooltip>
  )
  return (
    <Flex vertical gap={18} className="ac-mcp">
      <Text type="secondary">在 Agent 的 MCP 设置中添加 Streamable HTTP 服务，选择 Bearer 认证。</Text>
      <Flex vertical gap={6}>
        <Text strong>服务地址</Text>
        <Input readOnly aria-label="服务地址" style={mono} value={url} suffix={copyBtn('地址')} />
      </Flex>
      <Flex vertical gap={6}>
        <Flex justify="space-between" align="center">
          <Text strong>个人 Key</Text>
          {data.active && (
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'key_reset', label: '重置 Key' },
                  { key: 'key_revoke', label: '撤销 Key', danger: true },
                ],
                onClick: manage,
              }}
            >
              <Button
                type="text"
                size="small"
                disabled={!!busy}
                icon={<Ellipsis size={18} />}
                aria-label="管理个人 Key"
              />
            </Dropdown>
          )}
        </Flex>
        {data.active ? (
          <Input
            aria-label="个人 Key"
            readOnly
            style={mono}
            value={visible && key ? key : '••••••••••••••••••••••••'}
            suffix={
              <Flex gap={2}>
                <Button
                  type="text"
                  disabled={!!busy}
                  aria-label={visible ? '隐藏个人 Key' : '查看个人 Key'}
                  icon={visible ? <EyeOff size={16} /> : <Eye size={16} />}
                  onClick={async () => {
                    setFallback('')
                    show(!visible && !!(key || (await run('key_read'))?.key))
                  }}
                />
                {copyBtn('Key')}
              </Flex>
            }
          />
        ) : (
          <Button type="primary" block loading={busy === 'key_issue'} onClick={() => run('key_issue')}>
            领取个人 Key
          </Button>
        )}
      </Flex>
      {data.active && (
        <Space.Compact block>
          <Select
            aria-label="配置格式"
            disabled={!!busy}
            style={{ flex: 1 }}
            options={formats.map((value) => ({ value, label: value }))}
            value={format}
            onChange={(v) => {
              choose(v)
              setFallback('')
            }}
          />
          <Button type="primary" icon={<Copy size={15} />} disabled={!!busy} onClick={() => copy('配置')}>
            复制配置
          </Button>
        </Space.Compact>
      )}
      {fallback && (
        <Flex vertical gap={6}>
          <Text>请手动复制</Text>
          <Input.TextArea
            readOnly
            autoFocus
            onFocus={(e) => e.target.select()}
            rows={3}
            value={fallback}
            style={mono}
          />
          <Button onClick={() => setFallback('')}>收起</Button>
        </Flex>
      )}
      <Flex className="ac-privacy" align="center" gap={6}>
        <ShieldCheck size={15} />
        {location.protocol === 'http:' ? 'HTTP 明文传输，仅限可信内网。' : ''}配置含个人 Key，请勿分享。
      </Flex>
    </Flex>
  )
}

// Match the existing workspace agent endpoint. Never pass the plaintext token to api().
function seal(agent, destination, token) {
  const nacl = window.nacl
  const b64 = (bytes) => btoa(String.fromCharCode(...bytes))
  const pair = nacl.box.keyPair()
  const bytes = new TextEncoder().encode(JSON.stringify({ token, destination, binding: agent.binding }))
  try {
    const iv = nacl.randomBytes(24)
    const server = Uint8Array.from(atob(agent.publicKey), (v) => v.charCodeAt(0))
    const cipher = nacl.box(bytes, iv, server, pair.secretKey)
    return { cipher: b64(cipher), iv: b64(iv), client: b64(pair.publicKey) }
  } finally {
    pair.secretKey.fill(0)
    bytes.fill(0)
  }
}

function Research({ agent: a, prefs: p, run, busy, dirtyRef }) {
  const [form] = Form.useForm()
  const initial = a.models.find((m) => m.model === a.model) ?? a.models[0]
  const initialSource = a.active ? initial.destination : p.worker ? 'worker' : 'library'
  const initialWait = a.active ? a.wait : (p.wait ?? 60)
  const [enabled, setEnabled] = useState(!!(a.active || p.offline))
  const [source, setSource] = useState(initialSource)
  const model = enabled && a.models.find((m) => m.destination === source)
  const saved = a.available && model?.model === a.model
  const changed = !!Form.useWatch('token', form)?.trim()
  const currentWait = Form.useWatch('wait', form) ?? initialWait
  const dirty =
    enabled !== !!(a.active || p.offline) ||
    (enabled && (source !== initialSource || currentWait !== initialWait || changed))
  useEffect(() => {
    dirtyRef.current = dirty
    return () => {
      dirtyRef.current = false
    }
  }, [dirtyRef, dirty])
  const methods = [
    ['library', '项目知识库'],
    ...(p.external ? [['worker', '项目检索程序']] : []),
    ...a.models.map((m) => [m.destination, '个人模型 · ' + m.model]),
  ]
  function save({ wait, token }) {
    if (!dirty) return
    const args = { mode: !enabled ? 'off' : model ? 'model' : source, wait: wait ?? 60 }
    if (model) {
      args.destination = source
      if (token?.trim()) {
        try {
          args.sealed = seal(a, source, token.trim())
        } catch {
          form.setFields([{ name: 'token', errors: ['无法加密，请重新打开后重试。'] }])
          return
        }
        form.setFieldValue('token', '')
      }
    }
    run('research', args)
  }
  return (
    <Form
      layout="vertical"
      className="ac-research"
      form={form}
      onFinish={save}
      disabled={!!busy}
      initialValues={{ wait: initialWait }}
    >
      <Flex className="ac-research-toggle" gap={12} align="center">
        <Search size={19} />
        <Flex vertical gap={3} style={{ flex: 1 }}>
          <Text strong>离线时查资料</Text>
          <Text type="secondary">资料附在「我的协作」核实待办中，由你回复。</Text>
        </Flex>
        <Switch aria-label="离线时查资料" checked={enabled} onChange={setEnabled} />
      </Flex>
      {a.configured && !a.available && (
        <Alert type="warning" showIcon message="原模型不可用，请更换模型或移除 Key。" />
      )}
      {enabled && (
        <>
          <Form.Item name="wait" label="此版本的网页和 MCP 均无活动时">
            <Select
              aria-label="离线等待时间"
              options={options([
                [15, '15 秒后查找'],
                [60, '1 分钟后查找'],
                [180, '3 分钟后查找'],
              ])}
            />
          </Form.Item>
          {methods.length > 1 && (
            <Form.Item label="查找方式">
              <Select
                aria-label="查找方式"
                value={source}
                options={options(methods)}
                onChange={(v) => {
                  form.resetFields(['token'])
                  setSource(v)
                }}
              />
            </Form.Item>
          )}
          {source === 'worker' && <Alert type="info" message="项目检索程序将收到问题和相关资料。" />}
          {model && (
            <Form.Item
              name="token"
              label="模型 API Key"
              preserve={false}
              extra={'向 ' + model.host + ' 发送问题和资料摘要，按个人账号计费。手动改稿也可使用此模型。'}
              rules={[
                {
                  validator: (_, v) =>
                    /^[!-~]{8,4096}$/.test(v?.trim() || '') || (!v?.trim() && saved)
                      ? Promise.resolve()
                      : Promise.reject(Error('请输入有效的模型 API Key。')),
                },
              ]}
            >
              <Input.Password
                autoComplete="new-password"
                maxLength={4096}
                placeholder={saved ? '已保存，留空沿用' : '填写本人的模型 API Key'}
              />
            </Form.Item>
          )}
        </>
      )}
      <Flex justify="space-between" align="center">
        <div>
          {a.configured && (
            <Popconfirm
              title="移除模型 Key？"
              description={a.active ? '个人模型将停止查找资料和手动改稿。' : '手动改稿将无法使用此 Key。'}
              okText="移除"
              cancelText="取消"
              okButtonProps={{ danger: true }}
              onConfirm={() => run('research', { mode: 'off', remove: true })}
            >
              <Button type="link" disabled={dirty} danger>
                移除模型 Key
              </Button>
            </Popconfirm>
          )}
        </div>
        <Space>
          {a.active && saved && !changed && (
            <Button loading={busy === 'agent_test'} onClick={() => run('agent_test')}>
              测试连接
            </Button>
          )}
          <Button type="primary" htmlType="submit" disabled={!dirty} loading={busy === 'research'}>
            保存
          </Button>
        </Space>
      </Flex>
    </Form>
  )
}

function DingSettings({ prefs: p, run, busy }) {
  if (p.group && !p.canDing) {
    return <Alert type="success" showIcon message="项目群已接入钉钉" description="将群消息最后一行复制到 Agent，即可查看自己的待办。" />
  }
  if (!p.canDing) return <Alert type="info" showIcon message="此版本尚未配置你的钉钉机器人。" />
  const disabled = !!busy
  return (
    <Form
      layout="vertical"
      initialValues={{ ding: p.ding, delay: p.delay }}
      onFinish={(v) => run('ding', v)}
    >
      <Form.Item
        name="ding"
        valuePropName="checked"
        label={p.group ? "另开个人通知" : "开启钉钉通知"}
        extra="只发送项目、版本、待办摘要和接续短码。"
      >
        <Switch disabled={disabled} />
      </Form.Item>
      <Form.Item name="delay" label="提醒时间">
        <Select
          disabled={disabled}
          options={options([
            [0, '尽快提醒'],
            [120, '等待 2 分钟'],
            [600, '等待 10 分钟'],
          ])}
        />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={busy === 'ding'} disabled={disabled}>
        保存钉钉通知
      </Button>
    </Form>
  )
}
const types = {
  point: '标注核实',
  change: '变更核实',
  consult: '需求咨询',
  assign_point: '分派标注',
  assign_change: '分派变更',
  feedback: '标注反馈',
  change_result: '变更回复',
  consult_result: '咨询回复',
}
const outcomes = {
  outdated: '已过期',
  fact: '有依据',
  gap: '缺少依据',
  answered: '已答复',
  question: '待补充',
  conflict: '需复核',
  ready: '待处理',
  unassigned: '待分派',
  pending: '待领取',
  busy: '核实中',
  review: '待查看',
}
const delivery = {
  sent: '钉钉已受理',
  rejected: '钉钉拒收',
  unknown: '钉钉回执不明',
  sending: '钉钉发送中',
}
const runners = {
  host: '在线 Agent 处理中',
}

export function Task({ task: t, run, busy, locate }) {
  const [person, setPerson] = useState()
  const member = t.people?.includes(person) ? person : undefined
  const label = [t.id, t.number ? '#' + t.number : '', roles[t.target || t.role], types[t.kind]]
    .filter(Boolean)
    .join(' · ')
  const extra = [
    t.offline ? '历史自动回复，请核对依据' : '',
    runners[t.runner],
    delivery[t.delivery],
    t.workerFailed ? '未能查找资料' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Flex vertical gap={8} style={wide}>
      <Flex justify="space-between" gap={10} align="center">
        <Text type="secondary">{label}</Text>
        <Tag bordered={false} color={t.people ? 'gold' : t.state === 'busy' ? 'blue' : 'default'}>
          {['personal', 'offline'].includes(t.runner)
            ? '正在查资料'
            : outcomes[t.outcome] || outcomes[t.state]}
        </Tag>
      </Flex>
      {t.title && t.title !== t.id && <Text>{t.title}</Text>}
      <Flex justify="space-between" align="center" gap={12}>
        <Text strong>{t.question}</Text>
        {locate && (
          <Button type="link" size="small" onClick={locate}>
            定位标注
          </Button>
        )}
      </Flex>
      {extra && <Text type="secondary">{extra}</Text>}
      {t.answer && <Text>{t.answer}</Text>}
      {t.source && <Text type="secondary">依据　{t.source}</Text>}
      {t.suggestion && <Alert type="info" message="历史建议 · 待确认" description={t.suggestion} />}
      {t.leads && (
        <Collapse
          size="small"
          items={[
            {
              key: 'evidence',
              label: t.leads.length ? '相关资料 · 待核实' : '未找到相关资料',
              children: t.leads.length ? (
                <List
                  dataSource={t.leads}
                  renderItem={(r) => (
                    <List.Item>
                      <List.Item.Meta
                        title={r.text}
                        description={
                          (r.sample ? '演练样例 · ' : '') +
                          (r.level === 'doc' || r.level === 'reference'
                            ? '参考文档'
                            : r.library === 'norms'
                              ? '项目规范'
                              : '已采集资料') +
                          ' v' +
                          r.revision +
                          ' · ' +
                          r.source
                        }
                      />
                    </List.Item>
                  )}
                />
              ) : (
                <Text type="secondary">请结合业务资料核实。</Text>
              ),
            },
          ]}
        />
      )}
      {t.people?.length ? (
        <Space>
          <Select
            aria-label="负责人"
            showSearch
            style={{ minWidth: 180 }}
            placeholder="选择负责人"
            value={member}
            options={options(t.people.map((id) => [id, id]))}
            disabled={!!busy}
            onChange={setPerson}
          />
          <Button
            type="primary"
            disabled={!member || !!busy}
            onClick={() => run('assign', { key: t.key, member })}
          >
            分派
          </Button>
        </Space>
      ) : t.people ? (
        <Text type="warning">请先在项目成员中配置负责人。</Text>
      ) : (
        t.notice && (
          <Button
            style={{ alignSelf: 'flex-start' }}
            disabled={!!busy}
            onClick={() => run('seen', { key: t.key })}
          >
            标为已读
          </Button>
        )
      )}
    </Flex>
  )
}

function TaskDetail({ data, run, busy, focusKey }) {
  const task = data.items.find((t) => t.key === focusKey)
  return task ? (
    <Task key={task.key} task={task} run={run} busy={busy} />
  ) : (
    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="这条协作已处理或更新。" />
  )
}

export function Handoffs({ items }) {
  if (!items.length) return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无历史回执" />
  return (
    <List
      dataSource={items}
      header={<Text type="secondary">以下为历史回执，需求或依据可能已变化。</Text>}
      renderItem={(h) => (
        <List.Item>
          <Flex vertical gap={6}>
            <Space wrap>
              <Tag bordered={false} color={h.result === 'gap' ? 'gold' : 'blue'}>
                {h.result === 'gap' ? '缺少依据' : '已引用实现'}
              </Tag>
              <Text strong>{h.id}</Text>
              <Text type="secondary">
                {roles[h.role]} · {new Date(h.time).toLocaleString('zh-CN')}
              </Text>
            </Space>
            <Text>{h.answer}</Text>
            {h.source && <Text type="secondary">依据　{h.source}</Text>}
          </Flex>
        </List.Item>
      )}
    />
  )
}

export const eventLabels = {
  change: '提出变更',
  resolve_change: '回填核实结果',
  assign_change: '指定负责人',
  route: '分派澄清点',
  comment: '添加标注',
  reply: '回复讨论',
  deliver: '处理标注',
  verify_for: '记录研发自测',
  verify: '记录研发自测',
  consult: '提出问题',
  respond: '提供依据',
  compose: '更新需求',
  remove_requirement: '删除需求',
  restore_requirement: '恢复需求',
  flow: '生成流程',
  remark: '走查意见',
  address: '处理意见',
  prototype: '生成原型',
  feedback: '记录意见',
  accept: '确认原型',
  visual: '更新设计稿',
  section: '修订章节',
  ask: '登记问题',
  decide: '决策变更',
  review: '提交意见',
  approve: '定稿',
  knowledge: '更新资料',
  dependency: '关联项待重核',
}
function Panel({ tab, scope, roleNames, api, close, focusKey, selector, dirtyRef, guard }) {
  const access = tab === 'key'
  const initialOp = access ? 'key_status' : 'mine'
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(initialOp)
  const [message, setMessage] = useState(null)
  const inFlight = useRef(false)
  const [version, setVersion] = useState(0)

  async function run(op, args = {}) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(op)
    setMessage(null)
    if (access && op !== 'key_read') setData(null)
    try {
      if (op === 'agent_test') {
        setMessage({ type: 'info', message: '正在发送一条不含项目资料的测试请求…' })
        const out = await api(op, scope)
        if (!out.ok) throw Error('test_failed')
        setMessage({ type: 'success', message: '模型已返回有效响应。' })
        return
      }
      const out = access ? await api(op, scope) : await api('workspace', { ...scope, op, ...args })
      setData(out)
      if (op === 'research' || op === 'mine') setVersion((v) => v + 1)
      const msg = {
        key_revoke: '已撤销个人 Key。',
        key_reset: '已重置，请更新宿主配置。',
        ding: '钉钉通知已保存。',
        research: args.remove
          ? '已移除模型 Key。'
          : args.mode === 'off'
            ? '已关闭离线查找。'
            : '已启用离线查找。',
        assign: '已分派。',
        seen: '已标为已读。',
      }[op]
      if (op === 'ding') {
        window.PatrolUI.notify(msg)
        close()
        return
      }
      if (msg) window.PatrolUI.notify(msg)
      return out
    } catch (e) {
      if (access) setData(null)
      const msg =
        { login_required: '登录已过期，请重新登录。', no_access: '当前项目权限已变化，请重新选择。' }[
          e.message
        ] ||
        (op === 'agent_test'
          ? '未收到有效响应，请检查已保存的模型地址、Key 和响应格式，或稍后重试。'
          : op === 'research'
            ? '保存失败，请检查查找方式和模型配置。'
            : access
              ? '无法读取个人 Key 状态，请检查登录和项目权限。'
              : '操作未完成，请刷新并核对项目权限和任务状态。')
      setMessage({ type: 'error', message: msg })
    } finally {
      inFlight.current = false
      setBusy('')
    }
  }
  useEffect(() => {
    run(initialOp)
  }, [])
  const props = { run, busy }
  const projectScope = (
    <Flex className="ac-scope" align="center" wrap gap={10}>
      {selector ? (
        selector(busy)
      ) : (
        <Text type="secondary">
          {scope.projectNo} / {scope.projectVersion}
        </Text>
      )}
      {tab === 'collab' && roleNames}
    </Flex>
  )
  const disabled = busy && busy !== initialOp
  const title = (
    <Flex align="center" justify="space-between" gap={8}>
      <span>
        {
          {
            key: 'MCP 服务',
            collab: '协作详情',
            agent: '个人 Agent',
            ding: '钉钉通知',
          }[tab]
        }
      </span>
      {(tab === 'collab' || message?.type === 'error') && (
        <Button
          icon={<RefreshCw size={14} />}
          type="text"
          onClick={() => (tab === 'agent' ? guard(() => run(initialOp)) : run(initialOp))}
          loading={busy === initialOp}
          disabled={!!busy}
        >
          刷新
        </Button>
      )}
    </Flex>
  )
  const height = 'min(614px, calc(100dvh - 140px))'
  return (
    <Modal
      open
      centered
      className="ac-dialog"
      width={tab === 'collab' ? 720 : access ? 544 : 512}
      title={title}
      footer={null}
      onCancel={close}
      closable={!disabled}
      keyboard={!disabled}
      maskClosable={false}
      styles={{
        body: {
          height: 'auto',
          maxHeight: height,
          overflow: 'auto',
          overflowWrap: 'anywhere',
          paddingRight: 6,
          paddingTop: 6,
        },
      }}
    >
      <Flex vertical gap={14}>
        {!access && projectScope}
        {message && <Alert className="ac-message" role="status" showIcon {...message} />}
        {!data && busy && <Skeleton active paragraph={{ rows: 4 }} />}
        {data && access && <Access {...props} data={data} />}
        {data && tab === 'collab' && <TaskDetail {...props} data={data} focusKey={focusKey} />}
        {data && tab === 'agent' && (
          <Research {...props} dirtyRef={dirtyRef} key={version} agent={data.agent} prefs={data.prefs} />
        )}
        {data && tab === 'ding' && (
          <DingSettings key={JSON.stringify(data.prefs)} {...props} prefs={data.prefs} />
        )}
      </Flex>
    </Modal>
  )
}

function SpeechSettings({ api, close, account, asrChanged }) {
  const [form] = Form.useForm()
  const [profile, setProfile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const recentScope = account.recentScope
  useEffect(() => {
    let alive = true
    setError('')
    api('asr', { recentScope })
      .then((data) => {
        if (alive) {
          setProfile(data)
          asrChanged(data.configured)
        }
      })
      .catch(() => {
        if (alive) setError('无法读取语音设置，请检查登录状态。')
      })
    return () => {
      alive = false
    }
  }, [api, recentScope, retry])
  async function save(remove) {
    if (busy || !profile) return
    setBusy(true)
    setError('')
    try {
      const action = remove
        ? { remove: true }
        : { sealed: seal(profile, profile.destination, form.getFieldValue('asrKey').trim()) }
      form.resetFields()
      const updated = await api('asr', { recentScope, ...action })
      asrChanged(updated.configured)
      window.PatrolUI.notify(remove ? '已移除个人语音识别 Key。' : '语音识别 Key 已保存，下次录音时生效。')
      close()
    } catch {
      setError('未能更新语音设置，请重新打开并重试。')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="语音识别"
      centered
      open
      width={480}
      footer={null}
      onCancel={close}
      maskClosable={!busy}
      closable={!busy}
      keyboard={!busy}
    >
      <Flex vertical gap={18} style={{ paddingTop: 10 }}>
        {error && (
          <Alert
            type="error"
            showIcon
            message={error}
            action={
              !profile && (
                <Button size="small" onClick={() => setRetry((v) => v + 1)}>
                  重试
                </Button>
              )
            }
          />
        )}
        {!profile && !error && <Skeleton active paragraph={{ rows: 3 }} />}
        {profile && (
          <Form layout="vertical" requiredMark={false} form={form} onFinish={() => save(false)}>
            <Form.Item
              label="流式 ASR API Key"
              name="asrKey"
              extra={
                profile.configured
                  ? '已保存的 Key 不会回显。输入新 Key 可替换。'
                  : '未配置时沿用 Hub 或浏览器本地识别。'
              }
              rules={[
                {
                  validator: (_, v) =>
                    /^[!-~]{8,1024}$/.test(v?.trim() || '')
                      ? Promise.resolve()
                      : Promise.reject(new Error('请填写有效的 ASR API Key。')),
                },
              ]}
            >
              <Input.Password
                autoComplete="new-password"
                data-no-dictation="true"
                disabled={busy}
                placeholder={profile.configured ? '输入新的 API Key' : '请输入 API Key'}
              />
            </Form.Item>
            <Flex align="center" justify="space-between">
              {profile.configured ? (
                <Popconfirm
                  title="移除个人语音识别 Key？"
                  description="后续录音将沿用默认识别方式。"
                  okText="移除"
                  onConfirm={() => save(true)}
                >
                  <Button type="text" danger disabled={busy}>
                    移除 Key
                  </Button>
                </Popconfirm>
              ) : (
                <span />
              )}
              <Space>
                <Button onClick={close} disabled={busy}>
                  取消
                </Button>
                <Button type="primary" htmlType="submit" loading={busy}>
                  {profile.configured ? '替换 Key' : '保存'}
                </Button>
              </Space>
            </Flex>
          </Form>
        )}
      </Flex>
    </Modal>
  )
}

export function Account({ asrChanged, tab, selection, account, api, close, focusKey }) {
  const choices = account.projects.flatMap((project) =>
    project.versions.map((version) => ({
      project,
      version,
      value: project.projectNo + '/' + version.id,
      label: version.title + ' · ' + project.projectNo + ' / ' + version.id,
    })),
  )
  const { modal } = App.useApp()
  const dirtyRef = useRef(false)
  function guard(action) {
    if (!dirtyRef.current) return action()
    modal.confirm({
      title: '放弃未保存的离线设置？',
      okText: '放弃修改',
      cancelText: '继续编辑',
      onOk: () => action(),
    })
  }
  const [selected, setSelected] = useState(() => account.recent?.slice(0, 2).join('/'))
  if (tab === 'asr')
    return <SpeechSettings api={api} account={account} asrChanged={asrChanged} close={close} />
  if (tab === 'key') return <Panel tab={tab} scope={{}} api={api} close={close} />
  const target = selection ?? choices.find((c) => c.value === selected) ?? choices[0]
  if (!target)
    return (
      <Modal
        open
        title={tab === 'agent' ? '个人 Agent' : '个人设置'}
        centered
        onCancel={close}
        footer={null}
      >
        <Empty description="加入项目后，即可使用个人配置。" />
      </Modal>
    )
  const { project, version } = target
  const scope = { projectNo: project.projectNo, projectVersion: version.id }
  const selector = selection
    ? null
    : (busy) => (
        <Flex align="center" gap={8} style={{ flex: 1, minWidth: 0 }}>
          <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
            生效范围
          </Text>
          <Select
            aria-label="个人设置项目版本"
            showSearch
            optionFilterProp="label"
            style={{ flex: 1, minWidth: 0 }}
            value={target.value}
            options={choices.map(({ value, label }) => ({ value, label }))}
            disabled={!!busy}
            onChange={(v) => guard(() => setSelected(v))}
          />
        </Flex>
      )
  return (
    <Panel
      key={JSON.stringify([tab, scope])}
      tab={tab}
      scope={scope}
      selector={selector}
      roleNames={<RoleTags values={project.roles} />}
      api={api}
      dirtyRef={dirtyRef}
      guard={guard}
      close={() => guard(close)}
      focusKey={focusKey}
    />
  )
}
