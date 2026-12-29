import React, { useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { Avatar, Button, Collapse, ConfigProvider, Flex, Modal, Popover, Typography } from 'antd'
import zhCN from 'antd/es/locale/zh_CN'
import { GitBranch, RefreshCw } from 'lucide-react'
import { RoleTags } from './RoleTags.jsx'

// The original walkthrough is also embedded on stand-alone authenticated pages.
// A native full-screen dialog sits above body portals, so dialogs belong to the active layer.
function Decision({ host, text, finish }) {
  const [open, setOpen] = useState(true)
  const result = useRef(false)
  const discard = text.startsWith('放弃')
  const commit = text.includes('保存为')
  const title = discard
    ? '放弃未保存的修改？'
    : commit
      ? '保存新版原型？'
      : text.startsWith('结束')
        ? '结束走查？'
        : '确认操作'
  const ok = discard ? '放弃修改' : commit ? '确认保存' : text.startsWith('结束') ? '结束走查' : '确定'
  function close(value) {
    result.current = value
    setOpen(false)
  }
  return (
    <Modal
      open={open}
      centered
      title={title}
      wrapClassName="patrol-decision"
      getContainer={host}
      maskClosable={false}
      onCancel={() => close(false)}
      footer={
        <Flex gap={8} justify="end">
          <Button autoFocus onClick={() => close(false)}>
            {discard ? '继续编辑' : '取消'}
          </Button>
          <Button type="primary" danger={discard} onClick={() => close(true)}>
            {ok}
          </Button>
        </Flex>
      }
      afterClose={() => finish(result.current)}
    >
      {discard ? '当前修改尚未提交，放弃后无法找回。' : text}
    </Modal>
  )
}
function Identity({ who }) {
  return (
    <Popover
      trigger="click"
      placement="bottomRight"
      title={who.name}
      content={
        <Flex gap={8} vertical>
          <Typography.Text>
            {who.department || '目录未提供部门'} {who.staff}
          </Typography.Text>
          <RoleTags values={who.roles ?? []} />
          <Typography.Text type="secondary">跨项目走查请另开窗口。</Typography.Text>
          <Button href="/" target="_blank" rel="noopener">
            在新窗口查看我的项目
          </Button>
        </Flex>
      }
    >
      <Button type="text" className="person" style={{ height: 'auto' }} aria-label="我的账号">
        <Avatar size={30}>{Array.from(who.name)[0]}</Avatar>
        <span>
          {who.name}
          <small>{who.department || '未同步部门'}</small>
        </span>
      </Button>
    </Popover>
  )
}
function Photo({ v, label, url }) {
  const [open, setOpen] = useState(false)
  const [point, setPoint] = useState('')
  return (
    <>
      <Button
        type="text"
        style={{ width: '100%', height: 'auto', padding: 0 }}
        onClick={() => {
          setPoint('')
          setOpen(true)
        }}
      >
        <img src={url} alt={v.caption} />
      </Button>
      <Modal
        centered
        open={open}
        width="min(90vw,1200px)"
        title={label}
        footer={null}
        onCancel={() => setOpen(false)}
      >
        <img
          style={{
            display: 'block',
            maxWidth: '100%',
            maxHeight: '70vh',
            margin: '0 auto 12px',
            cursor: 'crosshair',
          }}
          src={url}
          alt={v.caption}
          onClick={(e) => {
            const box = e.currentTarget.getBoundingClientRect()
            setPoint(
              [(e.clientX - box.left) / box.width, (e.clientY - box.top) / box.height]
                .map((t) => Math.round(t * 100) + '%')
                .join('，'),
            )
          }}
        />
        <Typography.Text type="secondary">
          {point ? '距左、距上分别为 ' + point + '。可在原会话引用此位置。' : '点击图片获取坐标。'}
        </Typography.Text>
      </Modal>
    </>
  )
}
function Changes({ doc, Panel }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button icon={<GitBranch size={16} />} className="impact-trigger" onClick={() => setOpen(true)}>
        变更影响
      </Button>
      {open && <Panel doc={doc} close={() => setOpen(false)} />}
    </>
  )
}
export function portalControls(theme, Panel) {
  const roots = new Map()
  const observer = new MutationObserver((records) => {
    if (!records.some((r) => r.removedNodes.length)) return
    for (const [host, item] of roots)
      if (!host.isConnected) {
        roots.delete(host)
        item.root.unmount()
        item.cancel?.()
      }
  })
  observer.observe(document.documentElement, { childList: true, subtree: true })
  function render(host, control, cancel) {
    if (!roots.has(host)) roots.set(host, { root: createRoot(host), cancel })
    roots.get(host).root.render(
      <ConfigProvider theme={theme} locale={zhCN} button={{ autoInsertSpace: false }}>
        {control}
      </ConfigProvider>,
    )
  }
  const decisions = new WeakMap()
  function ask(text, host = document.body) {
    host = host || document.body
    if (decisions.has(host) || !host.isConnected) return Promise.resolve(false)
    return new Promise((resolve) => {
      const slot = document.createElement('div')
      host.append(slot)
      const cancel = (e) => {
        e.preventDefault()
        e.stopImmediatePropagation()
        finish(false)
      }
      const stop = (e) => e.stopPropagation()
      function finish(value) {
        if (decisions.get(host) !== slot) return
        decisions.delete(host)
        host.removeEventListener('cancel', cancel, true)
        host.removeEventListener('keydown', stop)
        slot.remove()
        resolve(value)
      }
      decisions.set(host, slot)
      host.addEventListener('cancel', cancel, true)
      host.addEventListener('keydown', stop)
      render(slot, <Decision host={slot} text={text} finish={finish} />, () => finish(false))
    })
  }
  return {
    ask,
    identity: (host, who) => render(host, <Identity who={who} />),
    photo: (host, v, label, url) => render(host, <Photo v={v} label={label} url={url} />),
    changes: (host, doc) => render(host, <Changes doc={doc} Panel={Panel} />),
    reload: (host, loading, refresh) =>
      render(
        host,
        <Button loading={loading} icon={<RefreshCw size={14} />} onClick={refresh}>
          立即检查
        </Button>,
      ),
    button: (host, title, run) =>
      render(
        host,
        <Button size="small" onClick={run}>
          {title}
        </Button>,
      ),
    fold(host, title, open) {
      const body = document.createElement('div')
      host.open = open
      render(
        host,
        <Collapse
          ghost
          defaultActiveKey={open ? ['content'] : []}
          onChange={(keys) => (host.open = keys.length > 0)}
          items={[
            {
              key: 'content',
              label: title,
              forceRender: true,
              children: <div ref={(node) => node && node.append(body)} />,
            },
          ]}
        />,
      )
      return body
    },
  }
}
