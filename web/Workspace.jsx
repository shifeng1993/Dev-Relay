import React, { useState, useEffect, useRef } from 'react'
import {
  Alert,
  Button,
  Card,
  Checkbox,
  Col,
  Drawer,
  Empty,
  Flex,
  Form,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Timeline,
  Tooltip,
  Typography,
  Upload,
} from 'antd'
import { Plus, RotateCw, Download, Upload as UploadIcon, Pencil, Trash2 } from 'lucide-react'
import './workspace.css'
import { ProjectArt } from './ProjectArt.jsx'
import { Team, Permissions } from './Organization.jsx'
import { AutoComplete } from 'antd'
import './editor.css'
import { acceptKnowledge, formats, checkDocuments, readKnowledgeFile } from './knowledgeImport.js'

const titles = {
  norms: '知识库文档',
  implementation: '代码资料',
  history: '变更记录',
  team: '成员与角色',
  permissions: '角色权限',
  routes: '仓库与分支',
  version: '新建版本',
  new: '新建项目',
}
const levels = {
  norms: { must: '强制', default: '默认', reference: '参考' },
  implementation: { doc: '文档', code: '代码', api: '接口', ui: '界面', test: '自测' },
}
const idPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,62}$/
const scope = (d) => ({ projectNo: d.projectNo, projectVersion: d.projectVersion })
const keyOf = (d) => d.projectNo + ' / ' + d.projectVersion
const empty = (text) => <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={text} />
const { Text } = Typography
const explain = (e) =>
  ({
    no_access: '当前账号无此权限，请核对成员身份。',
    login_required: '登录已过期，请重新登录。',
    stale_config: '成员或仓库设置已变化，请刷新后再编辑。',
    stale_library: '资料已更新，请刷新后对照新修订重试。',
    invalid_employee: '请输入有效工号，保留前导零。',
    invalid_team: '请检查成员角色。',
    invalid_grant: '请检查各角色的权限设置。',
    remove_self: '请保留自己的管理权，或由 Hub 管理员调整。',
    scope_exists: '该项目版本已存在。',
    project_conflict: '项目编号已存在或不可用，请核对后再试。',
    invalid_title: '标题为 2 至 100 字的纯文本。',
    scope_required: '项目编号和版本须以英文或数字开头，最长 63 字符，可含点、短横线和下划线。',
    stale_baseline: '分支提交或仓库范围已变化，请重新打开后核对。',
    invalid_routes: '请检查完整的仓库路径、分支和对应版本。',
    invalid_repository_alias: '别名需用中英文或数字开头，最多 40 字。',
    duplicate_repository_alias: '同一项目内不同仓库不能重名，同一仓库的各个分支应共用别名。',
    invalid_repository: '请填写 Git 主机及仓库路径，不要包含密码和参数。',
    invalid_branch: '分支名无效。',
    duplicate_topic: '主题重复，请合并条目或修改主题。',
    invalid_topic: '主题以 display.、business.、permission. 或 technical. 开头，后接英文字母开头的标识。',
    invalid_library: '请检查条目的字段和文件格式。',
    invalid_document: '请检查文档格式，使用纯文本或 Markdown。',
    document_size: '单份文档最多 500 KB，每库正文合计最多 1 MB。',
    wrong_library: '条目类别不属于当前资料库。',
    invalid_baseline: '请填写 2 至 120 字的资料版本说明。',
    library_size: '每个库最多 200 条。',
    too_many_defaults: '强制和默认规范合计最多 30 条，其余可标为参考。',
    invalid_knowledge_text: '检查字段长度，请使用单行纯文本，移除链接、尖括号和敏感信息。',
    private_data: '请删除凭据、敏感信息和本机绝对路径。',
    too_large: '内容过长，请精简后再试。',
    sample_readonly: '演练库仅供阅读，请在新版本维护正式资料。',
  })[e.message] || '操作未完成，请检查连接和内容。'

export function Workspace({ initial = 'norms', selection, api, close, focusTopic }) {
  const creating = ['new', 'version'].includes(initial)
  const knowledgeOnly = !!selection && ['norms', 'implementation'].includes(initial)
  const [modal, confirmHolder] = Modal.useModal()
  const [catalog, setCatalog] = useState(null),
    [data, setData] = useState(null)
  const [tab, setTab] = useState(initial),
    [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState(null),
    [busy, setBusy] = useState(true)
  const [serial, setSerial] = useState(0)
  const started = useRef(false),
    pending = useRef(false),
    dirty = useRef(false),
    changed = useRef(false)
  const current =
    selection && keyOf({ projectNo: selection.project.projectNo, projectVersion: selection.version.id })
  const notify = (message, type = 'error') => setNotice({ message, type })
  const mark = () => {
    dirty.current = true
    setNotice(null)
  }
  const confirm = (title, okText, onOk) =>
    modal.confirm({ title, okText, onOk, cancelText: '取消', okButtonProps: { danger: true } })
  function discard(action) {
    if (pending.current) return
    if (dirty.current) confirm('有未保存的修改，确定放弃吗？', '放弃修改', action)
    else action()
  }
  function go(name, edit = false) {
    dirty.current = false
    setTab(name)
    setEditing(edit)
    setNotice(null)
    setSerial((v) => v + 1)
  }
  async function run(task) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setNotice(null)
    try {
      await task()
    } catch (e) {
      notify(explain(e))
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  async function load(target, name) {
    const list = await api('catalog')
    const row = target && list.entries.find((d) => keyOf(d) === target)
    if (name === 'new' ? !list.global : !row) throw Error('no_access')
    const result = row ? await api('read', scope(row)) : null
    if (
      !Object.hasOwn(titles, name) ||
      (['team', 'permissions', 'routes', 'version'].includes(name) &&
        !result?.rights[name === 'permissions' ? 'team' : name])
    )
      throw Error('no_access')
    setCatalog(list)
    setData(result)
    go(
      name,
      knowledgeOnly &&
        ['norms', 'implementation'].includes(name) &&
        !!result?.rights?.[name] &&
        !result?.norms?.sample &&
        !result?.implementation?.sample,
    )
  }
  useEffect(() => {
    if (!started.current) {
      started.current = true
      run(() => load(current, initial))
    }
  }, [])
  function save(op, body) {
    run(async () => {
      const create = op === 'create'
      const res = await api(op, create ? body : { ...scope(data), ...body })
      changed.current = true
      dirty.current = false
      if (create) {
        window.PatrolUI.notify(
          body.existing
            ? '版本 ' + body.projectVersion + ' 已创建'
            : '已创建 ' + body.projectNo + '，可在项目列表中分配成员。',
        )
        close(true, body.existing ? scope(body) : undefined)
        return
      }
      const message =
        op === 'baseline' ? '已记录该产品的组件版本。' : op === 'publish'
          ? res.step === 'unchanged'
            ? '内容没有变化。'
            : '已发布修订 ' + res.revision + '，涉及 ' + res.touched.length + ' 项需求复核。'
          : '设置已保存。'
      const target = keyOf(data),
        next = tab
      if ((knowledgeOnly && op === 'publish') || ['permissions', 'team', 'routes'].includes(op)) {
        window.PatrolUI.notify(message)
        close(op !== 'publish')
        return
      }
      try {
        await load(target, next)
        notify(message, 'success')
      } catch (e) {
        setData(null)
        setCatalog(null)
        go(next)
        notify(message + ' 刷新失败，请重试。', 'warning')
      }
    })
  }
  const cancel = () => discard(() => (knowledgeOnly || !editing ? close(changed.current) : go(tab)))
  const props = {
    data,
    tab,
    catalog,
    confirm,
    save,
    mark,
    notify,
    cancel,
    focusTopic: knowledgeOnly && tab === initial ? focusTopic : undefined,
    edit: () => go(tab, true),
  }
  const reload = () => discard(() => run(() => load(data ? keyOf(data) : current, tab)))
  const dismiss = () => discard(() => close(changed.current))
  const content = (
    <>
      {confirmHolder}
      {data && selection && !creating && (
        <div className="wsp-context">
          <Text type="secondary" ellipsis={{ tooltip: true }}>
            {data.title} · {keyOf(data)}
          </Text>
        </div>
      )}
      <div className="wsp-wrap">
        <div className="wsp-main">
          {notice && (
            <Alert
              role="status"
              showIcon
              closable={!!catalog}
              {...notice}
              action={
                notice.type === 'error' && (
                  <Button size="small" disabled={busy} icon={<RotateCw size={14} />} onClick={reload}>
                    {catalog ? '重新加载' : '重试'}
                  </Button>
                )
              }
              onClose={() => setNotice(null)}
            />
          )}
          {busy && (
            <div className="wsp-spin">
              <Spin size="large" />
            </div>
          )}
          <div className="wsp-page" key={serial} inert={busy ? '' : undefined}>
            {!catalog ? null : tab === 'none' ? (
              empty('暂无可访问项目，请联系管理员添加你的工号。')
            ) : tab === 'new' || tab === 'version' ? (
              <Create {...props} compact={creating} />
            ) : tab === 'team' ? (
              <Team {...props} />
            ) : tab === 'permissions' ? (
              <Permissions {...props} />
            ) : tab === 'routes' ? (
              <Routes {...props} />
            ) : tab === 'history' ? (
              <HistoryPanel data={data} />
            ) : editing ? (
              <Editor {...props} />
            ) : (
              <Library {...props} />
            )}
          </div>
        </div>
      </div>
    </>
  )
  if (initial === 'routes') {
    return (
      <Drawer
        open
        title={titles.routes}
        placement="right"
        width="min(540px, 95vw)"
        rootClassName="wsp-routes"
        closable={{ placement: 'end', disabled: busy }}
        onClose={dismiss}
        styles={{ body: { padding: 0, display: 'flex', flexDirection: 'column' } }}
      >
        {content}
      </Drawer>
    )
  }
  return (
    <Modal
      open
      centered
      width={creating ? 560 : 1090}
      footer={null}
      title={titles[initial]}
      className={
        'wsp-modal' + (creating ? ' wsp-create-modal' : initial === 'permissions' ? ' wsp-permissions' : '')
      }
      closable={!busy}
      maskClosable={false}
      onCancel={dismiss}
    >
      {content}
    </Modal>
  )
}

function Heading({ title, desc, children }) {
  return (
    <div className="wsp-heading">
      <Flex justify="space-between" align="center" gap={10} wrap>
        {title ? (
          <Typography.Title level={4} style={{ margin: 0 }}>
            {title}
          </Typography.Title>
        ) : (
          <Text type="secondary">{desc}</Text>
        )}
        <Space>{children}</Space>
      </Flex>
      {title && <Text type="secondary">{desc}</Text>}
    </div>
  )
}

function Create({ data, tab, save, cancel, mark, compact }) {
  const existing = tab === 'version'
  const clone = existing && !!data.norms?.items.length && !data.norms.sample
  const [form] = Form.useForm()
  const number = Form.useWatch('projectNo', form)?.trim()
  const title = Form.useWatch('title', form)?.trim()
  const idRules = [
    {
      required: true,
      pattern: idPattern,
      message: '以英文或数字开头，可含点、短横线和下划线，最长 63 字符',
    },
  ]
  function create({ projectNo, projectVersion, title, copy, inherit }) {
    const body = {
      existing,
      projectNo: projectNo.trim(),
      projectVersion: projectVersion.trim(),
      title: title.trim(),
    }
    if (inherit) body.inherit = data.projectVersion
    if (copy) body.copy = { version: data.projectVersion, revision: data.norms.revision }
    save('create', body)
  }
  return (
    <>
      {!compact && <Heading title={titles[tab]} />}
      <Flex className="wsp-create-banner" gap={14} align="center">
        <ProjectArt projectNo={existing ? data.projectNo : number} />
        <Flex vertical gap={3} style={{ minWidth: 0 }}>
          <Text strong ellipsis>
            {title || (existing ? data.title : '创建项目与首个版本')}
          </Text>
          <Text type="secondary">
            {existing
              ? '沿用项目成员，需求和资料独立保存。'
              : '创建后可添加成员'}
          </Text>
        </Flex>
      </Flex>
      <Form
        form={form}
        layout="vertical"
        className="wsp-create"
        onFinish={create}
        onValuesChange={mark}
        initialValues={{ projectNo: existing ? data.projectNo : '' }}
      >
        <Form.Item
          label={existing ? '版本名称' : '项目名称'}
          name="title"
          rules={[
            { required: true, whitespace: true, min: 2, max: 100, message: '请输入 2 至 100 字的名称' },
          ]}
        >
          <Input
            autoFocus
            maxLength={100}
            placeholder={existing ? '例如 历史巡检优化' : '例如 巡检与运营协同'}
          />
        </Form.Item>
        <Row gutter={16}>
          <Col span={14}>
            <Form.Item label="项目编号" name="projectNo" rules={idRules}>
              <Input disabled={existing} maxLength={63} placeholder="例如 BASE-001" />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item label={existing ? '项目版本' : '首个版本'} name="projectVersion" rules={idRules}>
              <Input maxLength={63} placeholder={existing ? '例如 R15' : '例如 R1'} />
            </Form.Item>
          </Col>
        </Row>
        {existing && data.rights?.routes && data.config?.routes.some(r => r.projectVersion === data.projectVersion) && (
          <Form.Item name="inherit" valuePropName="checked" initialValue={true}>
            <Checkbox>沿用 {data.projectVersion} 的仓库分支和产品基线</Checkbox>
          </Form.Item>
        )}
        {clone && (
          <Form.Item name="copy" valuePropName="checked">
            <Checkbox>
              复制 {data.projectVersion} 的项目规范 · 修订 {data.norms.revision}
            </Checkbox>
          </Form.Item>
        )}
        <Flex justify="end" className="wsp-create-actions" gap={10}>
          <Button onClick={cancel}>取消</Button>
          <Button type="primary" htmlType="submit">
            {existing ? '创建版本' : '创建项目'}
          </Button>
        </Flex>
      </Form>
    </>
  )
}

// Stable keys keep focus on the edited row when another row is removed.
function useRows(initial, mark) {
  const counter = useRef(initial.length)
  const [rows, setRows] = useState(() => initial.map((r, i) => ({ ...r, key: i })))
  function change(next) {
    mark()
    setRows(next)
  }
  return {
    rows,
    add: (r) => change([{ ...r, key: counter.current++ }, ...rows]),
    patch: (row, fields) => change(rows.map((r) => (r === row ? { ...r, ...fields } : r))),
    change,
    remove: (row) => change(rows.filter((r) => r !== row)),
  }
}
function Routes({ data, catalog, save, mark, confirm, notify, cancel }) {
  const blank = { alias: '', repository: '', branch: '', projectVersion: data.projectVersion }
  const { config } = data
  const { rows, add, remove, patch, change } = useRows(config.routes.length ? config.routes : [blank], () => {
    setEdited(true)
    mark()
  })
  const options = catalog.entries
    .filter((r) => r.projectNo === data.projectNo)
    .map((r) => ({ value: r.projectVersion, label: r.projectVersion }))
  const [product, setProduct] = useState()
  const [edited, setEdited] = useState(false)
  const current = data.baselines?.find(b => b.product === product) || data.baselines?.[0]
  const productOptions = [...new Set(rows.flatMap(r => r.products || []))].map(value => ({value,label:value}))
  const list = useRef()
  function addMapping() {
    add(blank)
    list.current?.scrollTo({ top: 0 })
  }
  function rename(row, alias) {
    const repository = row.repository.trim()
    change(
      rows.map((r) =>
        r === row || (repository && r.repository.trim() === repository) ? { ...r, alias } : r,
      ),
    )
  }
  function submit() {
    const mappings = rows.map((r) => ({
      alias: (r.alias || '').trim(),
      repository: r.repository.trim(),
      products: r.products || [],
      branch: r.branch.trim(),
      projectVersion: r.projectVersion,
    }))
    if (mappings.some((r) => !r.repository || !r.branch))
      return notify('请填写每行的仓库和分支，或移除空行。')
    const commit = () => save('routes', { stamp: config.stamp, rows: mappings })
    if (!rows.length) confirm('确定清空该项目所有版本的仓库映射？', '清空映射', commit)
    else commit()
  }
  return (
    <>
      <Flex className="route-heading" align="center" justify="space-between">
        <Text strong>仓库映射 · {rows.length}</Text>
        <Button icon={<Plus size={15} />} onClick={addMapping}>
          添加映射
        </Button>
      </Flex>
      <div ref={list} className="route-list">
        {!!current?.rows.length && !edited && (
          <Card size="small" title={data.projectVersion + ' · 组件基线'}
            extra={data.baselines.length > 1 && <Select size="small" value={current.product}
              options={data.baselines.map(b => ({value:b.product,label:b.product}))} onChange={setProduct} />}>
            {!!current.product && data.baselines.length === 1 && <Tag>{current.product}</Tag>}
            <Table size="small" rowKey="key" pagination={false} dataSource={current.rows}
              expandable={current.rows.some(r=>r.changes?.length) ? {
                rowExpandable: r => !!r.changes?.length,
                expandedRowRender: r => r.changes.map(c => (
                  <div key={c.endpoint}>
                    <Tag>{({added:'新增接口',removed:'移除接口',changed:'契约变化'})[c.change]}</Tag>
                    <Text code>{c.endpoint}</Text>
                  </div>
                ))
              } : undefined}
              columns={[
                {title:'组件',dataIndex:'alias',ellipsis:true},
                {title:'已采用',render:(_,r) => <Tooltip title={r.previous && r.previousBranch+' · '+r.previous}>{r.previous?.slice(0,7) || '—'}</Tooltip>},
                {title:current.environment?'分支':'候选',render:(_,r) => <Tooltip title={r.branch+' · '+(r.latest||'待同步')}>{r.latest?.slice(0,7) || '—'}</Tooltip>},
                ...(current.environment?[{title:'CI 候选',render:(_,r)=><Tooltip title={r.ci.candidate}>{r.ci.candidate?.slice(0,7)||'—'}</Tooltip>},
                  {title:current.environment+' 部署',render:(_,r)=>{
                    const state=r.ci.deploy?.status
                    return <Tooltip title={r.ci.actual}><Tag color={state==='success'?'green':state==='running'?'blue':state?'red':'default'}>
                      {({running:'部署中',failed:'失败',canceled:'已取消',success:r.ci.actual?.slice(0,7)})[state]||'待部署'}
                    </Tag></Tooltip>
                  }}]:[]),
                {title:'变化',render:(_,r) => <Tag color={r.status==='update'?'blue':r.status==='reuse'?'default':'gold'}>{({reuse:'沿用',update:'更新',new:'新增',deleted:'分支已删',unknown:'待同步',ambiguous:'多分支',reconcile:'待核对'})[r.status]}</Tag>}
              ]} />
            {!!current.removed.length && <Alert type="warning" message={'移除组件 · '+current.removed.map(r=>r.repository.split('/').at(-1)).join('、')} />}
            <Flex justify="space-between" align="center" style={{marginTop:12}}>
              <Text type="secondary">{current.from ? '上次记录 · '+current.from : '尚未记录'}</Text>
              <Button size="small" disabled={!current.ready || (!current.removed.length && current.rows.every(r=>r.status==='reuse'))}
                onClick={() => confirm((current.environment?'将当前分支提交记录为':'将本次候选记录为')+(current.product || '当前产品')+'的基线？不会触发部署。','记录基线',
                  () => save('baseline',{product:current.product, stamp:current.stamp}))}>记录基线</Button>
            </Flex>
          </Card>
        )}
        {!rows.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无仓库映射" />}
        {rows.map((row, index) => (
          <Card size="small" key={row.key}>
            <Flex align="center" justify="space-between" className="route-card-title">
              <Text strong>{row.alias?.trim() || '仓库 ' + (index + 1)}</Text>
              <Tooltip title="移除映射">
                <Button
                  type="text"
                  size="small"
                  aria-label={'移除映射 ' + (index + 1)}
                  icon={<Trash2 size={15} />}
                  onClick={() => remove(row)}
                />
              </Tooltip>
            </Flex>
            <Form layout="vertical" component="div" requiredMark={false}>
              <Form.Item label="仓库别名" htmlFor={'alias-' + row.key}>
                <Input
                  id={'alias-' + row.key}
                  placeholder="例如，报警服务"
                  maxLength={40}
                  value={row.alias ?? ''}
                  onChange={(e) => rename(row, e.target.value)}
                />
              </Form.Item>
              <Form.Item label="仓库地址" htmlFor={'repository-' + row.key}>
                <Input
                  id={'repository-' + row.key}
                  placeholder="git.example/team/web"
                  value={row.repository}
                  onChange={(e) => patch(row, { repository: e.target.value })}
                />
              </Form.Item>
              <Form.Item label="适用产品">
                <Select mode="tags" maxTagCount="responsive" value={row.products || []} options={productOptions}
                  placeholder="全部产品共用" onChange={products=>patch(row,{products})} />
              </Form.Item>
              <Row gutter={14}>
                <Col span={14}>
                  <Form.Item label="分支" htmlFor={'branch-' + row.key}>
                    <Input
                      id={'branch-' + row.key}
                      placeholder="release/15"
                      value={row.branch}
                      onChange={(e) => patch(row, { branch: e.target.value })}
                    />
                  </Form.Item>
                </Col>
                <Col span={10}>
                  <Form.Item label="版本" htmlFor={'version-' + row.key}>
                    <Select
                      id={'version-' + row.key}
                      value={row.projectVersion}
                      options={options}
                      onChange={(projectVersion) => patch(row, { projectVersion })}
                    />
                  </Form.Item>
                </Col>
              </Row>
            </Form>
          </Card>
        ))}
      </div>
      <Flex className="route-footer" gap={10} justify="end">
        <Button onClick={cancel}>取消</Button>
        <Button type="primary" onClick={submit}>
          保存映射
        </Button>
      </Flex>
    </>
  )
}

const tagColors = {
  must: 'volcano',
  default: 'blue',
  code: 'green',
  api: 'cyan',
  ui: 'purple',
  test: 'gold',
}
function Tile({ item, lib }) {
  return (
    <Card size="small" className="wsp-item">
      <Flex align="center" gap={6} wrap>
        <Tag color={tagColors[item.level]}>{levels[lib][item.level]}</Tag>
        <Text strong>{item.value}</Text>
        <Text type="secondary">{topicTitle(item.topic)}</Text>
      </Flex>
      <Typography.Paragraph style={{ margin: '6px 0' }}>{item.text}</Typography.Paragraph>
      <Text type="secondary">
        {item.applies} · {item.source}
      </Text>
    </Card>
  )
}
const topics = {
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
const categories = { business: '业务规则', display: '界面展示', permission: '权限', technical: '技术约定' }
const topicPattern = /^(display|business|permission|technical)\.[A-Za-z][A-Za-z0-9._-]{0,62}$/
const encodedTopic = /^(display|business|permission|technical)\.u1_([A-Za-z0-9_-]+)$/
const unsafe =
  /[<>\x00-\x1f]|https?:\/\/|(?:password|passwd|token|api[_-]?key|secret|密码|密钥)\s*[:=：]|[A-Z]:[\\/]|\/Users\/|\/home\/|-----BEGIN|\bsk-[\w-]{10,}|bearer\s+\S+/i

// The server uses stable ASCII topic IDs for routing and comparison. Preserve all
// existing IDs. New short labels round-trip without a second project dictionary.
function customTopic(category, title) {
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

export function ExportSnapshot({ data, tab }) {
  const pack = data[tab]
  if (!pack) return null
  function download() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' }))
    a.download = [data.projectNo, data.projectVersion, tab, pack.revision].join('-') + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
  return (
    <Tooltip title="仅导出已发布内容，未发布的编辑留在本页">
      <Button icon={<Download size={15} />} onClick={download}>
        导出 JSON
      </Button>
    </Tooltip>
  )
}

function canEdit(data, tab) {
  return !!(data.rights?.[tab] ?? data.manage) && !data.norms?.sample && !data.implementation?.sample
}

function Library({ data, tab, edit }) {
  const pack = data[tab]
  return (
    <>
      <Heading
        title={titles[tab]}
        desc={
          pack
            ? pack.baseline + ' · 修订 ' + pack.revision + ' · ' + pack.items.length + ' 条'
            : '尚未发布资料'
        }
      >
        <ExportSnapshot data={data} tab={tab} />
        {canEdit(data, tab) && (
          <Button type="primary" icon={<Pencil size={15} />} onClick={edit}>
            {tab === 'norms' ? '维护规范' : '维护实现'}
          </Button>
        )}
      </Heading>
      <Alert
        showIcon
        type="info"
        message={
          data.norms?.sample || data.implementation?.sample
            ? '演练示例只读，请在正式项目版本维护资料。'
            : canEdit(data, tab)
              ? '关闭此窗口可回到项目知识库，查找文档。'
              : '你可在项目知识库中查看资料。此版本暂未授予你维护权限。'
        }
      />
    </>
  )
}

// Keep the six reviewed summary fields independent from the original document.
const itemFields = ['topic', 'level', 'applies', 'value', 'text', 'source']
function cleanRow(item) {
  const row = Object.fromEntries(itemFields.map((key) => [key, item[key].trim()]))
  if (Object.hasOwn(item, 'document')) Object.assign(row, { format: item.format, document: item.document })
  return row
}

function fileTopic(title, existing) {
  // Encoded topic IDs fit 45 UTF-8 bytes. Never let two long filenames with
  // the same prefix overwrite each other's documents.
  const encoder = new TextEncoder()
  const taken = new Set(existing.map((row) => row.topic))
  for (let i = 1; i <= 201; i++) {
    const suffix = i === 1 ? '' : ' ' + i
    const chars = Array.from(title)
    if (encoder.encode(title + suffix).length > 45) {
      while (encoder.encode(chars.join('') + '…' + suffix).length > 45) chars.pop()
      chars.push('…')
    }
    const topic = customTopic('technical', chars.join('') + suffix)
    if (topic && !taken.has(topic)) return topic
  }
  throw Error('无法生成唯一主题，请更换文件名。')
}

async function readFile(file, lib, data, existing) {
  const content = await readKnowledgeFile(file)
  if (content.document !== undefined) {
    if (unsafe.test(file.name) || file.name.length > 300)
      throw Error('请使用不包含敏感信息或路径、长度不超过 300 字的文件名。')
    // Only the short directory label is abbreviated. Keep the source name and
    // document unchanged, including blank lines and trailing Markdown spaces.
    const title = file.name.replace(/\.[^.]+$/, '').trim() || file.name
    const prior = existing.find((r) => r.document && r.source === file.name)
    const topic = prior?.topic || fileTopic(title, existing)
    const short = topicTitle(topic)
    const first = content.document
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*#+\s*/, '').trim())
      .find((line) => line.length >= 2 && !unsafe.test(line))
    const excerpt = first && first.length <= 240 ? first : '详见项目文档「' + short + '」。'
    return [
      {
        topic,
        applies: prior?.applies || '当前项目版本',
        level: prior?.level || (lib === 'norms' ? 'reference' : 'doc'),
        value: prior?.value || short,
        text: excerpt,
        source: file.name,
        ...content,
      },
    ]
  }
  const { pack } = content
  if (
    !pack ||
    (!Array.isArray(pack) &&
      (pack.sample ||
        (pack.library && pack.library !== lib) ||
        (pack.projectNo && pack.projectNo !== data.projectNo) ||
        (pack.projectVersion && pack.projectVersion !== data.projectVersion)))
  )
    throw Error('不能直接导入演练数据、其他项目版本或其他资料库的快照。')
  const rows = Array.isArray(pack) ? pack : pack.items
  if (!Array.isArray(rows) || !rows.length || rows.length > 200)
    throw Error('请导入非空条目，合计不超过 200 条。')
  if (
    rows.some(
      (item) =>
        !item ||
        !Object.hasOwn(levels[lib], item.level) ||
        (item.level === 'doc' && !item.document) ||
        !itemFields.every((key) => typeof item[key] === 'string'),
    )
  )
    throw Error('请核对快照中的主题、类型和来源字段。')
  checkDocuments(rows)
  return rows.map(cleanRow)
}

import { archiveLabels, archiveText, classify, planUpload } from './knowledgeImport.js'

function Editor({ data, tab, mark, notify, save, confirm, cancel, focusTopic }) {
  const old = data[tab]
  const norm = tab === 'norms'
  const other = norm ? 'implementation' : 'norms'
  const peers = data[other]?.items ?? []
  const peerMap = new Map(peers.map((r) => [r.topic, r]))
  const saved = old?.items ?? []
  const start = saved.findIndex((r) => r.topic === focusTopic)
  const seed = start < 0 && saved.length < 200 && peerMap.get(focusTopic)
  const blank = (peer) => ({
    topic: peer?.topic || '',
    applies: peer?.applies || '',
    level: norm ? 'reference' : 'code',
    value: '',
    text: '',
    source: '',
  })
  const [baseline, setBaseline] = useState(old?.baseline || '')
  const adding = focusTopic === null && saved.length < 200
  const [items, setItems] = useState(() =>
    adding || seed || !saved.length ? [blank(seed), ...saved] : saved,
  )
  const [index, setIndex] = useState(Math.max(0, start))
  const [reading, setReading] = useState(false)
  const [error, setError] = useState(null)
  const imported = useRef(null)
  useEffect(() => {
    if (focusTopic instanceof File && imported.current !== focusTopic) {
      imported.current = focusTopic
      append(focusTopic)
    }
  }, [focusTopic])
  const row = items[index]
  const peer = peerMap.get(row?.topic)
  const pinned = norm ? items.filter((r) => r.level !== 'reference').length : 0
  const used = new Set(items.filter((_, i) => i !== index).map((r) => r.topic))
  const suggestions = [...new Set([...peerMap.keys(), ...Object.keys(topics)])]
  const keys = new Map(suggestions.map((key) => [topicTitle(key), key]))
  const category = row?.category || row?.topic.split('.')[0] || 'business'
  const rowName = row?.name ?? topicTitle(row?.topic || '')
  const editableCategory = !row?.topic || (!keys.has(rowName.trim()) && encodedTopic.test(row.topic))
  const announcement = norm
    ? '强制和默认规范随任务提供给 Agent，参考资料按需检索。'
    : '优先选已有规范的主题，再填写实际结果和可核实的来源。'

  function go(i) {
    setIndex(i)
    setError(null)
  }
  function change(patch) {
    mark()
    setError(null)
    setItems((list) => list.map((v, i) => (i === index ? { ...v, ...patch } : v)))
  }
  function rename(name, group = category) {
    const value = name.trim()
    const id = keys.get(value) || (topicPattern.test(value) ? value : customTopic(group, value))
    const linked = peerMap.get(id)
    const applies = !row.applies || row.autoScope ? linked?.applies || '' : row.applies
    change({
      name,
      topic: id,
      category: id.split('.')[0] || group,
      applies,
      autoScope: !!linked && (!row.applies || row.autoScope),
    })
  }
  function add() {
    if (items.length >= 200) return notify(explain(Error('library_size')))
    mark()
    setItems([blank(), ...items])
    go(0)
  }
  function remove() {
    mark()
    setItems(items.filter((_, i) => i !== index))
    go(Math.max(0, Math.min(items.length - 2, index)))
  }
  async function append(file) {
    setReading(true)
    try {
      const keep = items.filter((r) => r.topic || r.name || r.applies || r.text || r.value || r.source)
      const rows = /\.json$/i.test(file.name)
        ? await readFile(file, tab, data, keep)
        : planUpload({ ...data, [tab]: { ...old, items: keep } }, tab, [
            { name: file.name, ...(await readKnowledgeFile(file)) },
          ]).added
      if (!rows.length) return notify('同名文档内容一致，已跳过重复导入。', 'info')
      const incoming = new Map(rows.map((r) => [r.topic, r]))
      if (incoming.size !== rows.length) throw Error('文件中有同名主题，请合并后导入。')
      const replaced = keep.filter((r) => incoming.has(r.topic))
      const next = [...keep.filter((r) => !incoming.has(r.topic)), ...rows]
      if (next.length > 200) throw Error(explain(Error('library_size')))
      checkDocuments(next)
      const apply = () => {
        mark()
        setItems(next)
        go(next.length - rows.length)
        if (!baseline)
          setBaseline(file.name.length <= 120 ? file.name : data.projectVersion + ' · 文档导入')
        notify('已导入 ' + rows.length + ' 条草稿。核对后再发布。', 'success')
      }
      if (replaced.length)
        confirm('导入会替换 ' + replaced.length + ' 条同名草稿，其他条目保留。', '替换草稿', apply)
      else apply()
    } catch (e) {
      notify(
        e instanceof SyntaxError
          ? 'JSON 格式错误，请检查文件。'
          : e instanceof TypeError
            ? '文件格式错误，请检查字段。'
            : e.message,
      )
    } finally {
      setReading(false)
    }
  }
  function publish() {
    if (!canEdit(data, tab)) return notify(explain(Error('no_access')))
    const fail = (field, message, i) => {
      if (i !== undefined) setIndex(i)
      setError({ field, message })
      notify((i === undefined ? '' : '第 ' + (i + 1) + ' 条 · ') + message)
    }
    if (!items.length && !saved.length) return notify('请先添加条目。')
    const rows = items.map(cleanRow)
    try {
      checkDocuments(rows)
    } catch (e) {
      return notify(e.message)
    }
    const seen = new Set()
    for (const [i, item] of rows.entries()) {
      if (!topicPattern.test(item.topic))
        return fail('topic', '请选择已有主题，或填写简短主题名称，最多约 15 个汉字。', i)
      if (seen.has(item.topic)) return fail('topic', '该主题已有条目，请合并或换一个名称。', i)
      seen.add(item.topic)
      for (const [field, name, min, max] of [
        ['applies', '适用范围', 1, 80],
        ['value', norm ? '要求值' : '实际值', 1, 100],
        ['text', '详细说明', 2, 240],
        ['source', '来源', 2, 300],
      ]) {
        if (item[field].length < min || item[field].length > max)
          return fail(field, name + '请填写 ' + min + ' 至 ' + max + ' 个字符。', i)
        if (unsafe.test(item[field]))
          return fail(field, name + '请用单行文本，移除链接、尖括号、敏感信息和绝对路径。', i)
      }
    }
    if (pinned > 30) return notify(explain(Error('too_many_defaults')))
    const version = baseline.trim()
    if (version.length < 2 || version.length > 120 || unsafe.test(version))
      return fail('baseline', '请填写 2 至 120 个字符的版本说明，移除链接或敏感信息。')
    const removed = saved.filter((x) => !seen.has(x.topic))
    const commit = () =>
      save('publish', { lib: tab, items: rows, baseline: version, base: old?.revision ?? 0 })
    if (removed.length)
      confirm('本次将移除 ' + removed.length + ' 个主题。确定发布？', '移除并发布', commit)
    else commit()
  }
  const status = (key) => (error?.field === key ? { validateStatus: 'error', help: error.message } : {})
  const field = (key, label, placeholder, maxLength) => {
    const Control = key === 'text' ? Input.TextArea : Input
    return (
      <Form.Item label={label} {...status(key)}>
        <Control
          aria-label={label}
          value={row[key]}
          placeholder={placeholder}
          maxLength={maxLength}
          onChange={(e) =>
            change({ [key]: e.target.value, ...(key === 'applies' && { autoScope: false }) })
          }
          {...(key === 'text' ? { rows: 2, showCount: true } : {})}
        />
      </Form.Item>
    )
  }
  return (
    <div className="knowledge-editor">
      <Heading desc={announcement}>
        <Tooltip title="支持 Markdown、HTML、TXT（每份最多 500 KB）与 JSON 快照。HTML 仅提取可见文字。">
          <Upload
            accept={acceptKnowledge}
            showUploadList={false}
            disabled={reading}
            beforeUpload={(file) => {
              append(file)
              return Upload.LIST_IGNORE
            }}
          >
            <Button loading={reading} icon={<UploadIcon size={15} />}>
              导入文件
            </Button>
          </Upload>
        </Tooltip>
        <Button disabled={reading} onClick={cancel}>
          取消
        </Button>
        <Button disabled={reading} type="primary" onClick={publish}>
          发布修订
        </Button>
      </Heading>
      <Form layout="vertical" disabled={reading} className="wsp-editor">
        <Flex align="center" gap={10} className="ke-index">
          <Select
            showSearch
            optionFilterProp="label"
            value={row ? index : undefined}
            aria-label="跳转条目"
            placeholder="暂无条目"
            style={{ flex: 1, minWidth: 140 }}
            onChange={go}
            options={items.map((r, i) => ({
              value: i,
              label:
                i +
                1 +
                ' · ' +
                (r.name || topicTitle(r.topic) || '新条目') +
                (r.value ? ' · ' + r.value : ''),
            }))}
          />
          <Text type="secondary">
            {items.length} 条{norm ? ' · 随任务提供 ' + pinned + '/30' : ''}
          </Text>
          <Button icon={<Plus size={15} />} onClick={add}>
            新增条目
          </Button>
          {row && (
            <Tooltip title="从本次草稿中删除">
              <Button
                aria-label="删除条目"
                type="text"
                danger
                icon={<Trash2 size={15} />}
                onClick={remove}
              />
            </Tooltip>
          )}
        </Flex>
        {row ? (
          <>
            <Row gutter={14}>
              <Col span={12}>
                <Form.Item label="主题名称" {...status('topic')}>
                  <AutoComplete
                    value={rowName}
                    onChange={(name) => rename(name)}
                    aria-label="主题名称"
                    placeholder="选择已有主题，或直接输入新名称"
                    maxLength={78}
                    filterOption={(query, option) => option.search.includes(query.trim().toLowerCase())}
                    options={suggestions.map((key) => ({
                      value: topicTitle(key),
                      disabled: used.has(key),
                      search: (topicTitle(key) + ' ' + key).toLowerCase(),
                      label: (
                        <Flex justify="space-between" align="center" gap={8}>
                          <Text ellipsis>{topicTitle(key)}</Text>
                          <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                            {used.has(key)
                              ? '已添加'
                              : peerMap.has(key)
                                ? titles[other]
                                : categories[key.split('.')[0]]}
                          </Text>
                        </Flex>
                      ),
                    }))}
                  />
                </Form.Item>
              </Col>
              <Col span={6}>
                {row.document ? (
                  <Form.Item label="归档分类">
                    <Select
                      aria-label="归档分类"
                      value={classify(row)}
                      onChange={(label) => {
                        const text = archiveText(row.text, label)
                        if (text.length > 240) return notify('请先缩短摘要，为分类标签预留空间。')
                        change({ text })
                      }}
                      options={archiveLabels.map((value) => ({ value, label: value }))}
                    />
                  </Form.Item>
                ) : (
                  <Form.Item label="分类">
                    <Select
                      aria-label="分类"
                      value={category}
                      disabled={reading || !editableCategory}
                      onChange={(value) => rename(rowName, value)}
                      options={Object.entries(categories).map(([value, label]) => ({ value, label }))}
                    />
                  </Form.Item>
                )}
              </Col>
              <Col span={6}>
                <Form.Item label={norm ? '约束程度' : '依据类型'}>
                  <Select
                    aria-label="类型"
                    value={row.level}
                    onChange={(level) => change({ level })}
                    options={Object.entries(levels[tab])
                      .filter(([key]) => key !== 'doc' || !!row.document)
                      .map(([value, label]) => ({ value, label }))}
                  />
                </Form.Item>
              </Col>
            </Row>
            {row.format && (
              <Form.Item
                label={
                  <Space>
                    <Text strong>文档正文</Text>
                    <Tag color="purple">{formats[row.format]}</Tag>
                    <Text type="secondary">{row.document.length.toLocaleString()} 字符</Text>
                  </Space>
                }
                extra="正文留在当前项目版本。Agent 检索时可匹配全文，仅返回下方摘要和来源。"
              >
                <Input.TextArea
                  className="ke-document"
                  rows={7}
                  value={row.document}
                  aria-label="文档正文"
                  spellCheck={false}
                  onChange={(e) => change({ document: e.target.value })}
                />
              </Form.Item>
            )}
            {peer && (
              <Flex className="ke-link" align="center" gap={8}>
                <Tag bordered={false} color="blue">
                  已关联{titles[other]}
                </Tag>
                <Tooltip title={peer.text + ' · ' + peer.source}>
                  <Text ellipsis>
                    {peer.applies} · {peer.value}
                  </Text>
                </Tooltip>
                {row.applies !== peer.applies && (
                  <Button
                    type="link"
                    size="small"
                    onClick={() => change({ applies: peer.applies, autoScope: true })}
                  >
                    沿用适用范围
                  </Button>
                )}
              </Flex>
            )}
            <Row gutter={14}>
              <Col span={12}>{field('applies', '适用范围', '例如 普通分页列表', 80)}</Col>
              <Col span={12}>
                {field(
                  'value',
                  norm ? '要求值' : '实际值',
                  norm ? '例如 20' : '填写已核实的结果，例如 30',
                  100,
                )}
              </Col>
            </Row>
            {field(
              'text',
              row.format ? '给 Agent 的摘要' : '详细说明',
              norm ? '写清使用条件、具体做法和例外。' : '说明当前行为和已核实的边界。',
              240,
            )}
            {field(
              'source',
              '来源',
              norm ? '例如 交互规范第 3 章' : '例如 src/list.ts 第 42 行，使用相对路径',
              300,
            )}
          </>
        ) : (
          empty('新增条目或导入文件。发布空草稿将清空当前资料库。')
        )}
        <Form.Item label="资料版本说明" className="ke-baseline" {...status('baseline')}>
          <Input
            aria-label="资料版本说明"
            maxLength={120}
            value={baseline}
            placeholder={norm ? '例如 交互规范 2026.12' : '例如 R1 开发分支 12 月核对结果'}
            onChange={(e) => {
              mark()
              setError(null)
              setBaseline(e.target.value)
            }}
          />
        </Form.Item>
      </Form>
    </div>
  )
}

export function HistoryPanel({ data }) {
  const rows = data.history.map(({ id, time, employeeNo, revision, record: r }) => ({
    time,
    actor: employeeNo,
    title: titles[id] + ' · 修订 ' + revision,
    text: [
      r.baseline,
      r.copiedFrom ? '复制自 ' + r.copiedFrom.version + ' 修订 ' + r.copiedFrom.revision : '',
      r.invalidated ? (r.invalidated.incomplete ? '变更清单不完整，暂停本分支引用' : '文件有改动，暂停相关引用') : '',
      r.invalidated?.repository,
      r.invalidated?.branch,
      r.capture?.repository,
      r.capture?.branch,
      r.capture?.commit,
      r.changed.map(topicTitle).join('、'),
      r.touched?.length ? '复核 ' + r.touched.map((x) => x.id).join('、') : '',
    ]
      .filter(Boolean)
      .join(' · '),
  }))
  for (const r of data.audit)
    rows.push({ time: r.at, actor: r.actor, title: titles[r.action] ?? '创建版本', text: r.detail })
  return (
    <>
      <Heading
        title={titles.history}
        desc={'显示本版本最近 24 次知识变更' + (data.manage ? '和本项目最近 16 次网页管理操作' : '') + '。'}
      />
      {!rows.length ? (
        empty('暂无变更记录。')
      ) : (
        <Timeline
          style={{ paddingTop: 10 }}
          items={rows
            .sort((a, b) => b.time.localeCompare(a.time))
            .map((r) => ({
              children: (
                <Flex vertical gap={4}>
                  <Text strong>{r.title}</Text>
                  <Text>{r.text}</Text>
                  <Text type="secondary">
                    {new Date(r.time).toLocaleString()} · {r.actor ?? '管理端'}
                  </Text>
                </Flex>
              ),
            }))}
        />
      )}
    </>
  )
}
