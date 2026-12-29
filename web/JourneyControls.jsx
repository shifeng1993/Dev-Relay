import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Button, Checkbox, ConfigProvider, Input, Select, Slider, Table, Tag } from 'antd'
import { Download } from 'lucide-react'
import './journey-controls.css'

const levels = new Map([
  ['严重', 'critical'],
  ['警告', 'alert'],
  ['提示', 'info'],
  ['正常', 'normal'],
])
const theme = { token: { colorPrimary: '#5746e8', fontFamily: 'inherit', borderRadius: 8, fontSize: 14 } }
const popup = (node) => node?.closest('dialog') || document.body
const immediate = { disabled: true }

function Rows({ pg, visible, order, selected, change, card }) {
  const all = visible.length > 0 && visible.every(({ i }) => selected.has(i))
  const marked = visible.some(({ i }) => selected.has(i))
  const columns = [
    {
      key: 'select',
      title: (
        <Checkbox
          aria-label="全选当前结果"
          checked={all}
          indeterminate={!all && marked}
          disabled={!visible.length}
          onChange={(e) =>
            change(
              visible.map(({ i }) => i),
              e.target.checked,
            )
          }
        />
      ),
      render: (_, { i, r }) => (
        <Checkbox
          aria-label={'选择 ' + r[0]}
          checked={selected.has(i)}
          onChange={(e) => change([i], e.target.checked)}
        />
      ),
    },
    ...order.map((j) => ({
      key: 'field-' + j,
      title: pg.fields[j],
      onHeaderCell: () => ({ 'data-mark': pg.fields[j], 'data-spot': 'field-' + j }),
      onCell: ({ i }) => ({ 'data-mark': pg.fields[j], 'data-spot': 'cell-' + i + '-' + j }),
      render: (_, { r }) =>
        levels.has(r[j]) ? (
          <Tag bordered={false} className={'level ' + levels.get(r[j])}>
            {r[j]}
          </Tag>
        ) : (
          r[j]
        ),
    })),
  ]
  return (
    <Table
      className="jc-table"
      rowKey="i"
      columns={columns}
      dataSource={visible}
      onRow={() => ({ 'data-component': card })}
      pagination={false}
      showSorterTooltip={false}
      locale={{ emptyText: '没有匹配的记录，请修改搜索条件。' }}
    />
  )
}

function VoiceRow({ item, roles, infer, index }) {
  const { name, title, part } = item
  const [value, setValue] = useState(part.text)
  const [role, setRole] = useState(part.to)
  const active = !!value.trim()
  return (
    <div className={'split-row' + (active ? '' : ' unmatched')}>
      <strong title={title}>
        #{index + 1}　{name}
      </strong>
      <Select
        size="small"
        aria-label={'第 ' + (index + 1) + ' 处分工'}
        disabled={!active}
        value={active ? role : 'auto'}
        options={[{ value: 'auto', label: infer(value.trim()) }, ...roles]}
        onChange={(v) => {
          part.to = v
          setRole(v)
        }}
      />
      <Input.TextArea
        aria-label={'第 ' + (index + 1) + ' 处意见'}
        autoSize={{ minRows: 1, maxRows: 4 }}
        placeholder="未对应到原话，留给产品核对"
        value={value}
        onChange={(e) => {
          part.text = e.target.value.trim()
          setValue(e.target.value)
        }}
      />
    </div>
  )
}

function VoiceSplit({ items, roles, infer, divide, toggle }) {
  return (
    <>
      <div className="split-toggle">
        <Checkbox checked={divide} onChange={(e) => toggle(e.target.checked)}>
          <strong>拆成 {items.length} 个澄清点</strong>
        </Checkbox>
        <small>{divide ? '独立推进' : '仅发讨论'}</small>
      </div>
      {divide &&
        (items.length > 120 ? (
          <small>点数超出原型容量，可取消拆分并保留原讲解。</small>
        ) : (
          <>
            <div className="split-list">
              {items.map((item, i) => (
                <VoiceRow key={i} item={item} index={i} roles={roles} infer={infer} />
              ))}
            </div>
            <small>可改分工和单条意见。修改上方讲解会重新拆分。</small>
          </>
        ))}
    </>
  )
}

// The walk, editor and replay all use the same page renderer. Commit each group
// synchronously so a frame's capture, hit tests and playback see its final DOM.
export function journeyControls(host) {
  const roots = new Map()
  let disposed = false
  const sweep = new MutationObserver((changes) => {
    if (!changes.some((change) => change.removedNodes.length)) return
    for (const [slot, root] of roots)
      if (!host.contains(slot)) {
        roots.delete(slot)
        root.unmount()
      }
  })
  sweep.observe(host, { childList: true, subtree: true })
  function render(slot, content) {
    if (disposed) return
    let root = roots.get(slot)
    if (!root) {
      root = createRoot(slot)
      roots.set(slot, root)
    }
    flushSync(() =>
      root.render(
        <ConfigProvider
          getPopupContainer={popup}
          button={{ autoInsertSpace: false }}
          wave={immediate}
          theme={theme}
        >
          {content}
        </ConfigProvider>,
      ),
    )
  }
  function mount(parent, content, query) {
    const slot = document.createElement('span')
    slot.className = 'jc-slot'
    parent.append(slot)
    render(slot, content)
    return slot.querySelector(query)
  }
  return {
    button(parent, label, run, cls) {
      const type =
        cls === 'j-primary' || cls === 'j-new' ? 'primary' : cls === 'j-clear' ? 'link' : 'default'
      return mount(
        parent,
        <Button type={type} className={cls + ' jc-button'} onClick={run}>
          {label}
        </Button>,
        'button',
      )
    },
    answer(parent, props) {
      return mount(parent, <Input.TextArea className="j-answer" {...props} />, 'textarea')
    },
    search(parent, value) {
      return mount(
        parent,
        <Input defaultValue={value} type="search" placeholder="搜索列表" aria-label="搜索列表" />,
        'input',
      )
    },
    rows(slot, props) {
      render(slot, <Rows {...props} />)
    },
    fields(slot, inputs, values, change) {
      render(
        slot,
        inputs.map((f, i) => (
          <label key={i} data-mark={f.label} data-spot={'input-' + i}>
            {f.label + (f.required ? ' *' : '')}
            {f.options ? (
              <Select
                defaultValue={values.get(f.label)}
                aria-label={f.label}
                options={f.options.map((v) => ({ label: v, value: v }))}
                onChange={(value) => change(f, value)}
              />
            ) : (
              <Input
                defaultValue={values.get(f.label)}
                aria-label={f.label}
                maxLength={80}
                onChange={(e) => change(f, e.target.value)}
              />
            )}
          </label>
        )),
      )
    },
    actions(slot, actions, run) {
      render(
        slot,
        actions.map((a, i) => (
          <Button
            key={i}
            className={a.primary ? 'j-primary' : 'j-light'}
            type={a.primary ? 'primary' : 'default'}
            data-mark={a.label}
            data-spot={'action-' + i}
            hidden={a.hidden}
            disabled={a.disabled}
            onClick={() => run(i)}
            icon={/导出|下载/.test(a.label) ? <Download size={15} /> : undefined}
          >
            {a.label}
          </Button>
        )),
      )
    },
    voiceSplit(slot, props) {
      render(slot, <VoiceSplit {...props} />)
    },
    playback(slot, { steps, seek, toggle, speed }) {
      return (pos, playing, rate) =>
        render(
          slot,
          <>
            <Button type="primary" className="j-primary" onClick={toggle}>
              {playing ? '暂停' : pos === steps - 1 ? '重播' : '播放'}
            </Button>
            <Select
              aria-label="播放速度"
              value={rate}
              options={[1, 2, 4].map((v) => ({ label: v + '×', value: v }))}
              onChange={speed}
            />
            <Button onClick={() => seek(pos - 1)} disabled={!pos}>
              上一步
            </Button>
            <Slider
              ariaLabelForHandle="操作进度"
              tooltip={{ formatter: (n) => n + 1 + ' / ' + steps }}
              min={0}
              max={steps - 1}
              value={pos}
              onChange={seek}
            />
            <Button onClick={() => seek(pos + 1)} disabled={pos === steps - 1}>
              下一步
            </Button>
            <small>
              {pos + 1} / {steps}
            </small>
          </>,
        )
    },
    dispose() {
      disposed = true
      sweep.disconnect()
      for (const root of roots.values()) root.unmount()
      roots.clear()
    },
  }
}
