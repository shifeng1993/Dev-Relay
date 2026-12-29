import React, { useRef, useState } from 'react'
import {
  Alert,
  Avatar,
  Button,
  Card,
  Checkbox,
  Empty,
  Flex,
  Input,
  Space,
  Table,
  Segmented,
  Typography,
} from 'antd'
import { Network, Plus, Search, Users } from 'lucide-react'
import { RoleTags } from './RoleTags.jsx'
import './organization.css'

const { Text } = Typography
const roles = {
  pm: '项目经理',
  product: '产品经理',
  front: '前端',
  back: '后端',
  ui: 'UI',
  devtest: '研发自测',
}
const rights = {
  upload: ['上传文档', '添加项目资料，不修改已有内容'],
  norms: ['知识库文档', '编辑文档和项目规则，含上传'],
  implementation: ['代码资料', '编辑代码和接口说明，含上传'],
  capture: ['Agent 采集', '用 MCP 写入仓库采集结果'],
  version: ['项目版本', '创建版本'],
  routes: ['仓库与分支', '编辑仓库别名、分支和对应版本'],
  team: ['成员与授权', '调整成员及所有角色的权限'],
}
const roleKeys = Object.keys(roles)
const rightKeys = Object.keys(rights)
const staffIds = (roster) => [...new Set(roleKeys.flatMap((role) => roster[role] || []))]
const rolesOf = (roster, staff) => roleKeys.filter((role) => roster[role]?.includes(staff))

function Person({ id, user, assigned, highlight }) {
  const name = user?.name || '姓名未同步'
  return (
    <div className="org-person">
      <Flex align="center" gap={10}>
        <Avatar size={34}>{user?.name ? Array.from(name)[0] : <Users size={15} />}</Avatar>
        <Flex vertical className="org-details">
          <Text strong ellipsis={{ tooltip: name }}>
            {name}
          </Text>
          <Text type="secondary" ellipsis={{ tooltip: id }}>
            {id}
          </Text>
        </Flex>
      </Flex>
      <Text type="secondary" ellipsis={{ tooltip: user?.department }}>
        {user?.department || '部门未同步'}
      </Text>
      <RoleTags values={assigned} highlight={highlight} />
    </div>
  )
}

export function Members({ store, d, open }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const { config, people, rights: access } = store
  if (!access?.team || !config?.roster) {
    const { user } = d.account
    return (
      <Card title="我的项目身份">
        <Person id={user.staff} user={user} assigned={d.selection.project.roles} />
        <Text type="secondary">查看完整组织关系需要“成员与授权”权限。</Text>
      </Card>
    )
  }

  // Both sections and the role filters use the same deduplicated people.
  const q = query.trim().toLowerCase()
  const members = staffIds(config.roster)
    .filter((id) =>
      [id, people[id]?.name, people[id]?.department].some((v) => v?.toLowerCase().includes(q)),
    )
    .map((id) => ({ id, user: people[id], assigned: rolesOf(config.roster, id) }))
  const matches = members.filter((person) => filter === 'all' || person.assigned.includes(filter))
  const managers = matches.filter((person) => person.assigned.includes('pm'))
  const others = matches.filter((person) => !person.assigned.includes('pm'))
  const options = [
    { value: 'all', label: '全部 ' + members.length },
    ...roleKeys.map((role) => ({
      value: role,
      label: roles[role] + ' ' + members.filter((person) => person.assigned.includes(role)).length,
    })),
  ]
  function section(lead, rows) {
    return (
      <div className={lead ? 'org-group org-pm' : 'org-group'}>
        <Flex align="center" gap={7} className="org-label">
          {lead ? <Network size={16} aria-hidden /> : <Users size={16} aria-hidden />}
          <Text strong>{lead ? '项目经理' : '团队成员'}</Text>
        </Flex>
        {rows.map((person) => (
          <Person key={person.id} {...person} highlight={filter} />
        ))}
      </div>
    )
  }
  return (
    <Card
      className="org-card"
      title={q || filter !== 'all' ? '找到 ' + matches.length + ' 位成员' : members.length + ' 位成员'}
      extra={
        <Space wrap>
          <Input
            allowClear
            prefix={<Search size={15} />}
            placeholder="搜索姓名、工号或部门"
            aria-label="搜索成员"
            style={{ width: 220 }}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <Button type="primary" icon={<Users size={16} />} onClick={() => open('workspace', 'team')}>
            管理成员
          </Button>
        </Space>
      }
    >
      <Flex vertical gap={16}>
        <div className="org-filter">
          <Segmented aria-label="按角色筛选成员" value={filter} options={options} onChange={setFilter} />
        </div>
        {!matches.length ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={
              q ? '没有匹配的成员' : filter === 'all' ? '暂无项目成员' : roles[filter] + '暂未分配'
            }
          />
        ) : (
          <>
            {managers.length > 0 && section(true, managers)}
            {others.length > 0 && section(false, others)}
          </>
        )}
      </Flex>
    </Card>
  )
}

function EditorHeader({ description, children }) {
  return (
    <div className="wsp-heading">
      <Flex align="center" justify="space-between" gap={12}>
        <Text type="secondary">{description}</Text>
        <Space>{children}</Space>
      </Flex>
    </div>
  )
}

export function Team({ data, save, mark, confirm, notify }) {
  const { config, people } = data
  const original = staffIds(config.roster)
  const grantRoles = roleKeys.filter((role) => config.rules?.[role]?.team).map((role) => roles[role])
  const nextKey = useRef(1)
  const [rows, setRows] = useState(() =>
    original.length
      ? original.map((staff) => ({
          key: 'id-' + staff,
          staff,
          existing: true,
          assigned: rolesOf(config.roster, staff),
        }))
      : [{ key: 0, staff: '', assigned: [] }],
  )
  function update(next) {
    mark()
    setRows(next)
  }
  function patch(row, change) {
    update(rows.map((r) => (r === row ? { ...r, ...change } : r)))
  }
  function submit() {
    const roster = Object.fromEntries(roleKeys.map((role) => [role, []]))
    const seen = new Set()
    for (const [i, row] of rows.entries()) {
      const id = row.staff.trim()
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,62}$/.test(id))
        return notify('第 ' + (i + 1) + ' 行的工号无效，请检查工号并保留前导零。')
      if (seen.has(id)) return notify('工号 ' + id + ' 重复，请在同一行勾选多个角色。')
      if (!row.assigned.length) return notify('请为工号 ' + id + ' 选择至少一个角色。')
      seen.add(id)
      row.assigned.forEach((role) => roster[role].push(id))
    }
    const removed = original.filter((id) => !seen.has(id))
    const commit = () => save('team', { stamp: config.stamp, roster })
    if (removed.length)
      confirm('确认从本项目所有版本移除工号 ' + removed.join('、') + ' 的项目授权？', '确认移除', commit)
    else commit()
  }
  const columns = [
    {
      title: '工号 / 姓名',
      key: 'id',
      width: 200,
      render: (_, row) => {
        const person = people[row.staff]
        return row.existing ? (
          <Flex vertical>
            <Text strong>{row.staff}</Text>
            {person?.name && (
              <Text type="secondary">{[person.name, person.department].filter(Boolean).join(' · ')}</Text>
            )}
          </Flex>
        ) : (
          <Input
            autoFocus
            aria-label="成员工号"
            placeholder="工号"
            value={row.staff}
            onChange={(e) => patch(row, { staff: e.target.value })}
          />
        )
      },
    },
    ...roleKeys.map((role) => ({
      title: roles[role],
      key: role,
      align: 'center',
      render: (_, row) => (
        <Checkbox
          aria-label={roles[role]}
          checked={row.assigned.includes(role)}
          onChange={(e) =>
            patch(row, {
              assigned: e.target.checked ? [...row.assigned, role] : row.assigned.filter((k) => k !== role),
            })
          }
        />
      ),
    })),
    {
      title: '',
      key: 'remove',
      width: 62,
      render: (_, row) => (
        <Button size="small" type="text" danger onClick={() => update(rows.filter((r) => r !== row))}>
          移除
        </Button>
      ),
    },
  ]
  return (
    <>
      <EditorHeader description="所有版本共用成员，角色可多选。">
        <Button
          icon={<Plus size={15} />}
          onClick={() => update([{ key: nextKey.current++, staff: '', assigned: [] }, ...rows])}
        >
          添加成员
        </Button>
        <Button type="primary" onClick={submit}>
          保存成员
        </Button>
      </EditorHeader>
      {!!grantRoles.length && (
        <Alert
          style={{ marginBottom: 12 }}
          showIcon
          type="info"
          message={grantRoles.join('、') + '可管理项目成员，也可为其他角色授予权限。'}
        />
      )}
      <Table
        size="small"
        dataSource={rows}
        columns={columns}
        pagination={false}
        scroll={{ x: 750 }}
        locale={{ emptyText: '暂无成员' }}
      />
      <Typography.Paragraph type="secondary" style={{ marginTop: 16 }}>
        姓名和部门在首次登录后同步。
      </Typography.Paragraph>
    </>
  )
}

export function Permissions({ data, save, mark, confirm, notify }) {
  const { config } = data
  const { rules: current, roster, managers = [], writers = [] } = config
  const [rules, setRules] = useState(() =>
    Object.fromEntries(
      roleKeys.map((role) => [
        role,
        Object.fromEntries(rightKeys.map((right) => [right, current?.[role]?.[right] === true])),
      ]),
    ),
  )
  const migration = managers.length > 0 || writers.length > 0
  const changed = roleKeys.some((role) =>
    rightKeys.some((right) => rules[role][right] !== current?.[role]?.[right]),
  )
  const roleChanges = roleKeys.filter((role) => rules[role].team && !current?.[role]?.team)
  const legacy = [
    managers.length ? '管理授权 · ' + managers.join('、') : '',
    writers.length ? '采集授权 · ' + writers.join('、') : '',
  ].filter(Boolean)
  const legacyLost = (ids, right) =>
    ids.filter((id) => !rolesOf(roster, id).some((role) => rules[role][right]))
  const lostCapture = legacyLost(writers, 'capture')
  const lostManagement = legacyLost(managers, 'team')
  function submit() {
    if (!current) return notify('无法读取角色权限，请刷新后重试。')
    const commit = () => save('permissions', { rules, stamp: config.stamp })
    if (migration || roleChanges.length)
      confirm(
        <Flex vertical gap={8} className="org-confirm">
          <Text strong>{migration ? '保存并清除旧的个人授权？' : '确认授予成员与授权权限？'}</Text>
          {migration && <Text>清除后按角色计算权限，所有项目版本同时生效。</Text>}
          {!!lostManagement.length && (
            <Text type="danger">角色未授予“成员与授权”的原管理员工号 · {lostManagement.join('、')}</Text>
          )}
          {!!lostCapture.length && (
            <Text type="danger">角色未授予采集权限的原采集人工号 · {lostCapture.join('、')}</Text>
          )}
          {!!roleChanges.length && (
            <Text>{roleChanges.map((r) => roles[r]).join('、')}可调整成员和授予其他权限。</Text>
          )}
        </Flex>,
        migration ? '清除旧授权并保存' : '确认授权',
        commit,
      )
    else commit()
  }
  const columns = [
    {
      title: '功能',
      key: 'feature',
      width: 292,
      render: (_, r) => (
        <Flex vertical>
          <Text strong>{rights[r.key][0]}</Text>
          <Text type="secondary" style={{ fontSize: 12 }}>
            {rights[r.key][1]}
          </Text>
        </Flex>
      ),
    },
    ...roleKeys.map((role) => ({
      title: roles[role],
      key: role,
      align: 'center',
      render: (_, r) => {
        const inherited = r.key === 'upload' && (rules[role].norms || rules[role].implementation)
        const enabled = rules[role][r.key] || inherited
        const label =
          r.key === 'upload'
            ? enabled
              ? '可上传'
              : '未授权'
            : ['norms', 'implementation'].includes(r.key)
              ? enabled
                ? '可写'
                : '只读'
              : enabled
                ? '已授权'
                : '未授权'
        return (
          <Checkbox
            aria-label={roles[role] + ' · ' + rights[r.key][0] + ' · 写入'}
            disabled={inherited}
            title={inherited ? '已包含在文档编辑权限中' : undefined}
            checked={enabled}
            onChange={(e) => {
              mark()
              setRules({ ...rules, [role]: { ...rules[role], [r.key]: e.target.checked } })
            }}
          >
            {label}
          </Checkbox>
        )
      },
    })),
  ]
  return (
    <>
      <EditorHeader description="成员默认可读。兼岗权限合并，所有版本共用。">
        <Button type="primary" onClick={submit} disabled={!migration && !changed}>
          保存权限
        </Button>
      </EditorHeader>
      <Flex vertical gap={14}>
        <Alert
          type="warning"
          showIcon
          message="“成员与授权”允许管理成员、修改角色权限，也可授予其他权限。请仅分配给可信成员。"
        />
        {migration && (
          <Alert
            type="warning"
            showIcon
            message="此项目有旧的个人授权。保存角色权限将清除这些授权，请先检查下方配置。"
            description={
              <div>
                {legacy.map((line) => (
                  <div key={line}>{line}</div>
                ))}
              </div>
            }
          />
        )}
        <Table
          size="small"
          columns={columns}
          dataSource={rightKeys.map((key) => ({ key }))}
          pagination={false}
          scroll={{ x: 935 }}
        />
        <Text type="secondary">产品经理可发起澄清，所有成员可标注和讨论。</Text>
      </Flex>
    </>
  )
}
