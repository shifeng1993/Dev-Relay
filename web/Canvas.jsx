import { setupWorkspace } from './canvas-agent.mjs'
import { AgentSide, Edges, BoardStage, StageTools } from './BoardStage.jsx'
import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { createPortal, flushSync } from 'react-dom'
import { Button, Checkbox, ConfigProvider, Input, Popover, Segmented, Select, Tooltip } from 'antd'
import {
  ChevronDown,
  Ellipsis,
  Files,
  Focus,
  Keyboard,
  Layers,
  MessageSquare,
  Mic,
  Minus,
  Monitor,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Send,
  SlidersHorizontal,
  Smartphone,
  SquareMousePointer,
  Table2,
  TextCursorInput,
  Type,
  X,
} from 'lucide-react'

const theme = {
  token: {
    colorPrimary: '#5746e8',
    colorText: '#1b2030',
    borderRadius: 8,
    fontSize: 13,
    fontFamily: 'Inter, system-ui, "PingFang SC", "Microsoft YaHei", sans-serif',
  },
}
const walkKeys = ({ mark, talk }) => [
  ['操作', 'Z'],
  ...(mark.hidden
    ? []
    : [
        ['连续标注', 'C'],
        ['先圈多处，再填意见', 'Shift C'],
        ['退出标注', 'Esc'],
      ]),
  ...(talk.hidden ? [] : [['按住语音澄清', '右 Alt']]),
]
const sharedKeys = [
  ['缩放画布', '鼠标滚轮'],
  ['平移画布', '空格 + 拖动'],
  ['适应画布', '0'],
]

// The offline and live players share a single prototype, recorder and annotation engine.
// Move their DOM once, preserving pointer capture, form values and unsent drafts.
function Slot({ node }) {
  const slot = useRef(null)
  useLayoutEffect(() => {
    if (node) slot.current.append(node)
  }, [node])
  return <div ref={slot} className="cv-slot" />
}

function layerData(screen) {
  return Array.from(screen.querySelectorAll('[data-part]'), (node) => {
    const key = node.dataset.part
    const Icon =
      key === 'list'
        ? Table2
        : key.startsWith('input-')
          ? TextCursorInput
          : key.startsWith('action-')
            ? SquareMousePointer
            : Type
    const name =
      key === 'list'
        ? '数据列表'
        : key === 'hint'
          ? '说明文字'
          : node.dataset.mark || node.textContent.trim().slice(0, 48) || '组件'
    return { key, Icon, name, node }
  })
}

function LayersList({ app, active }) {
  const [folded, setFolded] = useState(false)
  const [selected, setSelected] = useState(null)
  const [layers, setLayers] = useState([])
  useLayoutEffect(() => {
    const refresh = () => {
      setLayers(layerData(app.screen))
      setSelected(null)
    }
    refresh()
    const observer = new MutationObserver((changes) => {
      if (changes.some((c) => [...c.addedNodes, ...c.removedNodes].some((n) => n.dataset?.block))) refresh()
    })
    observer.observe(app.screen, { childList: true })
    return () => observer.disconnect()
  }, [app, active])
  if (!layers.length) return null
  return (
    <div className="cv-layers">
      <Button type="text" className="cv-section" onClick={() => setFolded(!folded)} aria-expanded={!folded}>
        <Layers size={14} /> 本页图层 <ChevronDown size={14} />
      </Button>
      {!folded &&
        layers.map(({ key, Icon, name, node }) => (
          <Button
            key={key}
            type="text"
            title={name}
            className="cv-layer"
            aria-pressed={node === selected}
            onClick={() => {
              if (!node.getClientRects().length)
                return window.PatrolUI?.notify?.('当前页面未显示该组件', 'info')
              setSelected(node)
              app.viewport.reveal(node)
              if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
                node.animate?.(
                  [
                    { outline: '2px solid #5746e8', outlineOffset: '3px' },
                    { outline: '2px solid transparent', outlineOffset: '3px' },
                  ],
                  { duration: 1600, easing: 'ease-in' },
                )
            }}
          >
            <Icon size={14} />
            <span>{name}</span>
          </Button>
        ))}
    </div>
  )
}

function NoteScope({ app, active, total, count }) {
  const [scope, setScope] = useState('all')
  useLayoutEffect(() => {
    const list = app.points.querySelector('.j-point-list')
    const titles = new Map(app.pages.map((pg) => [pg.id, pg.title]))
    function sync() {
      for (const item of list.querySelectorAll('.j-point')) {
        const pg = item.annotation?.page
        item.hidden = scope === 'page' && pg !== active
        const tag = item.querySelector('small')
        if (tag) tag.dataset.page = titles.get(pg) ?? ''
      }
    }
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(list, { childList: true })
    return () => observer.disconnect()
  }, [scope, active, app])
  if (!total) return null
  return (
    <>
      <Segmented
        className="cv-scope"
        block
        size="small"
        value={scope}
        onChange={setScope}
        options={[
          { value: 'all', label: '全部 ' + total },
          { value: 'page', label: '本页 ' + count },
        ]}
      />
      {scope === 'page' && !count && <div className="cv-empty">本页还没有标注</div>}
    </>
  )
}

function Inspector({ app, state }) {
  const { discussion, active, counts, total } = state
  const editing = app.workspace?.edit && !state.agentClosed
  const shortcuts = [
    ...(state.map && !state.proposal ? [['预览选中的画板', 'Enter']] : []),
    ...(editing && !state.versions && !state.proposal?.target
      ? [['Agent 输入框内按住说话', '右 Alt']]
      : []),
    ...(!editing && !state.map && !state.proposal ? walkKeys(app.source) : []),
    ...sharedKeys,
  ]
  const { pages, source } = app
  return (
    <div className="canvas-side" inert={state.compact ? '' : undefined}>
      <div className="cv-intro">
        <Slot node={app.title} />
      </div>
      <div className="cv-tabs">
        <Button
          type="text"
          aria-label="流程页面"
          aria-pressed={!discussion}
          onClick={() => app.patch({ discussion: false })}
        >
          <Files size={15} />
          页面
        </Button>
        <Button
          type="text"
          aria-label="标注讨论"
          aria-pressed={discussion}
          disabled={!!state.proposal}
          onClick={() => {
            if (app.workspace?.panel(false) !== false) app.patch({ discussion: true })
          }}
        >
          <MessageSquare size={15} />
          标注 <small>{total}</small>
        </Button>
      </div>
      <div className="cv-pages" hidden={discussion}>
        <nav className="canvas-nav" aria-label="跳转到原型页面">
          {pages.map((page, i) => (
            <Button
              type="text"
              key={page.id}
              disabled={!!state.proposal || !!state.working}
              aria-current={page.id === active ? 'page' : 'false'}
              title={(page.presentation === 'dialog' ? '弹窗 · ' : '') + page.title}
              onKeyDown={(e) => {
                if (state.map && page.id === active && e.key === 'Enter') {
                  e.preventDefault()
                  app.workspace.preview(page)
                }
              }}
              onClick={() => (app.workspace ? app.workspace.visit(page) : app.jump(page))}
            >
              <span className="mini-sheet" data-kind={page.presentation ?? page.type} aria-hidden>
                {Array.from({ length: 5 }, (_, i) => (
                  <i key={i} />
                ))}
              </span>
              <span>
                {page.title}
                <em>{String(i + 1).padStart(2, '0')}</em>
              </span>
              <small>{counts[i] || ''}</small>
            </Button>
          ))}
        </nav>
        {!state.map && !state.proposal && <LayersList app={app} active={active} />}
      </div>
      <div className="cv-comments" hidden={!discussion}>
        <NoteScope
          app={app}
          active={active}
          total={total}
          count={counts[pages.findIndex((p) => p.id === active)] ?? 0}
        />
        <Slot node={app.points} />
        {!total && (
          <div className="cv-empty">
            <MessageSquare size={22} />
            这里还没有标注
            {!source.mark.hidden && (
              <span>
                {state.map
                  ? '进入预览后按 C 标注'
                  : editing
                    ? '收起 Agent 后按 C 标注'
                    : '按 C 在原型上单击或拖动框选'}
              </span>
            )}
          </div>
        )}
      </div>
      <Slot node={app.trace} />
      <Popover
        placement="topLeft"
        trigger="click"
        title="画布快捷键"
        content={
          <div className="cv-keys">
            {shortcuts
              .filter(([name]) => name !== '按住语音澄清' || !source.talk.hidden)
              .map(([name, key]) => (
                <div key={name}>
                  {name}
                  <kbd>{key}</kbd>
                </div>
              ))}
          </div>
        }
      >
        <Button type="text" className="cv-help">
          <Keyboard size={16} />
          快捷键
        </Button>
      </Popover>
    </div>
  )
}

function Toolbar({ app, state }) {
  const { compact, active, device } = state
  const overview = state.map || !!state.proposal
  const percent = overview ? (state.boardZoom ?? 100) : state.percent
  const viewport = () => (overview ? app.mapViewport : app.viewport)
  const index = app.pages.findIndex((p) => p.id === active)
  const toggle = compact ? '展开流程页面' : '收起流程页面'
  return (
    <div className="j-head">
      <div className="canvas-location">
        <Tooltip title={toggle}>
          <Button
            type="text"
            aria-label={toggle}
            aria-expanded={!compact}
            onClick={() => app.collapse(!compact)}
          >
            {compact ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </Button>
        </Tooltip>
        <span>{app.pages[index]?.title}</span>
        <small>
          {index + 1} / {app.pages.length}
        </small>
        <Select
          className="device-choice"
          aria-label="走查设备"
          value={device}
          onChange={app.switchDevice}
          variant="borderless"
          popupMatchSelectWidth={126}
          options={[
            ['pc', 'PC 端', Monitor],
            ['mobile', '移动端', Smartphone],
          ].map(([value, label, Icon]) => ({
            value,
            label: (
              <span className="cv-device">
                <Icon size={15} />
                {label}
              </span>
            ),
          }))}
        />
      </div>
      <StageTools app={app} state={state} views />
      <div className="canvas-zoom">
        <div className="scale-control">
          <Button
            type="text"
            aria-label="缩小"
            onClick={() => viewport()?.zoom(1 / 1.15)}
            disabled={percent <= (overview ? 5 : 25)}
          >
            <Minus size={15} />
          </Button>
          <Tooltip title="恢复到 100%" placement="bottomRight">
            <Button type="text" aria-label="原始大小" onClick={() => viewport()?.reset()}>
              {percent}%
            </Button>
          </Tooltip>
          <Button
            type="text"
            aria-label="放大"
            onClick={() => viewport()?.zoom(1.15)}
            disabled={percent >= 250}
          >
            <Plus size={15} />
          </Button>
          <Tooltip title="适应画布  0" placement="bottomRight">
            <Button
              type="text"
              className="canvas-fit"
              aria-label="适应"
              onClick={() => viewport()?.fitAll()}
            >
              <Focus size={15} />
              适应
            </Button>
          </Tooltip>
        </div>
        <StageTools app={app} state={state} />
      </div>
    </div>
  )
}

function Dock({ app, hidden }) {
  const { source } = app
  const useTool = (run) => () => {
    if (app.read().working || app.read().proposal || app.read().map) return
    run()
  }
  return (
    <div className="tool-dock" hidden={hidden}>
      <nav className="j-modes" aria-label="原型走查工具">
        <Button
          type="text"
          aria-pressed="true"
          aria-label="操作"
          aria-keyshortcuts="Z"
          title={source.operate.title}
          className="cv-operate"
          onClick={useTool(source.operate.onclick)}
        >
          <MousePointer2 size={17} />
          操作
        </Button>
        <Tooltip title={source.mark.title}>
          <Button
            type="text"
            aria-pressed="false"
            className="j-annotate"
            hidden={source.mark.hidden}
            aria-label="标注"
            aria-keyshortcuts="C Shift+C"
            onClick={useTool(source.mark.onclick)}
          >
            <MessageSquare size={17} />
            标注
          </Button>
        </Tooltip>
      </nav>
      <Button
        type="text"
        hidden={source.talk.hidden}
        title={source.talk.title}
        className="talk-flow"
        aria-label="语音澄清"
        aria-pressed="false"
        onClick={useTool(source.talk.onclick)}
      >
        <Mic size={17} />
        <span>语音澄清</span>
      </Button>
    </div>
  )
}

// Native selects remain detached models for revision restore, cue routing and voice.
// Only their Ant controls are mounted. This also keeps selection menus out of the
// transformed prototype and prevents a second submit button from appearing.
function AnnotationFields({ app, state }) {
  const { target, assign, auto, autoLabel, save, actionBar, settings, options } = app.fields
  const select = (source, className) =>
    source &&
    !source.hidden && (
      <Select
        className={className}
        value={source.value || undefined}
        disabled={source.disabled}
        aria-label={source.getAttribute('aria-label')}
        options={Array.from(source.options, (item, i) => ({ key: i, label: item.text, value: item.value }))}
        onChange={(value) => {
          source.value = value
          source.dispatchEvent(new Event('change'))
          app.syncFields()
        }}
      />
    )
  const submit = (
    <Button
      type="primary"
      className="j-primary"
      title={save.title}
      disabled={save.disabled}
      loading={state.sending}
      icon={<Send size={14} />}
      onClick={() => save.click()}
    >
      {save.textContent}
    </Button>
  )
  return (
    <>
      {createPortal(
        <>
          <Button
            type="text"
            aria-label="标注操作"
            title="标注操作"
            aria-haspopup="menu"
            className="j-more"
            onClick={app.fields.more.onclick}
          >
            <Ellipsis size={17} />
          </Button>
          <Button type="text" aria-label="关闭标注" className="j-x" onClick={app.fields.dismiss.onclick}>
            <X size={16} />
          </Button>
        </>,
        app.fields.top,
      )}
      {createPortal(select(target, 'cv-target'), app.targetSlot)}
      {createPortal(
        <>
          {select(assign, 'j-assign')}
          {auto && !autoLabel.hidden && (
            <div className="j-auto">
              <Checkbox
                checked={auto.checked}
                onChange={(e) => {
                  auto.checked = e.target.checked
                  auto.dispatchEvent(new Event('change'))
                  app.syncFields()
                }}
              >
                {autoLabel.querySelector('span').textContent}
              </Checkbox>
              {autoLabel.querySelector('small') && (
                <small>{autoLabel.querySelector('small').textContent}</small>
              )}
            </div>
          )}
        </>,
        options,
      )}
      {createPortal(
        <>
          <Button
            type="text"
            hidden={settings.hidden}
            disabled={settings.disabled}
            title={settings.title}
            aria-label={settings.title}
            aria-expanded={!options.hidden}
            className="j-options"
            onClick={() => {
              settings.click()
              app.syncFields()
            }}
          >
            <SlidersHorizontal size={15} />
          </Button>
          {!state.inTray && submit}
        </>,
        actionBar,
      )}
      {state.inTray && createPortal(submit, app.traySubmit)}
    </>
  )
}

function Canvas({ app }) {
  const state = useSyncExternalStore(app.subscribe, app.read)
  return (
    <ConfigProvider
      theme={theme}
      button={{ autoInsertSpace: false }}
      getPopupContainer={(node) => node?.closest('dialog') || document.body}
    >
      <Inspector app={app} state={state} />
      <AnnotationFields app={app} state={state} />
      <div
        className={
          'canvas-right' + (state.proposal ? ' bs-overview bs-review' : state.map ? ' bs-overview' : '')
        }
      >
        <Toolbar app={app} state={state} />
        <Edges app={app} state={state} />
        {(state.map || state.proposal) && <BoardStage app={app} state={state} />}
        <Slot node={app.tray} />
        <Slot node={app.grid} />
        <Slot node={app.line} />
        <Dock
          app={app}
          hidden={!!state.map || !!state.proposal || (!!app.workspace?.edit && !state.agentClosed)}
        />
      </div>
      <AgentSide app={app} state={state} />
    </ConfigProvider>
  )
}

export function mountCanvas(options) {
  const { outer, banner, tools, main, grid, pages, notice, createViewport, bindControls } = options
  const host = document.createElement('div')
  host.className = 'cv-root'
  outer.classList.add('is-react')
  outer.append(host)
  const root = createRoot(host)
  const [operate, mark, talk] = tools.children
  const subscribers = new Set()
  let disposed = false
  let state = {
    agentClosed: true,
    compact: false,
    active: pages[0].id,
    counts: [],
    total: 0,
    device: options.device,
    discussion: false,
    percent: 100,
  }
  const app = {
    ...options,
    source: { operate, mark, talk },
    trace: outer.querySelector('.trace-bar'),
    screen: main.querySelector('.j-screen'),
    line: main.querySelector('.j-line'),
    read: () => state,
    subscribe(listener) {
      subscribers.add(listener)
      return () => subscribers.delete(listener)
    },
    patch(values) {
      if (disposed || Object.keys(values).every((key) => values[key] === state[key])) return
      state = { ...state, ...values }
      subscribers.forEach((listener) => listener())
    },
    collapse(compact) {
      outer.classList.toggle('compact', compact)
      app.patch({ compact })
    },
  }
  const { target, assign, autoLabel, settings, save, more, dismiss } = app.fields
  more.remove()
  dismiss.remove()
  app.targetSlot = document.createElement('div')
  app.targetSlot.className = 'cv-target-slot'
  target.replaceWith(app.targetSlot)
  app.traySubmit = document.createElement('div')
  app.traySubmit.className = 'cv-tray-submit'
  assign?.remove()
  autoLabel?.remove()
  settings.remove()
  save.remove()
  let scheduled = false
  app.syncFields = () => {
    if (scheduled || disposed) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      app.patch({ fieldsVersion: (state.fieldsVersion || 0) + 1 })
    })
  }
  const purpose = app.title.querySelector('.j-muted')
  if (purpose) purpose.title = purpose.textContent
  banner.remove()
  flushSync(() => root.render(<Canvas app={app} />))
  const find = (sel) => host.querySelector(sel)
  bindControls({
    more: find('.j-rail .j-more'),
    dismiss: find('.j-rail .j-x'),
    operate: find('.cv-operate'),
    mark: find('.j-annotate'),
    talk: find('.talk-flow'),
    selector: {
      set value(device) {
        app.patch({ device })
      },
    },
  })
  const viewport = (app.viewport = createViewport((percent) => app.patch({ percent })))
  const feedback = new MutationObserver(() => {
    const text = notice.textContent.trim()
    if (text && notice.closest('.j-rail')?.hidden && app.line.textContent !== text)
      window.PatrolUI?.notify?.(text, 'warning')
  })
  feedback.observe(notice, { childList: true })
  let replyRoot
  function clearReply() {
    replyRoot?.unmount()
    replyRoot = null
  }
  return {
    clearReply,
    replyEditor(composer, value) {
      clearReply()
      replyRoot = createRoot(composer)
      flushSync(() =>
        replyRoot.render(
          <ConfigProvider theme={theme} button={{ autoInsertSpace: false }}>
            <Input.TextArea defaultValue={value} rows={2} maxLength={240} placeholder="回复这条标注…" />
            <Button className="j-primary" type="primary">
              回复
            </Button>
          </ConfigProvider>,
        ),
      )
      const post = composer.querySelector('button.j-primary')
      const input = composer.querySelector('textarea')
      // Native delivery state and error live beside the original submit action.
      return { input, post }
    },
    fit: viewport.fit,
    collapse: app.collapse,
    traySubmit: app.traySubmit,
    syncFields: app.syncFields,
    form(inTray, sending) {
      app.patch({ inTray, sending })
      app.syncFields()
    },
    discussion() {
      app.workspace?.panel(false)
      app.collapse(false)
      app.patch({ discussion: true })
    },
    previewPoint(id) {
      if (!state.map) return true
      const page = pages.find((pg) => pg.id === id) ?? pages.find((pg) => pg.id === state.active)
      let shown = false
      flushSync(() => {
        shown = app.workspace.preview(page)
      })
      return shown
    },
    setNarrating: (narrating) => app.patch({ narrating }),
    setupStudio: (options) => setupWorkspace(app, options),
    state: () => ({
      ...viewport.state(),
      compact: state.compact,
      discussion: state.discussion,
      agentClosed: state.agentClosed,
      map: !!state.map,
      active: state.active,
      positions: [...(app.workspace?.positions ?? [])],
      views: [...(app.workspace?.views ?? [])],
    }),
    restore(snapshot) {
      app.collapse(!!snapshot?.compact)
      const ws = app.workspace
      if (ws) {
        for (const [key, pos] of snapshot?.positions ?? []) ws.positions.set(key, pos)
        for (const [key, pos] of snapshot?.views ?? []) ws.views.set(key, pos)
      }
      app.patch({
        map: !!ws && !!snapshot?.map,
        active: pages.find((p) => p.id === snapshot?.active)?.id ?? pages[0].id,
        discussion: !!snapshot?.discussion,
        agentClosed: snapshot?.agentClosed !== false,
      })
      viewport.restore(snapshot)
    },
    update(active, notes) {
      const counts = pages.map((page) => notes.filter((n) => n.page === page.id && !n.reply).length)
      app.patch({
        active: state.map ? state.active : active,
        total: notes.length,
        counts: counts.every((n, i) => n === state.counts[i]) ? state.counts : counts,
      })
    },
    dispose() {
      if (disposed) return
      disposed = true
      feedback.disconnect()
      clearReply()
      viewport.dispose()
      root.unmount()
    },
  }
}

// Attach the actual textarea before voice capture is created. Neither the audio
// callback nor the draft cache ever holds a reference to a shadow text field.
mountCanvas.editor = function (rail) {
  const root = createRoot(document.createDocumentFragment())
  const writer = React.createRef()
  function Draft() {
    const [value, setValue] = useState('')
    React.useImperativeHandle(writer, () => setValue, [])
    return (
      <Input.TextArea
        aria-label="标注内容"
        className="cv-draft"
        rows={3}
        placeholder="这一步哪里不顺手？"
        value={value}
        onChange={(event) => setValue(event.target.value)}
      />
    )
  }
  flushSync(() =>
    root.render(
      createPortal(
        <ConfigProvider theme={theme}>
          <Draft />
        </ConfigProvider>,
        rail,
      ),
    ),
  )
  let disposed = false
  return {
    draft: rail.querySelector('textarea.cv-draft'),
    restore(value) {
      if (!disposed) flushSync(() => writer.current(value))
    },
    dispose() {
      if (!disposed) {
        disposed = true
        root.unmount()
      }
    },
  }
}
