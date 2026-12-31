import React, { useState, useEffect, useRef } from 'react'
import {
  App,
  Card,
  Button,
  Empty,
  Flex,
  Table,
  Drawer,
  Dropdown,
  Modal,
  Upload,
  Typography,
  Input,
  Space,
  Select,
  Tag,
  Alert,
  Divider,
  Result,
} from 'antd'
import { UploadOutlined, DownloadOutlined, ReloadOutlined } from '@ant-design/icons'
import { saveDocument, technicalExport } from './documentExport.js'
import { readTemplate } from './technicalTemplate.js'

const { Text } = Typography
const statuses = { draft: '设计草稿', published: '契约已发布', implementing: '实现中', reported: '已回填' }
const decisions = { comment: '建议', agree: '认可', change: '需要调整' }
const sections = {
  goal: '目标',
  scope: '范围',
  context: '现状',
  flow: '协作',
  solution: '方案',
  interfaces: '接口',
  storage: '存储',
  risk: '风险',
  tests: '自测',
  evidence: '实现',
}
const format = (s) => new Date(s).toLocaleString('zh-CN', { hour12: false })
const pre = {
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  background: '#f7f8fc',
  padding: 20,
  borderRadius: 10,
  lineHeight: 1.85,
  fontFamily: 'inherit',
}
export function Technical({ selection, a, boards }) {
  const { message } = App.useApp()
  const [state, set] = useState(null),
    [failed, fail] = useState(false),
    [busy, loading] = useState(false)
  const [modal, show] = useState(false),
    [draft, edit] = useState(null),
    [current, open] = useState(null)
  const [history, inspect] = useState(null),
    [note, write] = useState(''),
    [decision, vote] = useState('comment')
  const [query, search] = useState('')
  const request = useRef(0)
  const api = (op, args = {}) =>
    a.workspaceApi(op, {
      projectNo: selection.project.projectNo,
      projectVersion: selection.version.id,
      ...args,
    })
  async function reload() {
    loading(true)
    try {
      set(await api('technical'))
      fail(false)
    } catch {
      fail(true)
    } finally {
      loading(false)
    }
  }
  useEffect(() => {
    reload()
  }, [])
  async function submit(op, args) {
    loading(true)
    try {
      await api(op, args)
      message.success(op === 'tech_review' ? '已提交评审意见' : '已更新项目模板')
      show(false)
      edit(null)
      write('')
      vote('comment')
      await reload()
    } catch (e) {
      message.error(
        /stale_technical/.test(e.message)
          ? '版本已变化，请刷新后再核对。'
          : '保存失败，请检查权限、格式和敏感内容。',
      )
    } finally {
      loading(false)
    }
  }
  async function selectVersion(revision) {
    const n = ++request.current
    if (revision === latest.revision) return inspect(null)
    try {
      const v = await api('tech_version', { plan: latest.plan, route: latest.route, revision })
      if (n === request.current) inspect(v)
    } catch {
      message.error('暂时无法读取该版本')
    }
  }
  if (failed)
    return <Result status="warning" title="无法读取接口设计" extra={<Button onClick={reload}>重试</Button>} />
  if (!state) return <Card loading />
  const latest = state.documents.find((d) => d.plan === current?.plan && d.route === current?.route)
  const doc = history || latest
  const changes = history && Object.keys(sections).filter((k) => doc.sections[k] !== latest?.sections[k])
  return (
    <Card>
      <Flex justify="space-between" gap={12} wrap align="center" style={{ marginBottom: 20 }}>
        <Input.Search
          allowClear
          style={{ width: 300 }}
          placeholder="搜索需求或服务"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <Space wrap>
          <Text type="secondary">{state.template.name}</Text>
          {state.canImport && (
            <Button icon={<UploadOutlined />} onClick={() => show(true)}>
              导入模板
            </Button>
          )}
          <Button icon={<ReloadOutlined />} loading={busy} onClick={reload}>
            刷新
          </Button>
        </Space>
      </Flex>
      <Table
        size="middle"
        loading={busy}
        dataSource={state.documents.filter((d) =>
          (d.id + d.title + d.service).toLowerCase().includes(query.trim().toLowerCase()),
        )}
        rowKey={(d) => d.plan + d.route}
        pagination={{ hideOnSinglePage: true, pageSize: 12 }}
        locale={{
          emptyText: (
            <Empty description={query ? '未找到匹配的设计' : '安排后端开发任务后，将按服务生成设计文档'} />
          ),
        }}
        columns={[
          {
            title: '需求',
            render: (_, d) => (
              <>
                <Text type="secondary">{d.id}　</Text>
                {!d.archived && boards.some((board) => board.id === d.id) ? (
                  <Button
                    type="link"
                    className="pa-chapter-link"
                    aria-label={'打开开发手册 ' + d.id}
                    onClick={() => a.go('development', d.id)}
                  >
                    {d.title}
                  </Button>
                ) : (
                  d.title
                )}
              </>
            ),
          },
          { title: '服务', dataIndex: 'service' },
          {
            title: '状态',
            render: (_, d) => (
              <Tag color={d.archived ? 'default' : d.status === 'draft' ? 'gold' : 'blue'}>
                {d.archived ? '已归档' : statuses[d.status]}
              </Tag>
            ),
          },
          { title: '修订', render: (_, d) => 'v' + d.revision },
          { title: '更新时间', render: (_, d) => format(d.at) },
          {
            title: '',
            render: (_, d) => (
              <Button
                type="link"
                onClick={() => {
                  open(d)
                  inspect(null)
                  write('')
                  vote('comment')
                }}
              >
                查看设计
              </Button>
            ),
          },
        ]}
      />
      <Modal
        title="项目设计模板"
        open={modal}
        confirmLoading={busy}
        okText={draft?.text === '' ? '恢复内置模板' : '保存模板'}
        okButtonProps={{ disabled: !draft }}
        onCancel={() => {
          show(false)
          edit(null)
        }}
        onOk={() => submit('tech_template', { ...draft, base: state.template.revision })}
      >
        <Upload.Dragger
          accept=".md,.markdown,.txt,.docx"
          maxCount={1}
          showUploadList={false}
          disabled={busy}
          beforeUpload={async (file) => {
            edit(null)
            try {
              edit(await readTemplate(file))
            } catch {
              message.error('无法读取模板，请使用不超过 5 MB、正文 32000 字以内的文件。')
            }
            return Upload.LIST_IGNORE
          }}
        >
          <UploadOutlined style={{ fontSize: 26, color: '#6556db' }} />
          <p>{draft?.name || '点击或拖入 Markdown、TXT、Word (.docx)'}</p>
          <Text type="secondary">按章节标题匹配内容。Word 仅提取正文和标题。</Text>
        </Upload.Dragger>
        {draft?.text && <pre style={{ ...pre, maxHeight: 270, overflow: 'auto' }}>{draft.text}</pre>}
        <Flex justify="space-between" align="center" style={{ marginTop: 14 }}>
          <Text type="secondary">用于本项目之后新建的设计文档</Text>
          {!!state.template.revision && (
            <Button type="link" onClick={() => edit({ name: '内置模板', text: '' })}>
              恢复内置模板
            </Button>
          )}
        </Flex>
      </Modal>
      <Drawer
        width={780}
        title={doc?.service + ' · 接口设计'}
        open={!!latest}
        onClose={() => {
          request.current++
          open(null)
          inspect(null)
        }}
        extra={
          latest &&
          doc && (
            <Space>
              <Select
                value={doc.revision}
                style={{ width: 130 }}
                onChange={selectVersion}
                options={Array.from({ length: latest.revision }, (_, i) => ({
                  label: '版本 v' + (latest.revision - i),
                  value: latest.revision - i,
                }))}
              />
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    { key: 'md', label: 'Markdown (.md)' },
                    { key: 'html', label: '离线网页 (.html)' },
                  ],
                  onClick: ({ key }) => saveDocument(technicalExport(doc, key), key),
                }}
              >
                <Button icon={<DownloadOutlined />}>下载</Button>
              </Dropdown>
            </Space>
          )
        }
      >
        {latest && doc && (
          <>
            <Space wrap>
              <Tag>{statuses[doc.status]}</Tag>
              <Text type="secondary">
                {doc.template} · {doc.author} · {format(doc.at)}
              </Text>
            </Space>
            {history && (
              <Alert
                style={{ marginTop: 12 }}
                message={'与最新版相比，变化章节为 ' + (changes.map((k) => sections[k]).join('、') || '无')}
              />
            )}
            <pre style={pre}>{doc.markdown}</pre>
            <Divider orientation="left">本版评审</Divider>
            {doc.reviews.map((v, i) => (
              <p key={i}>
                <Tag>{decisions[v.decision]}</Tag>
                {v.author} · {v.note}
              </p>
            ))}
            {!doc.reviews.length && (
              <p>
                <Text type="secondary">暂无评审意见</Text>
              </p>
            )}
            {!history && !latest.archived && state.canReview && (
              <>
                <Input.TextArea
                  rows={3}
                  value={note}
                  onChange={(e) => write(e.target.value)}
                  maxLength={360}
                  placeholder="记录技术建议或需调整的细节"
                />
                <Flex justify="space-between" style={{ marginTop: 12 }}>
                  <Select
                    value={decision}
                    onChange={vote}
                    options={Object.entries(decisions).map(([value, label]) => ({ value, label }))}
                  />
                  <Button
                    type="primary"
                    disabled={note.trim().length < 2}
                    loading={busy}
                    onClick={() =>
                      submit('tech_review', {
                        decision,
                        note,
                        plan: doc.plan,
                        route: doc.route,
                        revision: doc.revision,
                      })
                    }
                  >
                    提交意见
                  </Button>
                </Flex>
              </>
            )}
          </>
        )}
      </Drawer>
    </Card>
  )
}
