import { Integration } from './Integration.jsx'
import React, { useState, useEffect, useRef } from 'react'
import { Alert, Button, ConfigProvider, Input, Modal, Select, Spin, Table, Tag, Tabs } from 'antd'
import { css, initial, view } from '../tools/showcase-view.mjs'
const ui = {
  h: React.createElement,
  button: (text, onClick, primary) => (
    <Button key={text} type={primary ? 'primary' : 'default'} onClick={onClick}>
      {text}
    </Button>
  ),
  tag: (text) => <Tag color="purple">{text}</Tag>,
  input: (label, value, onChange) => (
    <Input
      allowClear
      aria-label={label}
      placeholder={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
  select: (label, value, options, onChange) => (
    <Select
      aria-label={label}
      value={value || undefined}
      placeholder={label}
      style={{ minWidth: 140, maxWidth: 320 }}
      options={options.map((v) => (typeof v === 'string' ? { label: v, value: v } : v))}
      onChange={onChange}
    />
  ),
  table: (cols, data, show) => (
    <Table
      size="middle"
      scroll={{ x: 'max-content' }}
      pagination={false}
      dataSource={data.map((row, key) => ({ row, key }))}
      columns={[
        ...cols.map((title, i) => ({ title, key: i, render: (_, v) => v.row[i] })),
        {
          title: '操作',
          render: (_, v) => (
            <Button type="link" onClick={() => show(v.row)}>
              详情
            </Button>
          ),
        },
      ]}
    />
  ),
}
function Screen({ demo }) {
  const [state, set] = useState(() => initial(demo))
  const kit = demo.screens[state.index].kit
  return (
    <ConfigProvider
      theme={{ token: { colorPrimary: kit?.primary || '#5146c8', borderRadius: kit?.radius ?? 8 } }}
    >
      <style>{css}</style>
      {view(demo, state, set, ui)}
    </ConfigProvider>
  )
}
export function Showcase({ a, selection, id, close }) {
  const request = useRef(0)
  const [demos, set] = useState(),
    [index, change] = useState(0)
  async function refresh() {
    const token = ++request.current
    try {
      const out = await a.workspaceApi('showcase', {
        projectNo: selection.project.projectNo,
        projectVersion: selection.version.id,
        id,
      })
      if (request.current !== token) return
      set(out.demos)
      if (index >= out.demos.length) change(0)
      return out.demos[index]?.integration
    } catch {
      if (request.current === token) set([])
    }
  }
  useEffect(() => {
    set(undefined)
    change(0)
    refresh()
    return () => {
      request.current++
    }
  }, [id, selection.project.projectNo, selection.version.id])
  const demo = demos?.[index],
    report = demo?.integration
  const screen = demo && <Screen key={demo.stamp} demo={demo} />
  return (
    <Modal title="前端演示" open footer={null} onCancel={close} width="min(1150px,94vw)" centered>
      {!demos ? (
        <Spin />
      ) : !demos.length ? (
        <Alert type="warning" message="需求或设计已变化，请刷新后核对开发计划。" />
      ) : (
        <>
          {demos.length > 1 && (
            <Select
              aria-label="前端工程"
              style={{ width: 250, marginBottom: 12 }}
              value={index}
              options={demos.map((d, value) => ({ label: d.name, value }))}
              onChange={change}
            />
          )}
          {report && (report.rows.length || report.changes.length) ? (
            <Tabs
              key={report.key}
              onChange={(key) => {
                if (key === 'integration') refresh()
              }}
              items={[
                { key: 'demo', label: '模拟演示', children: screen },
                {
                  key: 'integration',
                  label: '接口联调',
                  children: <Integration report={report} refresh={refresh} />,
                },
              ]}
            />
          ) : (
            screen
          )}
        </>
      )}
    </Modal>
  )
}
