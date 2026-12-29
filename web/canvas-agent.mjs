import { canvasSpec, checkLocks, manualDiff, sameDesign } from '../pilot/live/studio.mjs'

function unreachable(spec) {
  const byId = new Map(spec.pages.map((p) => [p.id, p]))
  const seen = new Set([spec.pages[0].id])
  for (const id of seen)
    for (const a of byId.get(id).actions) {
      if (!a.to) continue
      if (!byId.has(a.to) || id === a.to) throw Error('请指定另一个已有页面作为跳转目标。')
      seen.add(a.to)
    }
  return spec.pages.filter((p) => !seen.has(p.id))
}

function checkFlow(spec) {
  const missing = unreachable(spec)
  if (missing.length)
    throw Error('改后将无法到达「' + missing.map((p) => p.title).join('、') + '」，请补充入口。')
  if (spec.pages[0].presentation === 'dialog') throw Error('弹窗需要从普通页面打开，不能放在首页。')
  for (const p of spec.pages)
    if (p.presentation === 'dialog' && !p.actions.some((a) => a.op === 'back' && !a.when))
      throw Error('请保留「' + p.title + '」的关闭按钮。')
}

// A deliberately limited, offline command set. Never guess which duplicate
// button to change or call the model after a failed local operation.
export function localEdit(base, active, device, { text, style, title, color }) {
  const spec = canvasSpec(base),
    pages = spec.pages
  const current = pages.find((p) => p.id === active)
  const t = text
    .replace(/([，,])(?=跳转到|跳到|进入|打开|前往)/g, '')
    .replace(/[“”「」‘’"《》]/g, '')
    .trim()
  const mentioned = (part, list) => list.filter((p) => part.includes(p.title))
  const find = (part, list = pages) => {
    const exact = list.filter((p) => p.title === part.trim())
    const hits = exact.length ? exact : mentioned(part, list)
    if (hits.length !== 1) throw Error('请写清一个页面的完整名称。')
    return hits[0]
  }
  const create = t.match(
    /(?:新增|新建|添加)(?:一个|一张)?(?:页面[：:]?)?([^，,；。]{1,30}?)(?=[，,；。]|$)/,
  )
  let added
  if (create) {
    const name = create[1].trim()
    const dialog = /(?:弹窗|弹框|对话框)$/.test(name)
    if (!dialog && !name.endsWith('页') && !/页面/.test(create[0]))
      throw Error('请注明类型，例如「新增下载详情页」或「新增下载详情弹窗」。')
    if (!name || pages.some((p) => p.title === name) || pages.length >= 12)
      throw Error('请使用新的页面名，每个流程最多 12 页。')
    let i = pages.length + 1
    while (pages.some((p) => p.id === 'step' + i)) i++
    added = {
      id: 'step' + i,
      title: name,
      type: 'summary',
      ...(dialog ? { presentation: 'dialog' } : {}),
      hint: dialog ? '关闭后返回原页面，保留当前操作。' : '查看' + name + '的详细信息。',
      actions: [{ op: 'back', label: dialog ? '关闭' : '返回' }],
    }
    pages.push(added)
  }
  const jump = t.match(/([^，,；。]*?)(?:跳转到|跳到|转到|指向|进入|打开|前往|跳转至)([^，,；。]+)/)
  if (jump || added) {
    const left = jump?.[1] ?? ''
    const sources = mentioned(
      left,
      pages.filter((p) => p !== added),
    )
    if (sources.length > 1) throw Error('请明确从哪一个页面出发。')
    const dest = jump ? find(jump[2]) : added
    const matching = pages.filter((p) => p !== added && p.actions.some((a) => left.includes(a.label)))
    if (!sources.length && !matching.includes(current) && matching.length > 1)
      throw Error('多个页面有这个按钮，请注明从哪个页面打开。')
    const from = sources[0] ?? (matching.length === 1 ? matching[0] : current)
    if (added && from.kits) added.kits = structuredClone(from.kits)
    const actions = from.actions.filter((a) => left.includes(a.label))
    if (actions.length > 1) throw Error('请只指定一个按钮。')
    if (actions.length) {
      const a = actions[0]
      const previous = pages.find((p) => p.id === a.to)
      if (!a.to) a.op = 'next'
      a.to = dest.id
      // Preserve the only route to a former target when inserting a dialog.
      if (
        dest === added &&
        added.presentation === 'dialog' &&
        previous &&
        unreachable(spec).includes(previous)
      )
        added.actions.push({
          op: 'next',
          label: previous.title === '关闭' ? '继续' : previous.title,
          to: previous.id,
        })
    } else if (added && from.actions.length < 5) {
      const label =
        left.match(/(?:点击|点按|按钮)(.+?)(?:时|后|按钮)?$/)?.[1]?.trim() || '查看' + dest.title
      if (label.length > 36 || from.actions.some((a) => a.label === label))
        throw Error('请换一个按钮名称。')
      from.actions.push({ label, op: 'next', to: dest.id })
    } else throw Error('请写明按钮名称，例如「点击查看下载，跳转到下载历史」中的按钮和目标页。')
  }
  const order = t.match(/([^，,；。]+?)(?:移到|放在|移动到)([^，,；。]+?)(?:的)?(前面|后面|之前|之后)/)
  if (order) {
    const one = find(order[1]),
      two = find(order[2])
    if (one === two) throw Error('请选择两个不同页面。')
    pages.splice(pages.indexOf(one), 1)
    pages.splice(pages.indexOf(two) + Number(order[3].includes('后')), 0, one)
  }
  if (!order && !jump && !added && !style && !title && !color)
    throw Error('本地可改标题、样式、页面顺序和跳转，复杂要求请启用个人模型。')
  if (title) {
    if (/[<>]/.test(title)) throw Error('标题不能含尖括号。')
    current.title = title
  }
  for (const pg of /全部页面|所有页面|整个流程/.test(t) ? pages : [current]) {
    if (style)
      for (const k of ['heading', 'body', 'actions']) {
        if (!pg.locks?.includes(k) && !pg.componentLocks?.length) (pg.design ??= {})[k] = style
      }
    if (color && !pg.locks?.length && !pg.componentLocks?.length)
      ((pg.kits ??= {})[device] ??= {}).primary = color
  }
  checkFlow(spec)
  checkLocks(base, spec)
  return spec
}

export function describe(base, spec) {
  const items = []
  for (const { page: id, title, order, areas } of manualDiff(base, spec)) {
    const old = base.pages.find((p) => p.id === id),
      pg = spec.pages.find((p) => p.id === id)
    const before = items.length
    if (!old) items.push((pg.presentation === 'dialog' ? '新增弹窗' : '新增') + '「' + title + '」')
    if (!pg) {
      items.push('删除「' + title + '」')
      continue
    }
    if (old && old.title !== pg.title) items.push(old.title + ' → ' + pg.title)
    if (old && old.presentation !== pg.presentation)
      items.push(title + (pg.presentation === 'dialog' ? ' · 页面 → 弹窗' : ' · 弹窗 → 页面'))
    if (order) items.push(title + ' · 第 ' + order.from + ' 页 → 第 ' + order.to + ' 页')
    for (const a of pg.actions) {
      if (!a.to || old?.actions.some((t) => t.label === a.label && t.to === a.to)) continue
      items.push(pg.title + ' / ' + a.label + ' → ' + spec.pages.find((p) => p.id === a.to)?.title)
    }
    if (items.length === before)
      items.push(
        title +
          ' · ' +
          (areas.map((a) => ({ heading: '标题', body: '内容', actions: '操作' })[a]).join('、') || '样式'),
      )
  }
  return items
}

const reasons = {
  component_locked: '涉及已锁定组件，请保留其内容、布局与跳转。',
  region_locked: '涉及已锁定区域，请保留原样。',
  lock_owner_only: '不能改动现有锁。',
  stale_section: '已有新版，请刷新后再试。',
  image_rejected: '模型拒绝了图文请求，请确认模型支持图片或移除参考图。',
  personal_required: '个人模型设置已变化，请刷新后再试。',
  model_error: '模型请求失败，请检查个人模型设置。',
  invalid_edit: '未能解析模型方案，请简化描述再试。',
  edit_busy: '已有改稿正在执行，请稍后再试。',
  invalid_brief: '请移除链接、敏感信息和尖括号。',
  flow_unreachable: '有页面失去了入口，请补充它的跳转关系。',
  flow_dialog_close: '请为弹窗保留一个不带条件的关闭按钮。',
}
export function setupWorkspace(app, options) {
  const { outer, p, id, send, edit, walkBusy, walkDirty, ready } = options
  const base = canvasSpec(p)
  const draft = { text: '', photo: null }
  const state = () => app.read()
  const patch = app.patch
  const busy = () => walkBusy() || state().working || !!outer.querySelector('dialog[open]')
  const dirty = () => !!(walkDirty() || draft.photo || draft.text.trim() || state().proposal)
  outer.agentDraft = () => !!(draft.photo || draft.text.trim() || state().proposal || state().working)
  // A board selection is independent of the live walk. Never replay a page
  // action or append to the walk path just to inspect the flow diagram.
  outer.navigation = () => ({
    mode: state().map ? 'studio' : 'walk',
    page: state().map ? state().active : outer.pageId(),
    dirty: dirty(),
    busy: !!busy(),
  })
  outer.confirmDiscard = () => !busy() && (!dirty() || window.PatrolUI.confirmExit())
  let last = outer.pageId()
  let switching = false
  let closedBeforeHistory = true
  function changed() {
    last = outer.pageId()
    if (!switching && outer.isConnected)
      outer.dispatchEvent(new CustomEvent('patrol:navigate', { bubbles: true, detail: outer.navigation() }))
  }
  outer.pageChanged = () => {
    if (!state().map && last !== outer.pageId()) changed()
  }
  function navigate(map, pg, { restoring = false, discard = false } = {}) {
    if (!pg) return false
    const current = outer.navigation()
    const toggled = map !== !!state().map
    if (!toggled && current.page === pg.id) return true
    if (busy() || (state().proposal && !discard)) return false
    if (map && toggled && walkDirty() && !discard) {
      if (!restoring) window.PatrolUI.notify('请先提交或清空标注草稿。', 'warning')
      return false
    }
    if (discard) {
      if (walkDirty()) options.discardWalk()
      if (state().proposal) patch({ proposal: null, versions: null })
    }
    if (map && toggled && !ready()) return false
    switching = true
    try {
      patch({ map, active: pg.id })
      if (!map && outer.pageId() !== pg.id) app.jump(pg)
    } finally {
      switching = false
      last = outer.pageId()
    }
    if (!restoring) changed()
    return true
  }
  outer.navigate = ({ page, mode } = {}, { discard = false } = {}) => {
    const pg = p.pages.find((t) => t.id === (page ?? outer.navigation().page))
    return navigate(mode === 'studio' || mode === 'links', pg, { restoring: true, discard })
  }
  const api = (studio, extra = {}) =>
    send({ id, version: p.version, stamp: outer.studioStamp, studio, ...extra })
  async function run(phase, fn) {
    if (busy() || !ready()) return
    patch({ working: phase, error: '' })
    try {
      await fn()
    } catch (e) {
      patch({
        error:
          reasons[e.message] ||
          (/[一-龥]/.test(e.message) ? e.message : '操作没有完成，请检查页面结构或重试。'),
      })
    } finally {
      patch({ working: '' })
    }
  }
  const ws = (app.workspace = {
    ...options,
    base,
    draft,
    positions: new Map(),
    views: new Map(),
    panel(open) {
      if (!edit || open === !state().agentClosed) return true
      if (busy() || state().proposal) {
        window.PatrolUI?.notify?.(
          outer.classList.contains('narrating') ? '请先结束语音澄清。' : '请先完成当前操作。',
          'warning',
        )
        return false
      }
      if (open) options.leaveMarking()
      patch({ agentClosed: !open, versions: null, discussion: false })
      return true
    },
    view(map) {
      return navigate(
        map,
        p.pages.find((pg) => pg.id === state().active),
      )
    },
    visit(pg) {
      return navigate(!!state().map, pg)
    },
    preview(pg) {
      return navigate(false, pg)
    },
    edit,
    update(next) {
      Object.assign(draft, next)
      patch({ error: '', composingDraft: !!(draft.text.trim() || draft.photo) })
    },
    generate(args) {
      return run('正在生成方案', async () => {
        const { device, active, proposal } = state()
        const start = proposal?.spec ?? base
        const focus = start.pages.some((pg) => pg.id === active) ? active : start.pages[0].id
        const stamp = proposal?.stamp ?? outer.studioStamp
        if (stamp !== outer.studioStamp) throw Error('stale_section')
        const request = { ...draft }
        const spec = args.local
          ? localEdit(start, focus, device, args.local)
          : (
              await api('generate', {
                page: '*',
                focusPage: focus,
                previous: proposal?.spec,
                stamp,
                device,
                brief: args.brief,
                image: args.image,
                agent: send.canvasAgent?.ref,
              })
            ).spec
        checkLocks(base, spec)
        if (sameDesign(base, spec)) throw Error('方案与原稿一致，请换一种描述。')
        if (proposal && sameDesign(start, spec)) throw Error('和上轮方案一致，请换一种描述。')
        if (outer.studioStamp !== stamp) throw Error('stale_section')
        Object.assign(draft, { text: '', photo: null })
        patch({
          composingDraft: false,
          proposal: {
            spec,
            changes: describe(base, spec),
            stamp,
            request,
            previous: proposal,
            round: (proposal?.round ?? 0) + 1,
          },
        })
      })
    },
    revise() {
      const { proposal } = state()
      if (!proposal || busy()) return
      if (proposal.target) return ws.close()
      Object.assign(draft, proposal.request)
      patch({ proposal: proposal.previous ?? null, error: '', composingDraft: true })
    },
    history() {
      if (!edit || state().proposal || state().versions) return
      return run('正在读取历史', async () => {
        closedBeforeHistory = state().agentClosed
        // Switch the whole side panel before the request, including loading and error states.
        patch({ agentClosed: false, discussion: false, versions: [] })
        patch({ versions: (await api('history')).versions })
      })
    },
    inspect(target) {
      return run('正在打开历史版本', async () => {
        const { spec } = await api('inspect', { target })
        patch({
          proposal: { spec, target, changes: describe(base, spec), stamp: outer.studioStamp },
          versions: null,
        })
      })
    },
    close() {
      if (busy()) return
      patch({ proposal: null, error: '', versions: null, agentClosed: closedBeforeHistory })
    },
    async commit() {
      const { proposal } = state()
      if (!proposal || busy()) return
      const { target, spec, stamp } = proposal
      const yes = await window.PatrolUI.ask(
        (target ? '恢复 v' + target : '采用改稿') +
          '，保存为 v' +
          (p.version + 1) +
          '？原稿保留，变更后需重新确认。',
      )
      if (!yes || !outer.isConnected) return
      await run('正在保存', async () => {
        const result = target
          ? await api('restore', { target, stamp })
          : await api('apply', { page: '*', spec, stamp })
        if (result.step === 'unchanged') throw Error('与当前版本相同。')
        draft.text = ''
        draft.photo = null
        patch({ proposal: null, working: '' })
        await send.refresh()
        window.PatrolUI.notify('已保存原型新版本')
      })
    },
  })
  patch({ workspace: true })
}
