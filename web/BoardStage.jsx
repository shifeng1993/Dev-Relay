import React, { useLayoutEffect, useRef } from 'react'
import { Button, Tooltip, Segmented, Spin, Alert } from 'antd'
import {
  Bot,
  History,
  Play,
  Workflow,
  ArrowRight,
  Check,
  X,
  FilePlus2,
  Palette,
  CornerDownRight,
  LayoutGrid,
  ChevronRight,
} from 'lucide-react'
import CanvasPrompt from './CanvasPrompt.jsx'
import './board-stage.css'

export function StageTools({ app, state, views = false }) {
  const ws = app.workspace
  if (!ws || state.proposal) return null
  const locked = !!state.working || !!state.narrating
  const reason = state.narrating ? '语音澄清结束后可用' : ''
  if (views)
    return (
      <Segmented
        className="bs-toggle"
        disabled={locked}
        value={state.map ? 'map' : 'walk'}
        onChange={(v) => ws.view(v === 'map')}
        options={[
          { label: '预览', value: 'walk', icon: <Play size={13} /> },
          { label: '流程图', value: 'map', icon: <Workflow size={14} /> },
        ]}
      />
    )
  if (!ws.edit) return null
  return (
    <div className="bs-tools">
      <Tooltip placement="bottomRight" title={reason || null}>
        <Button
          type="text"
          aria-label="版本历史"
          aria-pressed={!!state.versions}
          disabled={locked}
          onClick={() => {
            if (state.versions) ws.close()
            else ws.history()
          }}
        >
          <History size={16} />
          <span>版本历史</span>
        </Button>
      </Tooltip>
      {state.agentClosed && (
        <Tooltip placement="bottomRight" title={reason || '用文字、语音或参考图改稿'}>
          <Button
            type="text"
            aria-label="展开 Agent"
            aria-expanded={false}
            disabled={locked}
            className="bs-agent-toggle"
            onClick={() => ws.panel(true)}
          >
            <Bot size={16} />
            Agent <span className="bs-edit-label">改稿</span>
          </Button>
        </Tooltip>
      )}
    </div>
  )
}

export function Edges({ app, state }) {
  if (!app.workspace || state.map || state.proposal) return null
  const pg = app.pages.find((p) => p.id === state.active)
  const links = pg?.actions.filter((a) => a.to) ?? []
  if (!links.length) return null
  return (
    <div className="bs-edges" aria-label="当前页跳转">
      <span className="bs-edges-title">
        <CornerDownRight size={14} />
        快速跳转
      </span>
      {links.map((a) => {
        const to = app.pages.find((t) => t.id === a.to)
        return (
          <Tooltip
            key={a.label}
            title={
              (a.when ? a.when.field + ' 为「' + a.when.equals + '」时显示。' : '') +
              '直接查看「' +
              to.title +
              '」，不执行按钮操作'
            }
          >
            <Button type="text" onClick={() => app.workspace.visit(to)}>
              <span>{a.label}</span>
              <ArrowRight size={14} />
              <strong>{to.title}</strong>
            </Button>
          </Tooltip>
        )
      })}
    </div>
  )
}

// Use the same renderer as the live walk, including component kits and mobile layouts.
export function BoardStage({ app, state }) {
  const el = useRef()
  const tidy = useRef()
  const ws = app.workspace
  const { proposal, device, active } = state
  useLayoutEffect(() => {
    const view = el.current
    const world = view.querySelector('.art-world')
    const svg = world.querySelector('svg')
    const width = device === 'mobile' ? 390 : 944
    const compare = proposal && !proposal.target
    const groups = compare ? [ws.base, proposal.spec] : [proposal?.spec ?? ws.base]
    const cards = []
    const ns = svg.namespaceURI
    const ids = compare
      ? [...new Set(groups.flatMap((g) => g.pages.map((p) => p.id)))].filter(
          (id) =>
            proposal.changes.length === 0 ||
            JSON.stringify(groups[0].pages.find((p) => p.id === id)) !==
              JSON.stringify(groups[1].pages.find((p) => p.id === id)) ||
            groups[0].pages.findIndex((p) => p.id === id) !== groups[1].pages.findIndex((p) => p.id === id),
        )
      : []
    const columns = compare
      ? 2
      : Math.min(
          groups[0].pages.length,
          device === 'mobile' ? 4 : groups[0].pages.length === 3 ? 3 : groups[0].pages.length > 4 ? 3 : 2,
        )
    let x = 0,
      y = 0,
      z = 1,
      drag = null,
      disposed = false
    const positions = proposal ? new Map() : ws.positions
    const add = (host, tag, name, text = '') => {
      const n = document.createElement(tag)
      n.className = name
      n.textContent = text
      host.append(n)
      return n
    }
    let focused = app.read().active
    let focusedAction = null
    let auto = true
    const wires = []
    function highlight(id) {
      focused = id
      const targets = new Set()
      // A popup that only closes has no static outgoing edge. Show its
      // actual openers instead of leaving the product owner with an empty map.
      const openers = !focusedAction && cards.some((c) => c.pg.id === id && c.pg.presentation === 'dialog')
      svg.classList.toggle('single-trigger', !!focusedAction)
      for (const wire of wires) {
        const incoming = openers && wire.to.pg.id === id
        const lit =
          incoming || (wire.from.pg.id === id && (!focusedAction || focusedAction === wire.button))
        wire.path.classList.toggle('focus', lit)
        wire.group.classList.toggle('focus', lit)
        wire.button.classList.toggle('bs-linked-trigger', lit)
        wire.button.setAttribute('aria-pressed', String(focusedAction === wire.button))
        if (lit) {
          targets.add(incoming ? wire.from : wire.to)
          svg.append(wire.group)
        }
      }
      for (const card of cards) card.node.classList.toggle('linked', targets.has(card))
    }

    // Only the diagram's jump buttons are interactive. The rest of the sheet
    // remains inert and the walk engine never receives a simulated action.
    function bindWires() {
      if (compare) return
      for (const from of cards) {
        const { sheet, pg } = from
        if (!proposal) {
          for (const child of sheet.children) child.inert = !child.matches('.j-actions')
          sheet.inert = false
        }
        for (const [index, action] of pg.actions.entries()) {
          const key = 'action-' + index
          const button = sheet.querySelector('.j-actions [data-spot="' + key + '"]')
          if (!button) continue
          // Back is stack-dependent. Download stays on the current screen.
          const target = ['again', 'restart'].includes(action.op) ? groups[0].pages[0].id : action.to
          const to = cards.find((card) => card.pg.id === target)
          if (!to || to === from) {
            button.inert = true
            continue
          }
          button.hidden = false
          button.dataset.linkTo = to.pg.id
          const condition = action.when ? action.when.field + ' 为「' + action.when.equals + '」时，' : ''
          if (condition) button.dataset.conditional = 'true'
          button.title = condition + action.label + ' → ' + to.pg.title
          button.setAttribute(
            'aria-description',
            '显示跳转至' +
              (to.pg.presentation === 'dialog' ? '弹窗' : '页面') +
              '「' +
              to.pg.title +
              '」的连线',
          )
          if (!proposal) {
            button.addEventListener(
              'click',
              (event) => {
                event.preventDefault()
                event.stopPropagation()
                if (!ws.visit(pg)) return
                focusedAction = button
                from.node.focus({ preventScroll: true })
                highlight(pg.id)
              },
              true,
            )
          }
          const group = document.createElementNS(ns, 'g')
          const path = document.createElementNS(ns, 'path')
          const dot = document.createElementNS(ns, 'circle')
          const arrow = document.createElementNS(ns, 'polyline')
          Object.assign(path.dataset, { from: pg.id, action: key, to: to.pg.id })
          if (condition) path.dataset.conditional = 'true'
          const title = document.createElementNS(ns, 'title')
          title.textContent = button.title
          group.append(title, path, dot, arrow)
          svg.append(group)
          wires.push({ from, to, button, path, dot, arrow, group })
        }
      }
    }

    // Rounded orthogonal routes leave the button through its bottom edge and
    // enter the receiving surface through a side gutter, away from its title.
    function route(points) {
      let d = 'M ' + points[0].join(' ')
      for (let i = 1; i < points.length - 1; i++) {
        const [x1, y1] = points[i - 1],
          [cx, cy] = points[i],
          [x2, y2] = points[i + 1]
        const radius = Math.min(12 / z, Math.hypot(cx - x1, cy - y1) / 2, Math.hypot(x2 - cx, y2 - cy) / 2)
        d += ' L ' + (cx + Math.sign(x1 - cx) * radius) + ' ' + (cy + Math.sign(y1 - cy) * radius)
        d +=
          ' Q ' +
          cx +
          ' ' +
          cy +
          ' ' +
          (cx + Math.sign(x2 - cx) * radius) +
          ' ' +
          (cy + Math.sign(y2 - cy) * radius)
      }
      return d + ' L ' + points.at(-1).join(' ')
    }
    function lines() {
      if (!wires.length) return
      const origin = world.getBoundingClientRect()
      const box = (node) => {
        const r = node.getBoundingClientRect()
        return {
          left: (r.left - origin.left) / z,
          right: (r.right - origin.left) / z,
          top: (r.top - origin.top) / z,
          bottom: (r.bottom - origin.top) / z,
        }
      }
      const ports = wires.map((wire) => box(wire.button))
      const ends = new Map(cards.map((card) => [card, box(card.destination)]))
      const obstacles = [...ends.values()]
      // Try the preferred row/side first. A dragged board, or a compact
      // popup below a full-size board, can block that lane. Route via the
      // nearest clear lane, leaving room for the rounded bends.
      const blocked = (x, y, u, v) =>
        obstacles.some(
          (r) =>
            Math.min(x, u) < r.right + 8 &&
            Math.max(x, u) > r.left - 8 &&
            Math.min(y, v) < r.bottom + 8 &&
            Math.max(y, v) > r.top - 8,
        )
      for (const [i, { from, to, path, dot, arrow }] of wires.entries()) {
        const src = ports[i]
        const source = ends.get(from)
        const target = ends.get(to)
        const incoming = wires.filter((wire) => wire.to === to)
        const slot = incoming.indexOf(wires[i])
        const side = src.left + src.right < target.left + target.right ? -1 : 1
        // A vertical exit through a mobile action stack would cut across
        // the buttons below the trigger. Leave through its nearest side.
        const stacked = device === 'mobile' || src.bottom < source.bottom - 62
        const sx = stacked ? (side < 0 ? src.right : src.left) : (src.left + src.right) / 2
        const sy = stacked ? (src.top + src.bottom) / 2 : src.bottom
        const exitX = stacked ? (side < 0 ? source.right + 30 : source.left - 30) : sx
        const exitY = stacked ? sy : source.bottom + 16
        const endX = side === -1 ? target.left : target.right
        const endY =
          target.top + (target.bottom - target.top) * (0.22 + (0.56 * (slot + 1)) / (incoming.length + 1))
        const gutter = endX + side * (48 + (slot % 4) * 16)
        // Keep long links in the gutter below the tallest board in the row.
        // A dragged board gets its own lane once it leaves the row.
        const row = cards.filter((card) => Math.abs(card.y - from.y) < 2)
        const lane = wires.slice(0, i).filter((wire) => row.includes(wire.from)).length % 6
        const bottom = Math.max(sy, ...row.map((card) => ends.get(card).bottom))
        const channel = bottom + Math.max(18, Math.min(24, 10 / z)) + lane * Math.min(16, 6 / z)
        const head = Math.min(24, 6 / z)
        const entry = endX + side * 18
        const clear = (x, y) =>
          !blocked(exitX, exitY, exitX, y) &&
          !blocked(exitX, y, x, y) &&
          !blocked(x, y, x, endY) &&
          !blocked(x, endY, entry, endY)
        let gx = gutter,
          gy = channel
        if (!clear(gx, gy)) {
          const xs = [gutter, ...obstacles.flatMap((r) => [r.right + 36, r.left - 36])]
            .filter((u) => (u - endX) * side >= 20)
            .sort((a, b) => Math.abs(a - gutter) - Math.abs(b - gutter))
          const ys = [channel, source.bottom + 24, ...obstacles.map((r) => r.bottom + 26)]
          for (const y of ys) {
            const x = xs.find((x) => clear(x, y))
            if (x !== undefined) {
              gx = x
              gy = y
              break
            }
          }
        }
        const d = route([
          [sx, sy],
          ...(stacked ? [[exitX, sy]] : []),
          [exitX, gy],
          [gx, gy],
          [gx, endY],
          [endX, endY],
        ])
        const wing = endX + side * head
        path.setAttribute('d', d)
        arrow.setAttribute(
          'points',
          [wing, endY - head * 0.7, endX, endY, wing, endY + head * 0.7].join(' '),
        )
        dot.setAttribute('cx', sx)
        dot.setAttribute('cy', sy)
        dot.setAttribute('r', Math.min(12, 3.7 / z))
      }
    }
    function paint() {
      if (!proposal) ws.views.set(device, { x, y, z, auto })
      world.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')'
      world.style.setProperty('--inv', 1 / z)
      for (const c of cards) c.node.style.transform = 'translate(' + c.x + 'px,' + c.y + 'px)'
      lines()
      app.patch({ boardZoom: Math.round(z * 100) })
    }
    function fit() {
      if (!cards.length) return
      auto = true
      const l = Math.min(...cards.map((c) => c.x)),
        t = Math.min(...cards.map((c) => c.y))
      const w = Math.max(...cards.map((c) => c.x + width)) - l,
        h = Math.max(...cards.map((c) => c.y + c.h)) - t
      z = Math.max(0.045, Math.min(1, (view.clientWidth - 60) / w, (view.clientHeight - 144) / h))
      x = (view.clientWidth - w * z) / 2 - l * z
      y = (view.clientHeight - h * z) / 2 - t * z + 25
      paint()
    }
    function zoom(k, cx = view.clientWidth / 2, cy = view.clientHeight / 2) {
      auto = false
      const next = Math.min(2.5, Math.max(0.045, z * k))
      x = cx - ((cx - x) * next) / z
      y = cy - ((cy - y) * next) / z
      z = next
      paint()
    }
    function select(id) {
      if (proposal) return
      if (id !== focused) focusedAction = null
      for (const card of cards) {
        const selected = card.pg.id === id
        card.node.classList.toggle('picked', selected)
        card.node.setAttribute('aria-pressed', String(selected))
      }
      highlight(id)
    }
    app.mapViewport = { fitAll: fit, reset: () => zoom(1 / z), zoom, select }
    world.style.setProperty('--board-width', width + 'px')
    const watch = new ResizeObserver(() => {
      for (const card of cards) card.h = card.sheet.offsetHeight
      if (auto) fit()
      else lines()
    })
    queueMicrotask(() => {
      if (disposed) return
      const heights = []
      groups.forEach((spec, g) =>
        spec.pages.forEach((pg, i) => {
          if (compare && ids.length && !ids.includes(pg.id)) return
          const node = add(world, 'div', 'art-board')
          node.dataset.id = pg.id
          node.dataset.presentation = pg.presentation ?? 'page'
          if (!proposal) {
            node.tabIndex = 0
            node.setAttribute('role', 'button')
            node.setAttribute('aria-label', '选择画板「' + pg.title + '」')
            node.title = '单击查看页面跳转，按 Enter 预览'
            node.onclick = (e) => {
              if (!e.detail) {
                focusedAction = null
                if (ws.visit(pg)) highlight(pg.id)
              }
            }
            node.onkeydown = (e) => {
              if (e.target !== node) return
              if (['Enter', ' '].includes(e.key)) {
                e.preventDefault()
                if (e.key === 'Enter') ws.preview(pg)
                else {
                  focusedAction = null
                  if (ws.visit(pg)) highlight(pg.id)
                }
              }
            }
          }
          const label = add(node, 'div', 'art-label')
          const number = String(i + 1).padStart(2, '0')
          add(label, 'span', g ? 'bs-edited' : '', compare ? (g ? '改稿 ' : '原稿 ') + number : number)
          const caption = add(label, 'b', '', pg.title)
          caption.title = pg.title
          if (pg.presentation === 'dialog' && /弹窗|弹框|对话框/.test(pg.title))
            caption.classList.add('bs-dialog-title')
          const sheet = ws.draw(node, pg, spec, device)
          const row = compare ? (ids.length ? ids.indexOf(pg.id) : i) : Math.floor(i / columns)
          const destination = sheet.matches('.j-dialog')
            ? sheet
            : (sheet.querySelector('[role="dialog"], dialog[open], .j-dialog') ?? sheet)
          cards.push({
            node,
            pg,
            sheet,
            destination,
            row,
            col: compare ? g : i % columns,
            key: device + ':' + pg.id,
          })
        }),
      )
      bindWires()
      for (const card of cards) {
        card.h = card.sheet.offsetHeight
        heights[card.row] = Math.max(heights[card.row] || 0, card.h)
      }
      const arrange = (restore = false) => {
        for (const c of cards) {
          const saved = positions.get(c.key)
          c.x = saved?.x ?? c.col * (width + 174)
          c.y = saved?.y ?? heights.slice(0, c.row).reduce((s, h) => s + h + 205, 0)
        }
        const saved = restore && !proposal && ws.views.get(device)
        if (saved && !saved.auto) {
          ;({ x, y, z, auto } = saved)
          paint()
        } else fit()
        select(app.read().active)
      }
      tidy.current = () => {
        for (const c of cards) positions.delete(c.key)
        arrange()
      }
      watch.observe(view)
      for (const card of cards) watch.observe(card.sheet)
      arrange(true)
    })
    function wheel(e) {
      e.preventDefault()
      const rect = view.getBoundingClientRect()
      zoom(
        Math.exp(Math.max(-0.3, Math.min(0.3, -e.deltaY * 0.002))),
        e.clientX - rect.left,
        e.clientY - rect.top,
      )
    }
    view.addEventListener('wheel', wheel, { passive: false })
    view.onpointerdown = (e) => {
      if (e.button > 1 || e.target.closest('button')) return
      const c =
        e.button === 0 && !app.outer.matches('.space-pan') && cards.find((t) => t.node.contains(e.target))
      drag = { c, x: e.clientX, y: e.clientY, l: c ? c.x : x, t: c ? c.y : y }
      ;(c ? c.node : view).setPointerCapture(e.pointerId)
      e.preventDefault()
    }
    view.onpointermove = (e) => {
      if (!drag) return
      const { c, l, t } = drag,
        dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      if (!drag.moved && Math.hypot(dx, dy) < 4) return
      drag.moved = true
      auto = false
      if (c) {
        c.x = l + dx / z
        c.y = t + dy / z
        positions.set(c.key, { x: c.x, y: c.y })
      } else {
        x = l + dx
        y = t + dy
      }
      paint()
    }
    view.onpointerup = () => {
      if (drag?.c && !drag.moved && !proposal) {
        drag.c.node.focus({ preventScroll: true })
        focusedAction = null
        if (ws.visit(drag.c.pg)) highlight(drag.c.pg.id)
      }
      drag = null
    }
    view.onlostpointercapture = () => {
      drag = null
    }
    return () => {
      disposed = true
      app.mapViewport = null
      tidy.current = null
      watch.disconnect()
      view.removeEventListener('wheel', wheel)
      view.onpointerdown = view.onpointermove = view.onpointerup = view.onlostpointercapture = null
      for (const c of cards) c.node.remove()
      svg.replaceChildren()
    }
  }, [app, ws, device, proposal])
  useLayoutEffect(() => {
    app.mapViewport?.select(active)
  }, [app, active])
  return (
    <div className="art-view bs-stage" ref={el}>
      <div className="art-world">
        <svg className="art-arrows" />
      </div>
      <small className="bs-board-hint">
        {proposal
          ? proposal.target
            ? '历史版本 v' + proposal.target
            : '原稿与改稿对比'
          : '点画板看跳转 · 点按钮看去向 · Enter 预览'}
      </small>
      {!proposal && (
        <Button type="text" className="bs-tidy" onClick={() => tidy.current?.()}>
          <LayoutGrid size={14} />
          整理画板
        </Button>
      )}
    </div>
  )
}

// Presets only fill the composer. Even with a model configured nothing is
// generated or sent until the user explicitly submits the edited request.
function StarterActions({ page, pages, device, insert }) {
  const options = []
  // Do not prefill an example which cuts off the only route to a page.
  const byId = new Map(pages.map((pg) => [pg.id, pg]))
  function reachableAfter(action, target) {
    const seen = new Set([pages[0].id])
    for (const id of seen)
      for (const link of byId.get(id).actions) {
        if (link.to) seen.add(link === action ? target.id : link.to)
      }
    return seen.size === pages.length
  }
  const actionsOpen = !page.locks?.includes('actions')
  if (actionsOpen) {
    for (const link of page.actions) {
      if (!link.to || page.componentLocks?.some((lock) => lock.ref === 'action:' + link.label)) continue
      const target = pages.find((p) => p.id !== page.id && p.id !== link.to && reachableAfter(link, p))
      if (!target) continue
      options.push([
        CornerDownRight,
        '调整按钮跳转',
        '点击「' + link.label + '」跳转到「' + target.title + '」',
        target.title,
      ])
      break
    }
  }
  if (!options.length && pages.length > 2) {
    const index = Math.max(1, pages.indexOf(page))
    const next = index === pages.length - 1 ? index - 1 : index + 1
    options.push([
      Workflow,
      '调整页面顺序',
      '把「' +
        pages[index].title +
        '」移到「' +
        pages[next].title +
        '」' +
        (index > next ? '前面' : '后面'),
      pages[next].title,
    ])
  }
  if (actionsOpen && pages.length < 12 && page.actions.length < 5) {
    const name = ['详情页', '信息页', '说明页'].find((v) => !pages.some((p) => v.includes(p.title)))
    if (name) options.push([FilePlus2, '添加后续页面', '新增' + name + '。', name])
  }
  const dense = page.design?.body === 'ink' || page.kits?.[device]?.list === 'card'
  options.push([Palette, '调整页面样式', dense ? '改为简洁表格布局' : '改为紧凑布局'])
  return (
    <div className="bs-starters">
      {options.map(([Icon, title, text, selection]) => (
        <Tooltip key={title} title={text} placement="left">
          <Button type="text" className="bs-starter" onClick={() => insert(text, selection)}>
            <Icon size={15} />
            {title}
            <ChevronRight size={14} />
          </Button>
        </Tooltip>
      ))}
    </div>
  )
}

export function AgentSide({ app, state }) {
  const ws = app.workspace
  const thread = useRef()
  const composer = useRef()
  useLayoutEffect(() => {
    const box = thread.current
    if (box) box.scrollTop = state.error || state.working ? box.scrollHeight : 0
  }, [state.error, state.working, state.proposal, state.versions])
  if (!ws?.edit || state.agentClosed) return null
  const { send, draft } = ws
  const model = send.canvasAgent?.model ?? send.personalModel
  const { versions, proposal, working, error } = state
  const historyOpen = !!(versions || proposal?.target)
  const current = (proposal?.spec ?? ws.base).pages
  const page = current.find((pg) => pg.id === state.active) ?? current[0]
  return (
    <aside className="bs-side" aria-label={historyOpen ? '版本历史' : 'Agent 执行框'}>
      <header>
        {historyOpen ? (
          <>
            <History size={18} /> 版本历史
            <Button type="text" aria-label="关闭版本历史" disabled={!!working} onClick={ws.close}>
              <X size={17} />
            </Button>
          </>
        ) : (
          <>
            <Bot size={19} /> 原型 Agent
            {!proposal && (
              <Tooltip placement="left" title="收起并保留输入">
                <Button
                  className="bs-agent-toggle"
                  type="text"
                  aria-label="收起 Agent"
                  aria-expanded={true}
                  disabled={!!working}
                  onClick={() => ws.panel(false)}
                >
                  <X size={17} />
                </Button>
              </Tooltip>
            )}
          </>
        )}
      </header>
      <div className="bs-thread" ref={thread} aria-live="polite">
        {!versions && !proposal && (
          <div className="bs-context" title={page.title}>
            当前页　<strong>{page.title}</strong>
          </div>
        )}
        {versions ? (
          <div className="bs-versions">
            {versions.map((v) => (
              <Button
                type="text"
                className="bs-version"
                key={v.version}
                aria-current={v.version === ws.p.version}
                disabled={!!working || v.version === ws.p.version}
                onClick={() => ws.inspect(v.version)}
              >
                <strong>v{v.version}</strong>
                {v.version === ws.p.version ? (
                  <span>当前版本</span>
                ) : (
                  <>
                    <span>{new Date(v.time).toLocaleString('zh-CN')}</span>
                    <ChevronRight size={15} />
                  </>
                )}
              </Button>
            ))}
          </div>
        ) : proposal ? (
          <>
            <div className="bs-caption">
              {proposal.target ? '查看 v' + proposal.target : '第 ' + proposal.round + ' 轮改稿 · 未保存'}
            </div>
            {!proposal.target && (
              <div className="bs-quote">
                {proposal.request.text}
                {proposal.request.photo && <small> · 附参考图</small>}
              </div>
            )}
            {proposal.changes.map((c, i) => (
              <div key={i} className="bs-change">
                <Check size={14} />
                {c}
              </div>
            ))}
            {!proposal.target && state.composingDraft && (
              <p>输入框还有内容。继续改稿，或清空输入后采用当前方案。</p>
            )}
            <div className="bs-actions">
              <Button disabled={!!working} onClick={() => ws.trial(proposal.spec, state.device)}>
                试走方案
              </Button>
              <Button
                disabled={!!working || (!proposal.target && (!!draft.text.trim() || !!draft.photo))}
                onClick={ws.revise}
              >
                {proposal.target ? '返回当前版' : '修改要求'}
              </Button>
              <Button
                type="primary"
                disabled={!!working || (!proposal.target && (!!draft.text.trim() || !!draft.photo))}
                onClick={ws.commit}
              >
                {proposal.target ? '回退到此版本' : '采用方案'}
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="bs-caption">想怎么改这个原型？</div>
            {!draft.text.trim() && !working && (
              <StarterActions
                page={page}
                pages={current}
                device={state.device}
                insert={(text, selection) => composer.current?.insert(text, selection)}
              />
            )}
          </>
        )}
        {working && (
          <div className="bs-progress" role="status">
            <Spin size="small" /> {working}…
          </div>
        )}
        {error && <Alert className="art-tip" type="warning" message={error} showIcon />}
      </div>
      {!proposal?.target && !versions && (
        <div className="bs-input" inert={working ? '' : undefined}>
          <CanvasPrompt
            composer={composer}
            key={proposal?.round ?? 0}
            continuing={!!proposal}
            win={ws.outer}
            draft={draft}
            model={model}
            host={send.canvasAgent?.host}
            update={ws.update}
            generate={ws.generate}
            whole
            full
          />
        </div>
      )}
    </aside>
  )
}
