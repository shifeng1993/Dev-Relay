import { Showcase } from './Showcase.jsx'
import { ProjectDocuments } from './ProjectDocuments.jsx'
import { Technical } from './Technical.jsx'
import { Designs } from './Designs.jsx'
import { requirementState } from '../pilot/live/handbook.mjs'
import { stages, documentStages } from './documentExport.js'
import { BookOpenText, GalleryHorizontalEnd, NotebookText, Cable, PackageCheck } from 'lucide-react'
import { ProjectArt } from './ProjectArt.jsx'
import { singlePrototype } from './SinglePrototype.jsx'
import { RecycleBin } from './RecycleBin.jsx'
import { portalControls } from './PortalControls.jsx'
import { journeyControls } from './JourneyControls.jsx'
import { Requirement } from './Requirement.jsx'
import { RoleTags } from './RoleTags.jsx'
import { PrdPicker, ExcelSource } from './ExcelImport.jsx'
import React, { useEffect, useState, useRef, createContext, useContext } from 'react'
import { createRoot } from 'react-dom/client'
import {
  App,
  ConfigProvider,
  Button,
  Form,
  Input,
  Avatar,
  Badge,
  Tag,
  Alert,
  Empty,
  Dropdown,
  Tooltip,
  Modal,
  Spin,
  Select,
  Typography,
  Card,
  Skeleton,
  List,
  Space,
  Result,
  Divider,
  Segmented,
} from 'antd'
import zhCN from 'antd/es/locale/zh_CN'
import {
  AudioLines,
  Layers,
  LayoutGrid,
  FolderOpen,
  PanelsTopLeft,
  BookOpen,
  Users,
  MessagesSquare,
  Plus,
  ArrowRight,
  ChevronRight,
  ChevronDown,
  Search,
  UserRound,
  LockKeyhole,
  LogOut,
  Plug,
  RefreshCw,
  Clock3,
  ArrowLeft,
  FileText,
  GitBranch,
  Bot,
  Settings2,
  MessageSquareText,
  ClipboardCheck,
  MousePointer2,
  ArrowUpRight,
  Inbox,
  SquareDashedMousePointer,
} from 'lucide-react'
import './app.css'
import './navigation.css'
import './boards.css'
import { FileSpreadsheet, Trash2, Bell, ShieldCheck } from 'lucide-react'
import { Knowledge } from './Knowledge.jsx'
import { Members } from './Organization.jsx'
import { Workspace } from './Workspace.jsx'
import { Account, Task, Handoffs } from './Account.jsx'
import { mountCanvas } from './Canvas.jsx'
import './canvas.css'

const { Text, Title } = Typography
const theme = {
  token: {
    colorPrimary: '#594ae5',
    colorText: '#202534',
    colorTextSecondary: '#72798c',
    borderRadius: 8,
    colorBorder: '#dfe2ea',
    controlHeight: 35,
    fontFamily: 'Inter,-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
  },
  components: {
    Button: { fontWeight: 500, defaultShadow: 'none', primaryShadow: '0 2px 3px #382f9a14' },
    Card: { headerHeight: 54 },
    Dropdown: { controlPaddingHorizontal: 12 },
  },
}
const scope = createContext(null)
const usePortal = () => useContext(scope)
const roles = {
  pm: '项目经理',
  product: '产品经理',
  front: '前端',
  back: '后端',
  devtest: '研发自测',
  ui: 'UI',
  admin: '管理端',
}
const pages = {
  overview: ['项目概览', LayoutGrid],
  requirements: ['需求与原型', PanelsTopLeft],
  designs: ['UI 设计稿', GalleryHorizontalEnd],
  development: [stages.development, BookOpenText],
  integration: [stages.integration, Cable],
  testing: [stages.testing, ClipboardCheck],
  handover: [stages.handover, PackageCheck],
  worklog: [stages.log, NotebookText],
  technical: ['接口设计', FileText],
  collab: ['我的协作', MessagesSquare],
  knowledge: ['项目知识库', BookOpen],
  members: ['项目成员', Users],
  settings: ['项目设置', Settings2],
}
const icon = (Icon, size = 17) => <Icon size={size} strokeWidth={1.8} />
const item = (key, label, Icon, fn) => ({ key, label, icon: Icon && icon(Icon), onClick: fn })
const titleOf = (b) => b.prototype?.title || b.title || b.id
const isFlow = (b) => b?.prototype?.layout === 'flow'
const searchable = (q, ...strings) => strings.join(' ').toLowerCase().includes(q.trim().toLowerCase())
const handleTitle = (s) => s.replace(/\s+/g, ' ').trim()
function Logo() {
  return (
    <div className="pa-logo">
      <span>
        <Layers size={21} strokeWidth={2.25} />
      </span>
      巡检台
    </div>
  )
}
function SearchBox({ q, set, placeholder }) {
  return (
    <Input
      allowClear
      prefix={icon(Search)}
      value={q}
      onChange={(e) => set(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      style={{ width: 245 }}
    />
  )
}
function Link({ children, onClick }) {
  return (
    <Button size="small" type="link" onClick={onClick}>
      {children}
      {icon(ChevronRight, 14)}
    </Button>
  )
}
function Blank({ text, children, Icon = Inbox }) {
  return (
    <div className="pa-blank">
      <div className="pa-empty-icon">{icon(Icon, 27)}</div>
      <Text type="secondary">{text}</Text>
      {children}
    </div>
  )
}
function Login() {
  const { a, d } = usePortal(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(d.note)
  async function submit({ staff, password }) {
    setError('')
    setBusy(true)
    try {
      await a.login(staff.trim(), password)
    } catch (e) {
      setError(
        {
          directory_unavailable: '目录服务暂时不可用，请稍后重试',
          rate_limited: '登录过于频繁，请稍后再试',
          login_failed: '工号或密码有误，请重新输入',
          invalid_employee: '请检查工号格式',
        }[e.message] || '登录未完成，请检查工号与 Hub 连接',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="pa-login">
      <div className="pa-login-card">
        <div className="pa-art">
          <Logo />
          <div>
            <Title level={2}>需求协作空间</Title>
            <Text>在原型上讨论，让每一处修改有迹可循。</Text>
          </div>
          <div className="pa-demo" aria-hidden="true">
            <div className="pa-window">
              <div>
                <i />
                <i />
                <i />
              </div>
              <div>
                <span />
                <div>
                  <b />
                  <b />
                  <b />
                  <b />
                </div>
              </div>
            </div>
            <div className="pa-outline">
              <MousePointer2 size={23} fill="currentColor" />
            </div>
            <div className="pa-bubble">
              <MessageSquareText size={21} /> 这里可以直接标注
            </div>
          </div>
        </div>
        <Form requiredMark={false} layout="vertical" onFinish={submit} size="large">
          <Title level={3}>工号登录</Title>
          <Form.Item
            name="staff"
            label="工号"
            rules={[{ required: true, whitespace: true, message: '请输入工号' }]}
          >
            <Input type="text" autoComplete="username" placeholder="请输入工号" prefix={icon(UserRound)} />
          </Form.Item>
          <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password
              autoComplete="current-password"
              prefix={icon(LockKeyhole)}
              placeholder="请输入密码"
            />
          </Form.Item>
          {error && <Alert type="error" showIcon message={error} />}
          <Button aria-label="登录" block type="primary" htmlType="submit" loading={busy}>
            登录
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            HTTP 明文传输，仅限可信内网。
          </Text>
        </Form>
      </div>
    </div>
  )
}
function Header() {
  const { d, a, open, boards, tasks } = usePortal(),
    {
      selection: s,
      account: { projects, user },
      view,
    } = d
  const canvas = view === 'canvas',
    drawings = boards.filter(isFlow)
  const personal = [
    item('agent', '个人 Agent', Bot, () => open('agent')),
    ...(s && d.personal ? [item('model', '原型改稿模型', Bot, () => open('model'))] : []),
    item('asr', '语音识别', AudioLines, () => open('asr')),
    item('ding', '钉钉通知', Bell, () => open('ding')),
  ]
  const menu = [
    {
      type: 'group',
      label: (
        <div className="pa-account-info">
          <Avatar size={40}>{Array.from(user.name)[0]}</Avatar>
          <div>
            <strong>{user.name}</strong>
            <span>工号 {user.staff}</span>
            <span>{user.department || '部门未同步'}</span>
          </div>
        </div>
      ),
    },
    { type: 'divider' },
    { type: 'group', label: '个人设置', children: personal },
    { type: 'divider' },
    { ...item('logout', '退出登录', LogOut, a.logout), danger: true },
  ]
  const crumb = icon(ChevronRight, 14)
  return (
    <div className="pa-top">
      {!s && <Logo />}
      {s && (
        <>
          <Button
            type="text"
            className="pa-home"
            aria-label="返回项目列表"
            title="返回项目列表"
            onClick={a.projects}
          >
            <Logo />
          </Button>
          <Button type="text" onClick={a.projects} icon={icon(FolderOpen)}>
            我的项目
          </Button>
          {crumb}
          <Dropdown
            trigger={['click']}
            menu={{
              items: projects.map((p) =>
                item(
                  p.projectNo,
                  (p === s.project ? s.version : p.versions[0]).title + ' · ' + p.projectNo,
                  null,
                  () => (p === s.project ? a.go('overview') : a.choose(p, p.versions[0])),
                ),
              ),
            }}
          >
            <Button type="text" aria-label="切换项目" title={s.project.projectNo}>
              <span className="pa-elide">{s.version.title}</span>
              {icon(ChevronDown, 14)}
            </Button>
          </Dropdown>
          <Select
            aria-label="项目版本"
            className="pa-ver"
            variant="borderless"
            value={s.version.id}
            popupMatchSelectWidth={false}
            options={s.project.versions.map((v) => ({ value: v.id, label: v.id }))}
            onChange={(id) =>
              a.choose(
                s.project,
                s.project.versions.find((v) => v.id === id),
              )
            }
          />
          {canvas && drawings.length > 0 && (
            <>
              {crumb}
              <Dropdown
                trigger={['click']}
                menu={{
                  selectedKeys: [d.canvas],
                  items: drawings
                    .map((b) =>
                      item(b.id, titleOf(b), PanelsTopLeft, () => b.id !== d.canvas && a.go('canvas', b.id)),
                    )
                    .concat([
                      { type: 'divider' },
                      item('all', '全部需求与原型', LayoutGrid, () => a.go('requirements')),
                    ]),
                }}
              >
                <Button type="text" aria-label="切换画布">
                  <b className="pa-elide">{titleOf(drawings.find((b) => b.id === d.canvas) || {})}</b>
                  {icon(ChevronDown, 14)}
                </Button>
              </Dropdown>
            </>
          )}
        </>
      )}
      <div className="pa-fill" />
      {canvas && (
        <>
          {drawings.find((b) => b.id === d.canvas)?.requirementText && (
            <Button type="text" icon={icon(FileText)} onClick={() => open('detail', d.canvas)}>
              需求原文
            </Button>
          )}
          <Button type="text" icon={icon(ArrowLeft)} onClick={() => a.go('requirements')}>
            需求与原型
          </Button>
          <Badge dot={tasks.some(actionable)}>
            <Tooltip title="我的协作">
              <Button
                type="text"
                aria-label="我的协作"
                icon={icon(MessagesSquare, 19)}
                onClick={() => a.go('collab')}
              />
            </Tooltip>
          </Badge>
        </>
      )}
      <Button className="pa-connect" icon={icon(Plug)} onClick={() => open('key')}>
        MCP 服务
      </Button>
      <Divider type="vertical" style={{ height: 22 }} />
      <Dropdown
        trigger={['click']}
        overlayClassName="pa-account-menu"
        menu={{ items: menu }}
        placement="bottomRight"
      >
        <Button type="text" aria-label="我的账号" className="pa-who">
          <Avatar>{Array.from(user.name)[0]}</Avatar>
          <div title={user.name + ' · ' + (user.department || '部门未同步')}>
            {user.name}
            <span>{user.department || '部门未同步'}</span>
          </div>
          {icon(ChevronDown, 13)}
        </Button>
      </Dropdown>
    </div>
  )
}
function HubStatus() {
  const { d } = usePortal()
  return (
    <Button
      type="text"
      href="/status"
      target="_blank"
      rel="noopener"
      icon={<Badge status={d.online ? 'success' : 'default'} />}
    >
      {d.online === null ? '' : d.online ? 'Hub 在线' : 'Hub 离线'} <Text type="secondary">{d.version}</Text>
      {icon(ArrowUpRight, 14)}
    </Button>
  )
}
function Rail() {
  const { d, a, tasks, store } = usePortal()
  const entry = (key) => {
    const [label, I] = pages[key]
    return (
      <Button
        key={key}
        type="text"
        icon={icon(I, 18)}
        aria-current={key === d.view ? 'page' : undefined}
        onClick={() => a.go(key)}
      >
        {label}
        {key === 'designs' && <Badge color="#6655e7" count={store?.designUpdates || 0} />}
        {key === 'collab' && <Badge color="#6655e7" count={tasks.filter(actionable).length} />}
      </Button>
    )
  }
  return (
    <nav className="pa-rail" aria-label="项目导航">
      <Text type="secondary" className="pa-nav-title">
        项目工作
      </Text>
      {['overview', 'requirements', 'designs', 'technical', 'worklog', 'collab', 'knowledge'].map(entry)}
      <Divider />
      <Text type="secondary" className="pa-nav-title">
        研发流程
      </Text>
      {documentStages.map(entry)}
      <Divider />
      <Text type="secondary" className="pa-nav-title">
        团队
      </Text>
      {entry('members')}
      {(store?.rights?.routes || store?.rights?.team) && entry('settings')}
      <div className="pa-fill" />
      <Divider />
      <HubStatus />
    </nav>
  )
}
function ProjectSettings({ store }) {
  const { open } = usePortal()
  const options = [
    ['permissions', '角色权限', ShieldCheck, '各角色的读写权限', store.rights.team],
    ['routes', '仓库与分支', GitBranch, '关联项目版本，供 Agent 自动识别', store.rights.routes],
  ].filter((row) => row[4])
  if (!options.length) return <Empty description="当前账号没有项目设置权限" />
  return (
    <Card
      className="pa-settings"
      title="项目配置"
      extra={<Text type="secondary">{store.projectNo} · 项目内共用</Text>}
    >
      {options.map(([key, title, I, desc]) => (
        <Button type="text" key={key} aria-label={title} onClick={() => open('workspace', key)}>
          <span className="pa-settings-icon">{icon(I, 20)}</span>
          <span className="pa-fill">
            <b>{title}</b>
            <Text type="secondary">{desc}</Text>
          </span>
          {icon(ChevronRight)}
        </Button>
      ))}
    </Card>
  )
}
function ManagedProjects({ q }) {
  const { d, a, open } = usePortal()
  const [list, setList] = useState()
  useEffect(() => {
    let active = true
    a.workspaceApi('catalog')
      .then(({ entries }) => {
        if (!active) return
        const own = new Set(d.account.projects.map((p) => p.projectNo))
        const projects = new Map()
        for (const row of entries)
          if (row.manage && !own.has(row.projectNo)) {
            const prev = projects.get(row.projectNo)
            if (!prev || row.projectVersion.localeCompare(prev.projectVersion, 'en', { numeric: true }) > 0)
              projects.set(row.projectNo, row)
          }
        setList([...projects.values()])
      })
      .catch(() => {
        if (active) setList(null)
      })
    return () => {
      active = false
    }
  }, [d.account])
  if (list === undefined) return null
  if (!list)
    return (
      <Alert type="warning" message="可管理项目加载失败" action={<Button onClick={a.reload}>重试</Button>} />
    )
  const matches = list.filter((r) => searchable(q, r.title, r.projectNo, r.projectVersion))
  if (!matches.length)
    return !d.account.projects.length ? (
      <Empty description={q ? '没有匹配的项目或版本' : '暂无项目，点击右上角「新建项目」开始'} />
    ) : null
  return (
    <Card title="我管理但未加入的项目" className="pa-managed">
      {matches.map((r) => (
        <div key={r.projectNo} className="pa-line">
          <Space>
            <strong>{r.title}</strong>
            <Text type="secondary">{r.projectNo}</Text>
          </Space>
          <Space>
            <Button type="text" onClick={() => open('workspace', 'team', r)} icon={icon(Users)}>
              分配成员
            </Button>
            <Button onClick={() => open('workspace', 'permissions', r)}>角色权限</Button>
            <Button onClick={() => open('workspace', 'routes', r)}>仓库与分支</Button>
          </Space>
        </div>
      ))}
    </Card>
  )
}
function Projects() {
  const { d, a, open } = usePortal(),
    [q, set] = useState('')
  const { projects, recent } = d.account
  const matches = projects
    .map((p) => {
      const versions = p.versions
        .filter((v) => searchable(q, p.projectNo, v.title, v.id))
        .map((v) => ({ v, current: recent?.[0] === p.projectNo && recent[1] === v.id }))
        .sort((a, b) => Number(b.current) - Number(a.current))
      return { p, versions }
    })
    .filter(({ versions }) => versions.length)
    .sort((a, b) => Number(b.versions[0].current) - Number(a.versions[0].current))
  return (
    <>
      <div className="pa-line">
        <div>
          <Title level={3}>我的项目</Title>
          <Text type="secondary">已加入 {projects.length} 个项目</Text>
        </div>
        <Space>
          <SearchBox q={q} set={set} placeholder="搜索项目名称、编号或版本" />
          {d.account.global && (
            <Button type="primary" icon={icon(Plus)} onClick={() => open('workspace', 'new')}>
              新建项目
            </Button>
          )}
        </Space>
      </div>
      <div className="pa-directory">
        {matches.map(({ p, versions }, i) => (
          <Card key={p.projectNo} className={'pa-folder br-project tone-' + (i % 4)}>
            <ProjectArt projectNo={p.projectNo} />
            <div className="br-project-label">
              {icon(Layers, 21)}
              <Text strong>{p.projectNo}</Text>
              <RoleTags values={p.roles} />
            </div>
            {versions.map(({ v, current }) => (
              <Button
                key={v.id}
                type="text"
                title={v.title + ' · ' + v.id}
                className="pa-project-button"
                onClick={() => a.choose(p, v)}
              >
                <span className="br-version-name">{v.title}</span>
                {current && <Text type="success">最近访问</Text>}
                <Tag bordered={false}>{v.id}</Tag>
                {icon(ArrowRight)}
              </Button>
            ))}
          </Card>
        ))}
      </div>
      {!matches.length && (projects.length > 0 || !d.account.global) && (
        <Empty description={q ? '未找到匹配的项目或版本' : '暂无项目，请联系管理员添加你的工号'} />
      )}
      {d.account.global && <ManagedProjects q={q} />}
      <div className="pa-home-status">
        <HubStatus />
      </div>
    </>
  )
}
function RequirementDialog({ close, importing = false }) {
  const { a } = usePortal()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [source, setSource] = useState(null)
  const file = importing
  const [preview, setPreview] = useState(null)
  const [form] = Form.useForm()
  const [modal, holder] = Modal.useModal()
  const [id] = useState(
    () =>
      'REQ-' +
      Array.from(crypto.getRandomValues(new Uint8Array(6)), (n) => n.toString(16).padStart(2, '0')).join(''),
  )
  const sensitive =
    /[<>\x00-\x08\x0b\x0c\x0e-\x1f]|(?:https?|ftp):\/\/|www\.|sk-[\w-]{10,}|BEGIN .*PRIVATE KEY|bearer\s+\S+|(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]/i
  const warning = '请移除链接、凭据、尖括号或不可见控制字符'
  const safeText = {
    validator: (_, value) =>
      sensitive.test(value || '') ? Promise.reject(new Error(warning)) : Promise.resolve(),
  }
  const refreshPreview = React.useCallback(
    (text) => {
      form.setFieldValue('note', text)
      setPreview(text)
      setError('')
    },
    [form],
  )
  function replaceFile(next) {
    const replace = () => {
      form.resetFields()
      setPreview(null)
      setError('')
      setSource(next)
    }
    if (!form.isFieldsTouched()) return replace()
    modal.confirm({
      title: '更换文件？',
      content: '当前预览中的修改会被替换。',
      okText: '更换文件',
      cancelText: '取消',
      onOk: replace,
    })
  }
  function cancel() {
    if (busy) return
    const { title, note } = form.getFieldsValue()
    if (file ? !form.isFieldsTouched() : !title?.trim() && !note?.trim()) return close()
    modal.confirm({
      title: file ? '放弃这次导入？' : '放弃这次澄清？',
      content: '关闭后会丢失已填写的内容。',
      okText: '放弃内容',
      okButtonProps: { danger: true },
      cancelText: '继续填写',
      onOk: () => close(),
    })
  }
  async function create(values) {
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const title = handleTitle(values.title)
      const note = values.note.replace(/\r\n?/g, '\n')
      if (await a.create({ id, title, note })) close()
    } catch (e) {
      setError(
        {
          flow_fields: '请检查标题和需求长度，并移除链接、凭据或尖括号',
          private_data: warning,
          too_large: '需求过长，请将正文精简到 20,000 个字符以内',
          product_only: '请确认当前工号有产品权限',
          no_access: '请确认当前工号仍有项目权限',
        }[e.message] || '创建失败，请检查输入内容和连接后重试',
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      open
      centered
      width={740}
      title={file ? '导入 PRD' : '新建澄清'}
      onCancel={cancel}
      okText={file ? '确认导入' : '创建澄清'}
      okButtonProps={{ disabled: !!file && !preview }}
      onOk={form.submit}
      confirmLoading={busy}
      cancelButtonProps={{ disabled: busy }}
      closable={!busy}
      maskClosable={false}
      styles={{ body: { maxHeight: 'calc(100dvh - 198px)', overflowY: 'auto' } }}
    >
      {holder}
      <Form
        layout="vertical"
        requiredMark={false}
        name={file ? 'import-prd' : 'clarification'}
        form={form}
        disabled={busy}
        onFinish={create}
        onValuesChange={() => {
          if (error) setError('')
        }}
        style={{ padding: '8px 2px 4px' }}
      >
        {file && !source && <PrdPicker onPick={replaceFile} />}
        {file && source && (
          <ExcelSource
            key={source.uid}
            file={source}
            form={form}
            onPreview={refreshPreview}
            busy={busy}
            onPick={replaceFile}
          />
        )}
        {(!file || preview !== null) && (
          <>
            <Form.Item
              label="标题"
              name="title"
              validateFirst
              rules={[{ required: true, whitespace: true, message: '请输入需求标题' }, safeText]}
            >
              <Input autoFocus={!file} maxLength={36} placeholder="例如，告警批量导出" />
            </Form.Item>
            <Form.Item
              label={file ? '正文预览' : '需求描述'}
              name="note"
              validateFirst
              rules={[
                {
                  required: true,
                  min: 2,
                  transform: (value) => value?.trim(),
                  message: '请至少填写 2 个字符',
                },
                { max: 20000, message: '正文超过 20,000 个字符，请精简后再创建' },
                safeText,
              ]}
              style={{ marginBottom: 10 }}
            >
              <Input.TextArea
                aria-label={file ? 'Excel 正文预览' : '需求描述'}
                readOnly={!!file && !preview}
                count={{ show: true, max: 20000 }}
                maxLength={20000}
                placeholder={file ? '请选择包含文字的工作表和行范围' : '输入或粘贴需求描述'}
                style={{
                  height: file ? 'clamp(140px, 26dvh, 280px)' : 'clamp(180px, 36dvh, 380px)',
                  lineHeight: 1.8,
                  padding: '12px 14px',
                  tabSize: 4,
                }}
              />
            </Form.Item>
          </>
        )}
        {error && <Alert message={error} type="error" showIcon />}
      </Form>
    </Modal>
  )
}
function RequirementState({ board }) {
  const state = requirementState(board)
  const color = ['已确认', '原型已确认'].includes(state)
    ? 'green'
    : ['澄清中', '待补充'].includes(state)
      ? 'blue'
      : 'orange'
  return (
    <Tag color={color} bordered={false}>
      {state}
    </Tag>
  )
}

function HandbookLink({ board }) {
  const { a } = usePortal()
  return (
    <Button
      className="ov-handbook"
      type="link"
      size="small"
      icon={icon(BookOpenText, 15)}
      aria-label={'打开开发手册 ' + board.id}
      onClick={() => a.go('development', board.id)}
    >
      手册
    </Button>
  )
}

function VersionRequirements() {
  const { boards, a, d, open, tasks } = usePortal()
  const waiting = new Set(tasks.filter(needsAttention).map((t) => t.id))
  const changed = new Set(d.doc.events.map((e) => e.id))
  const rows = new Map(boards.map((b) => [b.id, b]))
  const ordered = [...new Set([...waiting, ...changed, ...rows.keys()])]
    .map((id) => rows.get(id))
    .filter(Boolean)
    .slice(0, 4)
  return (
    <Card
      className="ov-requirements"
      title={
        <>
          本版需求<small>{boards.length} 条</small>
        </>
      }
      extra={<Link onClick={() => a.go('requirements')}>查看全部</Link>}
    >
      {!boards.length ? (
        <Blank text={d.doc.product ? '当前版本还没有需求' : '等待产品成员发起需求澄清'} Icon={PanelsTopLeft}>
          {d.doc.product && <Link onClick={() => a.go('requirements')}>前往需求与原型</Link>}
        </Blank>
      ) : (
        ordered.map((board) => {
          const title = titleOf(board)
          return (
            <div className="ov-row" key={board.id}>
              <BoardCover board={board} />
              <div className="pa-fill">
                <Button
                  type="text"
                  className="ov-name"
                  title={title}
                  aria-label={'查看需求 ' + board.id}
                  onClick={() => (isFlow(board) ? a.go('canvas', board.id) : open('detail', board.id))}
                >
                  {title}
                </Button>
                <div className="ov-meta">
                  <span title={board.id}>{board.id}</span>
                  {waiting.has(board.id) ? (
                    <b>待我处理</b>
                  ) : board.unresolved?.length ? (
                    <span>{board.unresolved.length} 项待确认</span>
                  ) : board.prototype?.pages?.length ? (
                    <span>{board.prototype.pages.length} 个页面</span>
                  ) : null}
                </div>
              </div>
              <RequirementState board={board} />
              <HandbookLink board={board} />
            </div>
          )
        })
      )}
    </Card>
  )
}
function Samples() {
  const { a, d } = usePortal(),
    [busy, set] = useState(false)
  if (!d.doc.product) return <Blank text="等待产品成员发起需求澄清" Icon={PanelsTopLeft} />
  return (
    <div className="pa-zero">
      <div className="pa-sketch">{icon(SquareDashedMousePointer, 34)}</div>
      <b>从第一张画布开始</b>
      <Space>
        <Tooltip title="在当前项目版本创建可供所有成员查看的示例">
          <Button
            type="link"
            loading={busy}
            onClick={async () => {
              set(true)
              try {
                await a.create({ sample: true })
              } catch {
                window.PatrolUI.notify('示例创建失败，请检查项目权限或连接', 'error')
              } finally {
                set(false)
              }
            }}
          >
            创建共享示例 {icon(ArrowRight, 15)}
          </Button>
        </Tooltip>
      </Space>
    </div>
  )
}
function BoardCover({ board }) {
  const page = board.prototype?.pages?.[0]
  if (!page)
    return (
      <span className="br-cover" aria-hidden="true">
        {icon(FileText, 28)}
      </span>
    )
  const lines = page.type === 'list' ? page.fields : page.inputs?.map((field) => field.label)
  return (
    <span className="br-cover" aria-hidden="true">
      <span className="br-frame" aria-hidden="true">
        <strong>{page.title}</strong>
        {lines?.length ? (
          <span className="br-columns">
            {lines.slice(0, 3).map((line, i) => (
              <span key={i}>{line}</span>
            ))}
          </span>
        ) : (
          <span className="br-excerpt">{page.hint || board.prototype.note}</span>
        )}
        {page.actions?.[0] && <span className="br-action">{page.actions[0].label}</span>}
      </span>
    </span>
  )
}

function BoardRow({ board: b, remove }) {
  const { open, a, store } = usePortal()
  const flow = isFlow(b)
  const p = b.prototype
  const name = titleOf(b)
  const run = () => (flow ? a.go('canvas', b.id) : open('detail', b.id))
  const source = b.requirementText || b.goal || p?.note || b.boundary
  const meta = flow
    ? [p.pages.length + ' 个页面', (p.comments?.length || 0) + ' 条标注', 'v' + p.version]
    : [b.revision && '修订 ' + b.revision, p && '原型 v' + p.version].filter(Boolean)
  const controls = (
    <Space className="br-controls" size={6}>
      {store?.showcases?.includes(b.id) && (
        <Button type="primary" onClick={() => open('showcase', b.id)}>
          前端演示
        </Button>
      )}
      {flow && (
        <Tooltip title="查看需求原文">
          <Button
            type="text"
            aria-label={'查看详情 ' + name}
            icon={icon(FileText)}
            onClick={() => open('detail', b.id)}
          >
            详情
          </Button>
        </Tooltip>
      )}
      <Button
        onClick={run}
        aria-label={flow ? '打开画布 ' + name : '查看详情 ' + name}
        type="default"
        className="br-open br-enter"
      >
        {flow ? '进入画布' : '查看详情'}
        {icon(ArrowUpRight, 15)}
      </Button>
      {b.deleteStamp && (
        <Tooltip title="删除需求">
          <Button
            type="text"
            className="pa-delete"
            aria-label={'删除需求 ' + name}
            icon={icon(Trash2, 16)}
            onClick={() => remove(b)}
          />
        </Tooltip>
      )}
    </Space>
  )
  return (
    <div className="pa-entry br-row br-target">
      <BoardCover board={b} />
      <div className="br-info">
        <div className="br-title">
          <Text strong title={name}>
            {name}
          </Text>
          <RequirementState board={b} />
        </div>
        {source && <Text className="br-summary">{source.slice(0, 180).replace(/\s+/g, ' ').trim()}</Text>}
        <div className="br-meta">
          <span>{b.id}</span>
          <HandbookLink board={b} />
          {meta.map((label) => (
            <span key={label}>{label}</span>
          ))}
        </div>
      </div>
      {controls}
    </div>
  )
}

function Boards() {
  const { boards, a, d } = usePortal()
  const [q, set] = useState('')
  const [filter, setFilter] = useState('all')
  const [modal, holder] = Modal.useModal()
  const { message } = App.useApp()
  function remove(b) {
    modal.confirm({
      title: '删除「' + titleOf(b) + '」？',
      content:
        '需求编号 ' +
        b.id +
        '。将从当前版本移除这条需求、关联原型和标注，并关闭相关待办。可从当前版本的回收站恢复，历史记录会保留。',
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { danger: true },
      autoFocusButton: 'cancel',
      async onOk() {
        try {
          await a.remove(b.id, b.deleteStamp)
        } catch (error) {
          message.error(
            {
              stale_section: '需求或讨论已有更新，请核对后重新删除',
              missing_section: '这条需求已不存在',
              other_owner: '只有该需求的产品负责人可以删除',
              product_only: '产品权限已变更，请重新登录',
            }[error.message] || '未能确认删除结果，请刷新后查看',
          )
        }
      },
    })
  }
  const filters = [
    { key: 'all', label: '全部', match: () => true },
    ...(d.doc.product ? [{ key: 'owner', label: '我负责的', match: (b) => !!b.deleteStamp }] : []),
    { key: 'comments', label: '有标注', match: (b) => !!b.prototype?.comments?.length },
    { key: 'source', label: '有原文', match: (b) => !!b.requirementText },
  ]
  const choices = filters
    .map((f) => ({ ...f, count: boards.filter(f.match).length }))
    .filter((f) => f.key === 'all' || f.key === filter || (f.count > 0 && f.count < boards.length))
  const active = choices.find((f) => f.key === filter) || choices[0]
  const ordered = boards
    .filter(
      (b) =>
        active.match(b) &&
        searchable(
          q,
          titleOf(b),
          b.id,
          b.goal,
          b.requirementText,
          b.prototype?.note,
          ...(b.prototype?.pages || []).map((page) => page.title),
        ),
    )
    .sort((l, r) => Number(r.id === d.canvas) - Number(l.id === d.canvas))
  const toolbar = boards.length > 0
  return (
    <Card
      className="br-card"
      title={
        toolbar && choices.length === 1 ? (
          <Text strong>共 {boards.length} 条需求</Text>
        ) : toolbar ? (
          <Space className="br-filters" size={4}>
            {choices.map((f) => (
              <Button
                key={f.key}
                type="text"
                aria-pressed={active.key === f.key}
                onClick={() => setFilter(f.key)}
              >
                {f.label} {f.count}
              </Button>
            ))}
          </Space>
        ) : (
          '全部需求与原型'
        )
      }
      extra={toolbar && <SearchBox placeholder="搜索名称或需求编号" q={q} set={set} />}
    >
      {holder}
      {!boards.length ? (
        <Samples />
      ) : !ordered.length ? (
        <Empty description="未找到需求" image={Empty.PRESENTED_IMAGE_SIMPLE}>
          <Button
            onClick={() => {
              set('')
              setFilter('all')
            }}
          >
            清除筛选
          </Button>
        </Empty>
      ) : (
        <div className="pa-all br-list">
          {ordered.map((board) => (
            <BoardRow key={board.id} board={board} remove={remove} />
          ))}
        </div>
      )}
    </Card>
  )
}
function Detail({ id, close }) {
  const { boards, a, d } = usePortal(),
    b = boards.find((r) => r.id === id),
    host = useRef()
  useEffect(() => {
    if (b && host.current) a.preview(host.current, b)
  }, [b])
  if (!b)
    return (
      <Modal open onCancel={close} footer={null}>
        需求已更新，请重新打开。
      </Modal>
    )
  const note = b.requirementText || b.goal || b.prototype?.note
  const entries = [
    ...(b.goal && b.goal.trim() !== note?.trim() ? [['当前需求描述', b.goal]] : []),
    ['范围', b.boundary],
    ['验收条件', b.acceptance],
    ...(b.pending?.length ? [['待评审', b.pending.map((k) => roles[k]).join('、')]] : []),
    ...(b.decisions || []).map((t) => [
      t.topic,
      t.value +
        ' · ' +
        ({ proposed: '建议', check: '待核实', open: '待决定', confirmed: '已确认' }[t.status] || t.status),
    ]),
    ...(b.agenda || []).filter((t) => t.action === 'resolve').map((t) => ['待决定', t.text]),
    ...(b.consults || []).map((t) => [
      roles[t.role] + ' · ' + t.question,
      t.answer ? [t.answer, t.source].filter(Boolean).join(' · ') : '待解答',
    ]),
    ...(b.notes || []).map((t) => [
      roles[t.role] + (t.result === 'agree' ? ' · 同意' : ' · 有分歧'),
      t.analysis,
    ]),
    ...(b.devTests || []).map((t) => [
      '研发自测 · ' + t.caseId,
      [t.state, t.build, t.result, t.summary, t.source].join(' · '),
    ]),
  ]
  return (
    <Requirement
      title={titleOf(b)}
      note={note}
      meta={[id, b.state, b.revision ? '修订 ' + b.revision : null, b.needsDraft ? '正文待更新' : null]
        .filter(Boolean)
        .join(' · ')}
      entries={entries.filter(([, v]) => v)}
      close={close}
      footer={
        isFlow(b) && d.view !== 'canvas' ? (
          <Button
            type="primary"
            onClick={() => {
              close()
              a.go('canvas', b.id)
            }}
          >
            进入画布
          </Button>
        ) : null
      }
    >
      <div ref={host} className="pa-detail" />
    </Requirement>
  )
}
function RecentWork() {
  const { a, boards, store } = usePortal()
  const rows = store?.recentWork
  return (
    <Card title="最近工作" extra={<Link onClick={() => a.go('worklog')}>查看工作日志</Link>}>
      {store?.error ? (
        <Alert
          type="warning"
          message="工作日志暂不可用"
          action={<Button onClick={window.PatrolUI.refresh}>重试</Button>}
        />
      ) : !rows ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : !rows.length ? (
        <Blank text="当前版本暂无工作记录" Icon={Clock3} />
      ) : (
        <div className="pa-events">
          {rows.map((e, i) => {
            const board = e.id && boards.find((b) => b.id === e.id)
            const stamp = new Date(e.time + 8 * 3600000).toISOString().slice(5, 16).replace('T', ' ')
            return (
              <div className="pa-line" key={i}>
                <Avatar size={30}>{Array.from(e.actor)[0]}</Avatar>
                <div className="pa-fill">
                  <div className="ov-work">
                    <strong>{e.actor}</strong>
                    <span title={e.work}>{e.work}</span>
                  </div>
                  {board ? (
                    <Button
                      size="small"
                      type="link"
                      title={board.id}
                      onClick={() => a.go('development', board.id)}
                    >
                      {titleOf(board)}
                    </Button>
                  ) : (
                    <Text type="secondary">{e.area}</Text>
                  )}
                </div>
                <Text type="secondary" title="UTC+8">
                  {stamp}
                </Text>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}
const actionable = (t) => !t.notice || t.kind.startsWith('assign_')
const needsAttention = (t) => actionable(t) && t.runner !== 'host'
function taskBadge(t) {
  if (t.kind.startsWith('assign_')) return ['orange', '待分派']
  if (t.runner) return ['purple', t.runner === 'host' ? '核实中' : '正在查资料']
  if (t.outcome === 'gap') return ['gold', '缺少依据']
  if (t.outcome === 'conflict') return ['gold', '需复核']
  if (t.outcome === 'question') return ['gold', '待补充']
  if (t.notice) return ['blue', '新回复']
  return ['orange', '待处理']
}
function CollaborationInbox() {
  const { a, d, boards, mine, tasks } = usePortal()
  const [tab, setTab] = useState('all')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const lock = useRef(false)
  const waiting = tasks.filter(needsAttention)
  const working = tasks.filter((t) => actionable(t) && t.runner === 'host')
  const feedback = tasks.filter((t) => !actionable(t))
  const groups = { all: tasks, todo: waiting, running: working, feedback, history: mine?.handoffs || [] }
  const names = {
    all: '全部',
    todo: '待处理',
    running: 'Agent 处理中',
    feedback: '新回复',
    ...(groups.history.length ? { history: '历史回执' } : {}),
  }
  useEffect(() => {
    if (tab === 'history' && !groups.history.length) setTab('all')
  }, [tab, groups.history.length])
  const empty = {
    all: '暂无协作待办或回复',
    todo: '暂无待处理事项',
    running: '当前没有 Agent 正在处理任务',
    feedback: '暂无新回复',
  }
  async function run(op, args) {
    if (lock.current) return
    lock.current = true
    setBusy(args.key)
    setError('')
    try {
      await a.workspaceApi(op, {
        ...args,
        projectNo: d.selection.project.projectNo,
        projectVersion: d.selection.version.id,
      })
      window.PatrolUI.notify(op === 'assign' ? '已分派' : '已标为已读')
    } catch {
      setError('操作未完成，请核对最新的任务状态和项目权限。')
    } finally {
      window.PatrolUI.refresh()
      lock.current = false
      setBusy('')
    }
  }
  if (!mine)
    return (
      <Card>
        <Skeleton active />
      </Card>
    )
  if (mine.error)
    return (
      <Alert
        type="warning"
        message="协作数据暂不可用"
        action={<Button onClick={window.PatrolUI.refresh}>重试</Button>}
      />
    )
  return (
    <Card className="pa-inbox">
      <Segmented
        aria-label="协作状态"
        value={tab}
        onChange={setTab}
        options={Object.entries(names).map(([value, label]) => ({
          value,
          label: label + ' ' + groups[value].length,
        }))}
      />
      {error && <Alert showIcon type="error" message={error} closable onClose={() => setError('')} />}
      {tab === 'history' ? (
        <Handoffs items={groups.history} />
      ) : !groups[tab].length ? (
        <Blank text={empty[tab]} Icon={MessagesSquare} />
      ) : (
        <List
          dataSource={groups[tab]}
          rowKey="key"
          renderItem={(t) => {
            const point =
              ['point', 'assign_point', 'feedback'].includes(t.kind) &&
              t.number != null &&
              boards.some((b) => b.id === t.id && isFlow(b))
            return (
              <List.Item>
                <Task
                  task={t}
                  run={run}
                  busy={!!busy}
                  locate={point ? () => a.go('canvas', t.id, t.number) : undefined}
                />
              </List.Item>
            )
          }}
        />
      )}
    </Card>
  )
}

function Tasks() {
  const { a, open, boards, tasks, mine } = usePortal()
  const waiting = tasks.filter(needsAttention)
  const ordered = [...new Set([...waiting, ...tasks])]
  return (
    <Card
      className="ov-tasks"
      title={<>我的协作{waiting.length > 0 && <small>{waiting.length} 项待处理</small>}</>}
      extra={<Link onClick={() => a.go('collab')}>查看全部</Link>}
    >
      {!mine ? (
        <Skeleton active paragraph={{ rows: 2 }} />
      ) : mine.error ? (
        <Alert
          type="warning"
          message="协作数据暂不可用"
          action={<Button onClick={window.PatrolUI.refresh}>重试</Button>}
        />
      ) : !tasks.length ? (
        <Blank text="当前没有待处理的协作" Icon={ClipboardCheck} />
      ) : (
        ordered.slice(0, 4).map((t) => {
          const target =
            ['point', 'assign_point', 'feedback'].includes(t.kind) &&
            t.number != null &&
            boards.find((b) => b.id === t.id && isFlow(b))
          return (
            <div className="pa-task" key={t.key}>
              <Space wrap size={4}>
                <Tag color={taskBadge(t)[0]}>{taskBadge(t)[1]}</Tag>
                <Text type="secondary">
                  {roles[t.target || t.role]} {t.number ? '#' + t.number : t.id}
                </Text>
              </Space>
              {t.title && <strong title={t.id}>{t.title}</strong>}
              <div>{t.question}</div>
              {t.answer && <Text type="secondary">{t.answer}</Text>}
              <Space>
                {target && <Link onClick={() => a.go('canvas', t.id, t.number)}>定位标注</Link>}
                <Link onClick={() => open('collab', t.key)}>查看详情</Link>
              </Space>
            </div>
          )
        })
      )}
    </Card>
  )
}
const isDocumentView = (view) => view === 'worklog' || documentStages.includes(view)

function Body() {
  const [knowledgeActions, setKnowledgeActions] = useState(null)
  const { d, a, open, boards, store, tab, setTab } = usePortal(),
    { view, selection: s, doc } = d
  if (!s) return <Projects />
  if (!doc)
    return (
      <div className="pa-loading">
        {d.online !== false ? (
          <Spin tip="正在读取项目">
            <Skeleton active />
          </Spin>
        ) : (
          <Result
            status="warning"
            title="正在连接项目"
            extra={<Button onClick={a.reload}>重新连接</Button>}
          />
        )}
      </div>
    )
  if (isDocumentView(view))
    return (
      <ProjectDocuments
        key={s.project.projectNo + '/' + s.version.id}
        a={a}
        selection={s}
        edition={doc.edition}
        stage={view === 'worklog' ? 'log' : view}
      />
    )
  const overview = view === 'overview'
  return (
    <>
      <div className="pa-line pa-head">
        <div>
          <Title level={3}>{pages[view][0]}</Title>
          {overview ? (
            <Space wrap>
              <Text type="secondary">
                {s.version.title} · {s.project.projectNo} / {s.version.id}
              </Text>
              <Divider type="vertical" />
              <RoleTags values={s.project.roles} />
            </Space>
          ) : (
            <Text type="secondary">
              {s.version.title} · {s.version.id}
            </Text>
          )}
        </div>
        <Space>
          {view === 'knowledge' && <div className="kb-actions" ref={setKnowledgeActions} />}
          {overview && store?.rights?.version && (
            <Button type="primary" icon={icon(Plus)} onClick={() => open('workspace', 'version')}>
              新建版本
            </Button>
          )}
          {view === 'requirements' && doc.impacts?.length > 0 && (
            <Button icon={icon(GitBranch)} onClick={() => open('impact')}>
              变更影响 ({doc.impacts.length})
            </Button>
          )}
          {view === 'requirements' && doc.product && (
            <RecycleBin items={doc.recycleBin} restore={a.restore} />
          )}
          {view === 'requirements' && doc.product && (
            <Button icon={icon(FileSpreadsheet)} onClick={() => open('import')}>
              导入 PRD
            </Button>
          )}
          {view === 'requirements' && doc.product && (
            <Button type="primary" icon={icon(Plus)} onClick={() => open('create')}>
              新建澄清
            </Button>
          )}
          {view === 'collab' && (
            <Button
              icon={icon(RefreshCw)}
              onClick={() => {
                a.retry()
                window.PatrolUI.refresh()
              }}
            >
              刷新待办
            </Button>
          )}
        </Space>
      </div>
      {overview && (
        <div className="pa-grid">
          <div className="pa-stack">
            <VersionRequirements />
            <RecentWork />
          </div>
          <div className="pa-stack">
            <Tasks />
            <Knowledge {...{ a, d, open, store, tab, setTab }} />
          </div>
        </div>
      )}
      {view === 'requirements' && <Boards />}
      {view === 'designs' && (
        <Designs key={s.project.projectNo + '/' + s.version.id} a={a} doc={doc} selection={s} />
      )}
      {view === 'technical' && (
        <Technical boards={boards} key={s.project.projectNo + '/' + s.version.id} a={a} selection={s} />
      )}
      {view === 'collab' && <CollaborationInbox />}
      {['knowledge', 'members', 'settings'].includes(view) &&
        (!store ? (
          <Skeleton active />
        ) : store.error ? (
          <Result
            status="warning"
            title="暂时无法读取项目资料"
            extra={<Button onClick={window.PatrolUI.refresh}>重试</Button>}
          />
        ) : view === 'settings' ? (
          <ProjectSettings store={store} />
        ) : view === 'knowledge' ? (
          <Knowledge full actions={knowledgeActions} {...{ a, d, open, store, tab, setTab }} />
        ) : (
          <Members {...{ store, d, open }} />
        ))}
    </>
  )
}
function Impacts({ close, doc }) {
  const states = {
    waiting: '待核实',
    fact: '已返回依据',
    gap: '缺少依据',
    outdated: '依据已变化',
    unassigned: '待指定负责人',
  }
  return (
    <Modal open onCancel={close} title="变更影响" footer={null}>
      <Text type="secondary">技术答复仅供决策参考</Text>
      <List
        dataSource={doc.impacts}
        renderItem={(t) => (
          <List.Item>
            <List.Item.Meta
              title={
                <Space>
                  <Tag>{states[t.state]}</Tag>
                  {roles[t.role]} · {t.id} {t.page} {t.topic}
                </Space>
              }
              description={
                <>
                  {t.request}
                  {t.answer && (
                    <div>
                      {t.answer} · {t.source}
                    </div>
                  )}
                </>
              }
            />
          </List.Item>
        )}
      />
    </Modal>
  )
}
function Model({ close }) {
  const { d, a } = usePortal(),
    [form] = Form.useForm(),
    [busy, set] = useState(false)
  async function save(body) {
    set(true)
    try {
      await a.saveModel(body)
      close()
      window.PatrolUI.notify('已更新个人配置')
    } catch {
      window.PatrolUI.notify('未能更新，请核对登录和模型配置', 'error')
    } finally {
      set(false)
      form.resetFields(['token'])
    }
  }
  return (
    <Modal
      open
      onCancel={close}
      title="原型改稿模型"
      okText="保存并启用"
      onOk={form.submit}
      confirmLoading={busy}
    >
      <Form
        form={form}
        onFinish={save}
        layout="vertical"
        initialValues={{ model: d.personal.selected || d.personal.models[0] }}
      >
        <Text type="secondary">仅用于本版本的改稿和意见分工。</Text>
        <Form.Item label="我的模型" name="model">
          <Select options={d.personal.models.map((value) => ({ value }))} />
        </Form.Item>
        <Form.Item label="个人 API Key" name="token" rules={[{ required: true, whitespace: true }]}>
          <Input.Password autoComplete="off" />
        </Form.Item>
        {d.personal.selected && (
          <Button danger onClick={() => save({ remove: true })}>
            删除个人配置
          </Button>
        )}
      </Form>
    </Modal>
  )
}
function Dialogs({ modal, close }) {
  const { d, a, boards, open } = usePortal()
  if (!modal) return null
  switch (modal.name) {
    case 'create':
      return <RequirementDialog close={close} />
    case 'import':
      return <RequirementDialog importing close={close} />
    case 'model':
      return d.personal && <Model close={close} />
    case 'impact':
      return <Impacts doc={d.doc} close={close} />
    case 'showcase':
      return <Showcase a={a} selection={d.selection} id={modal.arg} close={close} />
    case 'detail':
      return <Detail id={modal.arg} close={close} />
    case 'workspace':
      return (
        <Workspace
          initial={modal.arg}
          focusTopic={modal.focusTopic}
          api={a.workspaceApi}
          selection={
            d.selection ??
            (modal.focusTopic?.projectNo
              ? { project: modal.focusTopic, version: { id: modal.focusTopic.projectVersion } }
              : null)
          }
          close={(changed, created) => {
            close()
            if (created) a.openVersion(created)
            else if (changed) a.reload()
            else a.retry()
          }}
        />
      )
    default:
      return (
        <Account
          tab={modal.name}
          account={d.account}
          focusKey={modal.arg}
          selection={d.selection}
          api={a.api}
          asrChanged={a.asrChanged}
          close={close}
        />
      )
  }
}
let root, toast, refreshPortal, confirmExit
function Shell({ d, a }) {
  const { message, modal: prompts } = App.useApp()
  const [modal, dialog] = useState(null),
    [tick, refresh] = useState(0),
    [tab, setTab] = useState('norms'),
    [mine, setMine] = useState(),
    [store, setStore] = useState()
  useEffect(() => {
    toast = message
    refreshPortal = () => refresh((t) => t + 1)
    confirmExit = () =>
      prompts.confirm({
        title: '离开当前画布？',
        content: '未提交的草稿和正在录制的内容会丢失。',
        cancelText: '留在画布',
        okText: '放弃并离开',
        okButtonProps: { danger: true },
        autoFocusButton: 'cancel',
      })
    return () => {
      toast = refreshPortal = confirmExit = null
    }
  }, [message, prompts])
  useEffect(() => {
    dialog(null)
    if (d.account)
      document.title = [
        d.view === 'canvas' ? '原型工作区' : pages[d.view]?.[0] || '我的项目',
        d.selection?.version.title,
        '巡检台',
      ]
        .filter(Boolean)
        .join(' · ')
  }, [d.view, d.canvas, d.layer?.mode])
  useEffect(() => {
    if (!d.selection) return
    let current = true
    const load = (op, set) =>
      a
        .query(op)
        .then((v) => {
          if (current) set(v)
        })
        .catch(() => {
          if (current) set({ error: true })
        })
    load('mine', setMine)
    if (d.view !== 'canvas') load('read', setStore)
    return () => {
      current = false
    }
  }, [d.view, d.doc, tick])
  const open = (name, arg, focusTopic) =>
    name === 'workspace' && arg === 'history' ? a.go('worklog') : dialog({ name, arg, focusTopic })
  const close = () => {
    dialog(null)
    refresh((t) => t + 1)
  }
  const boards = d.doc ? [...d.doc.boards, ...d.doc.sections] : []
  return (
    <scope.Provider value={{ a, d, open, store, mine, boards, tasks: mine?.items || [], tab, setTab }}>
      <div className="pa-app">
        {d.view === 'login' ? (
          <Login />
        ) : (
          <>
            <Header />
            {d.view !== 'canvas' ? (
              <div className="pa-layout">
                {d.selection && <Rail />}
                <div className="pa-scroll" key={isDocumentView(d.view) ? 'reader' : d.view}>
                  <div className="pa-content">
                    {d.note && (
                      <Alert showIcon type="warning" message={d.note} style={{ marginBottom: 20 }} />
                    )}
                    <Body />
                  </div>
                </div>
              </div>
            ) : (
              !d.doc && (
                <div className="pa-loading">
                  <Spin />
                </div>
              )
            )}
            <Dialogs modal={modal} close={close} />
          </>
        )}
      </div>
    </scope.Provider>
  )
}
window.PatrolUI = {
  ...portalControls(theme, Impacts),
  journeyControls,
  singlePrototype,
  mountCanvas,
  notify(text, type = 'success') {
    if (toast) toast.open({ content: text, type })
    else {
      const el = document.getElementById('notice')
      el.textContent = text
      setTimeout(() => {
        if (el.textContent === text) el.textContent = ''
      }, 3500)
    }
  },
  refresh: () => refreshPortal?.(),
  confirmExit: () => confirmExit?.() ?? false,
  render(node, d, a) {
    root ??= createRoot(node)
    const key = JSON.stringify([
      d.account?.recentScope,
      d.selection?.project.projectNo,
      d.selection?.version.id,
    ])
    root.render(
      <ConfigProvider theme={theme} locale={zhCN} button={{ autoInsertSpace: false }}>
        <App message={{ top: 68, duration: 2, maxCount: 2 }}>
          <Shell key={key} d={d} a={a} />
        </App>
      </ConfigProvider>,
    )
  },
}
