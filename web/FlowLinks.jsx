import React, { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Alert, Button, ConfigProvider, Flex, Input, Select, Typography } from 'antd'
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  HolderOutlined,
  RollbackOutlined,
  UndoOutlined,
} from '@ant-design/icons'
import './flow-links.css'

const { Text } = Typography
const order = (i) => String(i + 1).padStart(2, '0')
const fixed = { back: '返回上一页', restart: '回到起点', again: '再次演练', download: '模拟下载' }
const locked = (page, action) =>
  page.locks?.includes('actions') ||
  page.componentLocks?.some((lock) => lock.ref === 'action:' + action.label)

// Keep edits local until the existing comparison/acceptance flow takes over.
// Intermediate edits can temporarily disconnect a branch.
function issue(pages) {
  if (pages.length === 1) return '请先新增画板，再设置跳转。'
  if (!pages[0].actions.some((a) => !a.when && a.op !== 'back'))
    return '首页需要一个无需条件即可操作的按钮。'
  const reached = new Set([pages[0].id])
  for (const key of reached) {
    for (const action of pages.find((page) => page.id === key).actions)
      if (action.to) reached.add(action.to)
  }
  const missing = pages.filter((page) => !reached.has(page.id))
  if (missing.length)
    return (
      '从首页无法到达「' +
      missing[0].title +
      '」' +
      (missing.length > 1 ? '等 ' + missing.length + ' 页' : '') +
      '。请补一条入口连线或调整首页。'
    )
}

function PageList({ pages, page, pick, move }) {
  const [drag, setDrag] = useState(null)
  const [over, setOver] = useState(null)
  function reset() {
    setDrag(null)
    setOver(null)
  }
  return (
    <Flex vertical gap={3} className="fl-pages">
      {pages.map((pg, i) => (
        <Flex
          key={pg.id}
          align="center"
          draggable
          className={'fl-row' + (page === pg ? ' current' : '') + (over === i && i !== drag ? ' drop' : '')}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move'
            e.dataTransfer.setData('text/plain', pg.id)
            setDrag(i)
          }}
          onDragOver={(e) => {
            if (drag !== null) {
              e.preventDefault()
              setOver(i)
            }
          }}
          onDragEnd={reset}
          onDrop={(e) => {
            if (drag !== null) {
              e.preventDefault()
              move(drag, i)
              reset()
            }
          }}
        >
          <HolderOutlined />
          <Button type="text" className="fl-page" aria-pressed={page === pg} onClick={() => pick(pg.id)}>
            <Text type="secondary">{i === 0 ? '首页' : order(i)}</Text>
            <Text ellipsis={{ tooltip: pg.title }}>{pg.title}</Text>
          </Button>
          {[-1, 1].map((dir) => {
            const name = dir < 0 ? '上移' : '下移'
            return (
              <Button
                key={dir}
                type="text"
                size="small"
                disabled={!pages[i + dir]}
                aria-label={name + ' ' + pg.title}
                title={name}
                onClick={() => move(i, i + dir)}
                icon={dir < 0 ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
              />
            )
          })}
        </Flex>
      ))}
    </Flex>
  )
}

function AddLink({ page, options, add }) {
  const [text, setText] = useState('')
  const [to, setTo] = useState(null)
  const label = text.trim()
  const invalid =
    !!text && (!label || /[<>\x00-\x1f]/.test(text) || page.actions.some((a) => a.label === label))
  return (
    <Flex vertical gap={7} className="fl-add">
      <Input
        value={text}
        maxLength={36}
        onChange={(e) => setText(e.target.value)}
        status={invalid ? 'error' : ''}
        placeholder="按钮名称"
        aria-label="新增跳转按钮名称"
      />
      {invalid && <Text type="danger">请输入有效且不重复的按钮名称。</Text>}
      <Select
        options={options}
        placeholder="选择目标页面"
        aria-label="新增按钮的目标页面"
        value={to}
        onChange={setTo}
      />
      <Button disabled={!label || !to || invalid} onClick={() => add({ label, op: 'next', to })}>
        添加跳转按钮
      </Button>
    </Flex>
  )
}

function Panel({
  pages,
  page,
  index,
  armed,
  move,
  pick,
  connect,
  link,
  add,
  undo,
  dirty,
  preview,
  close,
  info,
}) {
  const [creating, setCreating] = useState(null)
  const options = pages
    .map((pg, i) => ({ label: order(i) + ' · ' + pg.title, value: pg.id }))
    .filter((o) => o.value !== page.id)
  const error = issue(pages)
  return (
    <Flex vertical gap={12} className="fl-panel">
      <Flex align="center" justify="space-between">
        <Text strong className="fl-heading">
          页面顺序
        </Text>
        <Button type="text" aria-label="撤销" icon={<UndoOutlined />} onClick={undo} disabled={!undo}>
          撤销
        </Button>
      </Flex>
      <Text type="secondary">拖动排序，首张为首页。连线保持不变。</Text>
      <PageList pages={pages} page={page} move={move} pick={pick} />
      <Flex vertical gap={6}>
        <Text strong className="fl-heading">
          按钮跳转 · {page.title}
        </Text>
        <Text type="secondary">从按钮拖到画板，或在下方选页。</Text>
      </Flex>
      {page.actions.map((action, i) => {
        const why = locked(page, action) ? '已锁定' : fixed[action.op]
        return (
          <Flex
            vertical
            gap={5}
            key={page.id + '-' + i}
            className={'fl-action' + (i === index ? ' active' : '')}
          >
            <Flex justify="space-between" align="center" gap={6}>
              <Text strong>{action.label}</Text>
              {why ? (
                <Text type="secondary">{why}</Text>
              ) : (
                <Button
                  type="link"
                  size="small"
                  aria-label={'连线 ' + action.label}
                  onClick={() => connect(i)}
                >
                  {i === index && armed ? '取消连线' : '连线'}
                </Button>
              )}
            </Flex>
            {action.when && (
              <Text type="secondary">
                {action.when.field} 为「{action.when.equals}」时显示
              </Text>
            )}
            {action.to && (
              <Select
                aria-label={action.label + ' 打开页面'}
                options={options}
                value={action.to}
                disabled={!!why}
                onChange={(value) => link(i, value)}
              />
            )}
          </Flex>
        )
      })}
      {options.length > 0 && page.actions.length < 5 && !page.locks?.includes('actions') && (
        <>
          <Button type="dashed" onClick={() => setCreating(creating === page.id ? null : page.id)}>
            {creating === page.id ? '取消新增' : '新增跳转按钮'}
          </Button>
          {creating === page.id && (
            <AddLink
              key={page.id}
              page={page}
              options={options}
              add={(action) => {
                setCreating(null)
                add(action)
              }}
            />
          )}
        </>
      )}
      {(info || error) && <Alert type={info ? 'info' : 'warning'} message={info || error} showIcon />}
      <Flex gap={8} className="fl-footer">
        <Button onClick={close} aria-label="返回画布" icon={<RollbackOutlined />}>
          返回
        </Button>
        <Button type="primary" onClick={preview} disabled={!dirty || !!error}>
          预览连线方案
        </Button>
      </Flex>
    </Flex>
  )
}

// Artboard sheets are intentionally inert. Hit-test their rendered rectangles
// in viewport coordinates so zooming never changes which button is linked.
function attachWires(win, read, connect, commit, cancel) {
  const view = win.querySelector('.art-view')
  const world = view.querySelector('.art-world')
  const ns = 'http://www.w3.org/2000/svg'
  const layer = document.createElementNS(ns, 'svg')
  layer.classList.add('fl-wires')
  layer.setAttribute('aria-hidden', 'true')
  const draw = (tag) => {
    const node = document.createElementNS(ns, tag)
    layer.append(node)
    return node
  }
  const border = draw('path'),
    line = draw('path'),
    tip = draw('path'),
    start = draw('circle')
  view.append(layer)
  view.classList.add('fl-view')
  let pointer = null,
    frame = 0
  function hit(e) {
    const board = document.elementFromPoint(e.clientX, e.clientY)?.closest('.art-board')
    return board && world.contains(board) ? board : null
  }
  function buttonAt(board, e) {
    return [...board.querySelectorAll('.j-actions button')].find((node) => {
      const r = node.getBoundingClientRect()
      return (
        r.width &&
        r.height &&
        e.clientX >= r.left &&
        e.clientX <= r.right &&
        e.clientY >= r.top &&
        e.clientY <= r.bottom
      )
    })
  }
  function paint() {
    frame = 0
    const { page, index, armed } = read()
    const boards = [...world.querySelectorAll('.art-board')]
    const source = boards.find((b) => b.dataset.id === page.id)
    const button = source?.querySelectorAll('.j-actions button')[index]
    const endId = pointer?.over ?? page.actions[index]?.to
    const target = boards.find((b) => b.dataset.id === endId)
    const sourceRect = button?.getBoundingClientRect()
    const origin = sourceRect?.width ? sourceRect : source?.getBoundingClientRect()
    world
      .querySelectorAll('.fl-source,.fl-target')
      .forEach((n) => n.classList.remove('fl-source', 'fl-target'))
    button?.classList.add('fl-source')
    view.classList.toggle('fl-armed', armed)
    layer.style.display = 'none'
    if (!origin || (!target && !pointer) || !page.actions[index]?.to) return
    if (!pointer || pointer.over) target?.classList.add('fl-target')
    const base = view.getBoundingClientRect()
    const x = origin.left + origin.width / 2 - base.left
    const rect = target?.getBoundingClientRect()
    const free = pointer && !pointer.over
    let y = origin.bottom - base.top + 2
    let tx = free ? pointer.x - base.left : rect.left + rect.width / 2 - base.left
    let ty = free ? pointer.y - base.top : rect.top - base.top
    let path, angle
    // Between neighbouring boards travel below the controls so the line
    // never strikes through button text, even in the zoomed-out overview.
    const sourceBoard = source.getBoundingClientRect()
    if (!free && rect.top < sourceBoard.bottom && rect.bottom > sourceBoard.top) {
      const floor =
        Math.max(
          ...boards
            .map((b) => b.getBoundingClientRect())
            .filter(
              (b) =>
                b.left < Math.max(rect.right, sourceBoard.right) &&
                b.right > Math.min(rect.left, sourceBoard.left) &&
                b.top < Math.max(rect.bottom, sourceBoard.bottom) &&
                b.bottom > Math.min(rect.top, sourceBoard.top),
            )
            .map((b) => b.bottom),
        ) - base.top
      const lane = floor + 18
      tx += (Math.sign(x - tx) * rect.width) / 4
      ty = rect.bottom - base.top + 1
      const turn = Math.min(12, Math.abs(tx - x) / 3) * Math.sign(tx - x)
      const r = Math.abs(turn)
      path = `M${x},${y} V${lane - r} Q${x},${lane} ${x + turn},${lane} H${tx - turn} Q${tx},${lane} ${tx},${lane - r} V${ty}`
      angle = -90
    } else {
      if (!free && rect.bottom <= sourceBoard.top) {
        ty = rect.bottom - base.top
        y = origin.top - base.top - 2
      }
      const mid = (ty + y) / 2
      path = `M${x},${y} C${x},${mid} ${tx},${mid} ${tx},${ty}`
      angle = ty > y ? 90 : -90
    }
    border.setAttribute('d', path)
    line.setAttribute('d', path)
    tip.setAttribute('d', 'M0 0 L-10 -5 L-10 5Z')
    tip.setAttribute('transform', `translate(${tx} ${ty}) rotate(${angle})`)
    start.setAttribute('cx', x)
    start.setAttribute('cy', y)
    start.setAttribute('r', 4)
    layer.style.display = 'block'
  }
  function update() {
    if (!frame) frame = requestAnimationFrame(paint)
  }
  function down(e) {
    if (e.button !== 0 || view.classList.contains('pan') || e.target.closest('.art-controls')) return
    const board = hit(e)
    if (!board) return
    const id = board.dataset.id
    const { page, armed } = read()
    if (armed && id !== page.id) {
      e.stopPropagation()
      e.preventDefault()
      commit(id)
      return
    }
    const button = buttonAt(board, e)
    if (!button) return
    e.stopPropagation()
    e.preventDefault()
    const index = Number(button.dataset.spot.slice(7))
    if (!connect(id, index)) return
    view.setPointerCapture(e.pointerId)
    pointer = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      startX: e.clientX,
      startY: e.clientY,
      over: null,
    }
    update()
  }
  function move(e) {
    if (!pointer || pointer.id !== e.pointerId) return
    const over = hit(e)?.dataset.id
    Object.assign(pointer, { x: e.clientX, y: e.clientY, over: over === read().page.id ? null : over })
    update()
  }
  function finish(e) {
    if (!pointer || pointer.id !== e.pointerId) return
    const id = hit(e)?.dataset.id
    const moved = Math.hypot(e.clientX - pointer.startX, e.clientY - pointer.startY) > 5
    pointer = null
    if (e.type === 'pointerup' && id && id !== read().page.id) commit(id)
    else if (moved || e.type !== 'pointerup') cancel()
    update()
  }
  function escape(e) {
    if (e.key === 'Escape' && read().armed && !e.target.closest('.ant-select')) {
      e.preventDefault()
      e.stopPropagation()
      if (pointer && view.hasPointerCapture(pointer.id)) view.releasePointerCapture(pointer.id)
      pointer = null
      cancel()
    }
  }
  const controller = new AbortController()
  const options = { capture: true, signal: controller.signal }
  view.addEventListener('pointerdown', down, options)
  view.addEventListener('pointermove', move, options)
  for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'])
    view.addEventListener(event, finish, options)
  win.addEventListener('keydown', escape, options)
  const watch = new MutationObserver(update)
  watch.observe(world, { attributes: true, attributeFilter: ['style'], subtree: true, childList: true })
  const measure = new ResizeObserver(update)
  measure.observe(view)
  return {
    update,
    dispose() {
      controller.abort()
      watch.disconnect()
      measure.disconnect()
      cancelAnimationFrame(frame)
      layer.remove()
      view.classList.remove('fl-armed', 'fl-view')
      world
        .querySelectorAll('.fl-source,.fl-target')
        .forEach((n) => n.classList.remove('fl-source', 'fl-target'))
    },
  }
}

export function flowLinks({
  win,
  host,
  original,
  initial = original,
  selected,
  preview,
  close,
  select,
  refresh,
}) {
  const root = createRoot(host)
  const baseline = JSON.stringify(original.pages)
  const past = []
  let draft = structuredClone(initial)
  let pageId = draft.pages.find((pg) => pg.id === selected)?.id ?? draft.pages[0].id
  const current = () => draft.pages.find((pg) => pg.id === pageId)
  let index = current().actions.findIndex((a) => a.to)
  let armed = false,
    info = '',
    disposed = false
  const dirty = () => JSON.stringify(draft.pages) !== baseline
  const wires = attachWires(
    win,
    () => ({ page: current(), index, armed }),
    connect,
    (id) => link(index, id),
    clear,
  )

  function clear() {
    armed = false
    info = ''
    render()
  }
  function pick(id, emit = true) {
    if (!draft.pages.some((pg) => pg.id === id)) return
    pageId = id
    index = current().actions.findIndex((a) => a.to)
    if (emit) select(id)
    clear()
  }
  function connect(id, i) {
    const pg = draft.pages.find((pg) => pg.id === id)
    const action = pg?.actions[i]
    if (!action) return false
    pageId = id
    index = i
    armed = !!action.to && !locked(pg, action)
    info = armed
      ? '点击目标画板完成连线，按 Esc 取消。'
      : locked(pg, action)
        ? '按钮已锁定，暂时无法调整。'
        : '此按钮执行固定操作，不能设置目标页面。'
    select(id)
    render()
    return armed
  }
  function change(edit, sort = false) {
    past.push({ draft, pageId, index, sort })
    if (past.length > 40) past.shift()
    draft = structuredClone(draft)
    edit()
    refresh(draft, sort)
    select(pageId)
    clear()
  }
  function undo() {
    const last = past.pop()
    if (!last) return
    draft = last.draft
    pageId = last.pageId
    index = last.index
    refresh(draft, last.sort)
    select(pageId)
    clear()
  }
  function move(from, to) {
    if (from === to || !draft.pages[from] || !draft.pages[to]) return
    change(() => {
      const [pg] = draft.pages.splice(from, 1)
      draft.pages.splice(to, 0, pg)
      pageId = pg.id
      index = pg.actions.findIndex((a) => a.to)
    }, true)
  }
  function link(i, to) {
    const action = current().actions[i]
    if (
      !action?.to ||
      locked(current(), action) ||
      pageId === to ||
      !draft.pages.some((pg) => pg.id === to)
    )
      return clear()
    if (action.to === to) {
      index = i
      return clear()
    }
    change(() => {
      current().actions[i].to = to
      index = i
    })
  }
  function add(action) {
    change(() => {
      index = current().actions.push(action) - 1
    })
  }
  function render() {
    if (disposed) return
    wires.update()
    root.render(
      <ConfigProvider
        getPopupContainer={() => win}
        button={{ autoInsertSpace: false }}
        theme={{ token: { colorPrimary: '#5047df', fontSize: 13, controlHeight: 32, borderRadius: 7 } }}
      >
        <Panel
          pages={draft.pages}
          page={current()}
          index={index}
          armed={armed}
          move={move}
          pick={pick}
          connect={(i) => (armed && index === i ? clear() : connect(pageId, i))}
          link={link}
          add={add}
          undo={past.length ? undo : undefined}
          dirty={dirty()}
          preview={() => preview(structuredClone(draft))}
          close={close}
          info={info}
        />
      </ConfigProvider>,
    )
  }
  render()
  return {
    state: () => ({ page: pageId, dirty: dirty(), busy: false }),
    select: (id) => pick(id, false),
    dispose() {
      disposed = true
      wires.dispose()
      root.unmount()
    },
  }
}
