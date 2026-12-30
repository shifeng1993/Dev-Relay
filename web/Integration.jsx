import React, { useState } from 'react'
import { Alert, Button, Space, Table, Tag, Typography, Upload } from 'antd'
import { ReloadOutlined, FileSearchOutlined } from '@ant-design/icons'
import { checkHar } from '../tools/network-check.mjs'

const states = {
  await_contract: ['default', '等契约'],
  missing_schema: ['orange', '缺字段定义'],
  await_code: ['blue', '等后端提交'],
  recheck: ['orange', '版本需复核'],
  unverified: ['orange', '实现待核实'],
  conflict: ['red', '字段冲突'],
  check_path: ['orange', '调用路径待核实'],
  candidate: ['cyan', '可核对请求'],
  matched: ['green', '已观测字段一致'],
  ambiguous: ['orange', '来源不唯一'],
  unseen: ['default', '未观测'],
  skipped: ['default', '未核对'],
  mismatch: ['red', '字段不符'],
  http_error: ['red', '请求异常'],
  incomplete: ['orange', '证据不足'],
}
const flag = (key) => <Tag color={states[key][0]}>{states[key][1]}</Tag>
const reasons = { type: '类型不符', optional: '必填性不同', unknown: '未识别', missing: '缺少必填字段' }
const sources = {
  published: '正式契约',
  draft: '设计草稿',
  reuse: '沿用接口',
  detected: '静态识别',
  missing: '待补充',
}
function Issues({ items }) {
  return items?.map((item) => (
    <div key={item.field + item.issue}>
      {item.field} · {reasons[item.issue]}
    </div>
  ))
}
export function Integration({ report, refresh }) {
  const [seen, setSeen] = useState(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function read(file) {
    setError('')
    setSeen(null)
    setBusy(true)
    try {
      if (file.size > 16 * 1024 * 1024) throw Error()
      const result = checkHar(report, JSON.parse(await file.text()))
      const current = await refresh()
      if (current?.stamp === report.stamp) setSeen(result)
      else setError('联调依据已变化，请按当前版本重新核对。')
    } catch {
      setError('无法解析，请使用 16 MB 以内、最多 5000 条记录的 HAR 文件。')
    } finally {
      setBusy(false)
    }
    return Upload.LIST_IGNORE
  }
  const deployment = report.deployment
  const pending = deployment?.rows.filter((r) => r.state !== 'ready') ?? []
  const count = report.rows.filter((r) => r.state === 'candidate').length
  const observed = seen?.stamp === report.stamp
  const warning = error || (seen && !observed ? '版本已变化，请重新核对请求。' : '')
  return (
    <Space direction="vertical" style={{ width: '100%' }} size="middle">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <Typography.Text strong>
          {report.front} · {count} / {report.rows.length} 项可核对请求
        </Typography.Text>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={refresh} disabled={busy}>
            刷新
          </Button>
          {count > 0 && !pending.length && (
            <Upload accept=".har" beforeUpload={read} disabled={busy} maxCount={1} showUploadList={false}>
              <Button type="primary" icon={<FileSearchOutlined />} loading={busy}>
                本机核对 HAR
              </Button>
            </Upload>
          )}
        </Space>
      </div>
      {deployment && (
        <Alert
          showIcon
          type={deployment.ready ? 'success' : deployment.step === 'deployment_failed' ? 'error' : 'info'}
          message={
            deployment.environment +
            ' · ' +
            (deployment.ready
              ? '相关组件已部署'
              : pending
                  .map(
                    (r) =>
                      r.name +
                      ' ' +
                      {
                        pending: '待部署',
                        building: '构建中',
                        deploying: '部署中',
                        failed: '流水线失败或取消',
                        mismatch: '版本不符',
                        unverified: '待核对',
                      }[r.state],
                  )
                  .join('、'))
          }
        />
      )}
      {count > 0 && !pending.length && (
        <Typography.Text type="secondary">
          仅在浏览器读取 HAR，不上传文件。字段一致仍需核实部署版本和业务结果。
        </Typography.Text>
      )}
      {warning && <Alert type="warning" message={warning} />}
      <Table
        size="small"
        pagination={{ pageSize: 7, hideOnSinglePage: true }}
        scroll={{ x: 740 }}
        dataSource={report.rows.map((row, key) => ({ ...row, key }))}
        columns={[
          {
            title: '后端服务',
            render: (_, r) => (
              <>
                {r.service}
                <div>
                  <Typography.Text type="secondary">{r.commit?.slice(0, 8)}</Typography.Text>
                </div>
              </>
            ),
          },
          {
            title: '调用路径',
            render: (_, r) => (
              <>
                {r.method && (
                  <code>
                    {r.method} {r.clientPath || r.path}
                  </code>
                )}
                <div>
                  <Typography.Text type="secondary">
                    {sources[r.source]}
                    {r.via ? ' · ' + r.via + ' → ' + r.path : ''}
                  </Typography.Text>
                </div>
              </>
            ),
          },
          {
            title: '联调条件',
            render: (_, r) => (
              <>
                {flag(r.state)}
                <Issues items={r.issues} />
              </>
            ),
          },
          ...(observed
            ? [
                {
                  title: '请求核对',
                  render: (_, r) => {
                    const check = seen.rows[r.key]
                    return (
                      <>
                        {flag(check.state)}
                        {check.count > 0 && check.count + ' 次'}
                        <Issues items={check.issues} />
                      </>
                    )
                  },
                },
              ]
            : []),
        ]}
      />
      {report.changes.length > 0 && (
        <>
          <Typography.Text strong>与上次演示相比</Typography.Text>
          <Table
            size="small"
            pagination={{ pageSize: 5, hideOnSinglePage: true }}
            dataSource={report.changes.map((r, key) => ({ ...r, key }))}
            columns={[
              {
                title: '接口',
                render: (_, r) =>
                  [report.rows.find((x) => x.route === r.route)?.service, r.method, r.path].join(' '),
              },
              { title: '字段', dataIndex: 'field', render: (v) => v || '接口声明' },
              { title: '演示时', dataIndex: 'before', render: (v) => v || '未声明' },
              { title: '当前', dataIndex: 'after', render: (v) => v || '未声明' },
            ]}
          />
        </>
      )}
    </Space>
  )
}
