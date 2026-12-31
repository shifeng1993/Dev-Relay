import React, { useEffect, useLayoutEffect, useMemo, memo, useRef, useState } from 'react'
import {
  App,
  Button,
  Card,
  Dropdown,
  Empty,
  Input,
  Result,
  Skeleton,
  Space,
  DatePicker,
  Segmented,
  Select,
  Tag,
  Tooltip,
} from 'antd'
import { ChevronDown, Download, RefreshCw, Search } from 'lucide-react'
import { stages, logColumns, logDays, pageFor, exportDocuments, saveDocument } from './documentExport.js'
import './project-documents.css'

const downloads = (stage, target) =>
  [
    ['stage', stage === 'log' ? '工作日志 · 当前筛选结果' : stages[stage] + ' · 全部需求'],

    ...(stage === 'log'
      ? []
      : [
          ...(target
            ? [
                ['current', stages[stage] + ' · ' + target.id, target.title],
                ['requirement', '四个阶段 · ' + target.id, target.title],
              ]
            : []),
          ['all', '本版本全册（含日志）'],
        ]),
  ].map(([key, label, title]) => ({
    type: 'group',
    label: title ? (
      <div className="project-download-target">
        {label}
        <small title={title}>{title}</small>
      </div>
    ) : (
      label
    ),
    children: [
      { key: key + '-md', label: 'Markdown (.md)' },
      { key: key + '-html', label: '离线网页 (.html)' },
    ],
  }))

const Chapter = memo(function Chapter({ item, stage }) {
  const { blocks, meta } = pageFor(item, stage)
  return (
    <div className="project-doc-chapter" id={'req-' + item.id} data-id={item.id} tabIndex={-1}>
      <div className="project-doc-identity">
        <h2>
          {item.number}　{item.title}
        </h2>
        <span>
          {item.id} · {meta}
        </span>
      </div>
      {blocks.map(({ heading, lines, table, quote }, i) => (
        <div key={i} className="project-doc-block">
          {heading && <h3>{heading}</h3>}
          {table && (
            <div className="project-doc-grid">
              <table>
                <thead>
                  <tr>
                    {table.columns.map((key) => (
                      <th key={key} scope="col">
                        {key}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {table.rows.map((cells, n) => (
                    <tr key={n}>
                      {cells.map((cell, k) => (
                        <td key={k}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {quote ? (
            <blockquote>{lines[0][1]}</blockquote>
          ) : (
            lines.map(([label, text], j) => (
              <div key={j} className="project-doc-line">
                {label && <strong>{label}</strong>}
                <span>{text}</span>
              </div>
            ))
          )}
        </div>
      ))}
    </div>
  )
})

function WorkLog({ data, days, filter, setFilter, openChapter }) {
  const { view = 'team', person, id, range } = filter
  const people = useMemo(() => {
    const names = new Set()
    for (const item of data.items) for (const e of item.chapters.log) names.add(e.actor)
    for (const e of data.changes) names.add(e.actor)
    return [...names].sort((a, b) => a.localeCompare(b, 'zh')).map((name) => ({ value: name, label: name }))
  }, [data])
  const requirements = useMemo(
    () => data.items.map((item) => ({ value: item.id, label: item.title + ' · ' + item.id })),
    [data.items],
  )
  return (
    <>
      <div className="project-log-filters">
        <Segmented
          aria-label="日志视角"
          options={[
            { value: 'team', label: '团队' },
            { value: 'mine', label: '个人' },
          ]}
          value={view}
          onChange={(value) => setFilter({ ...filter, view: value, person: undefined })}
        />
        {view === 'team' && (
          <Select
            showSearch
            allowClear
            aria-label="筛选人员"
            placeholder="全部人员"
            optionFilterProp="label"
            options={people}
            value={person}
            onChange={(person) => setFilter({ ...filter, person })}
          />
        )}
        <DatePicker.RangePicker
          value={range || null}
          allowEmpty={[true, true]}
          placeholder={['开始日期', '结束日期']}
          onChange={(range, [from, to]) => setFilter({ ...filter, range, from, to })}
        />
        <Select
          className="project-log-requirement"
          showSearch
          allowClear
          aria-label="筛选需求"
          placeholder="全部需求"
          optionFilterProp="label"
          options={requirements}
          value={id}
          onChange={(id) => setFilter({ ...filter, id })}
        />
        <Button type="link" disabled={!id && !person && !range} onClick={() => setFilter({ view })}>
          重置
        </Button>
      </div>
      {!days.length ? (
        <Empty description="暂无符合条件的工作记录" />
      ) : (
        <div className="project-worklog">
          <table aria-label="工作日志">
            <thead>
              <tr>
                {logColumns.map((title) => (
                  <th key={title} scope="col">
                    {title}
                  </th>
                ))}
              </tr>
            </thead>
            {days.map(([day, rows]) => (
              <tbody key={day}>
                <tr>
                  <th scope="rowgroup" colSpan={logColumns.length}>
                    {day}
                    <small>{rows.length} 条</small>
                  </th>
                </tr>
                {rows.map(([time, actor, subject, work, output, elapsed, status], i) => {
                  const split = subject.lastIndexOf('\n')
                  const number = split < 0 ? '' : subject.slice(split + 1)
                  const color = ['未通过', '待修复', '阻塞', '有分歧'].includes(status)
                    ? 'red'
                    : status.startsWith('待')
                      ? 'gold'
                      : status === '已记录'
                        ? 'default'
                        : 'green'
                  return (
                    <tr key={i}>
                      <td>{time}</td>
                      <td>{actor}</td>
                      <td>
                        {number ? (
                          <>
                            <Button
                              className="pa-chapter-link"
                              type="link"
                              aria-label={'打开开发手册 ' + number}
                              onClick={() => openChapter(number)}
                            >
                              {subject.slice(0, split)}
                            </Button>
                            <small>{number}</small>
                          </>
                        ) : (
                          subject
                        )}
                      </td>
                      <td>{work}</td>
                      <td>{output}</td>
                      <td>{elapsed}</td>
                      <td>
                        <Tag bordered={false} color={color}>
                          {status}
                        </Tag>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            ))}
          </table>
        </div>
      )}
    </>
  )
}

export function ProjectDocuments({ a, selection, edition, stage }) {
  const { message } = App.useApp()
  const projectNo = selection.project.projectNo,
    projectVersion = selection.version.id
  const [data, setData] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const [query, search] = useState('')
  const reader = useRef(null)
  const [selected, choose] = useState('')
  const request = useRef(0)
  const items = data?.items || []
  const current = items.find((t) => t.id === selected) || items[0]
  const log = stage === 'log'
  const [filter, setFilter] = useState({})
  const days = useMemo(
    () => (log && data ? logDays(data.items, data.changes, filter) : []),
    [data, filter, log],
  )
  const term = query.trim().toLowerCase()
  const visible = items.filter(
    (item) => String(item.number) === term || (item.title + ' ' + item.id).toLowerCase().includes(term),
  )
  const target = visible.includes(current) ? current : null

  // Fragments point to requirements. Keep the portal's history entry and authentication state.
  function select(id) {
    choose(id)
    const hash = '#req-' + id
    if (location.hash !== hash) history.replaceState(history.state, '', hash)
  }
  function jump(event, id) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    const chapter = document.getElementById('req-' + id)
    chapter.focus({ preventScroll: true })
    chapter.scrollIntoView({ block: 'start' })
    select(id)
  }
  useLayoutEffect(() => {
    const node = reader.current
    if (!node) return
    const scroll = node.closest('.pa-scroll')
    const target = items.find((item) => location.hash === '#req-' + item.id) || current
    if (!target) {
      scroll.scrollTop = 0
      return
    }
    const chapter = document.getElementById('req-' + target.id)
    if (log) {
      scroll.scrollTop = 0
      return
    }
    if (target === items[0]) scroll.scrollTop = 0
    else chapter?.scrollIntoView({ block: 'start' })
    if (target.id !== selected) choose(target.id)
    if (location.hash || target !== items[0]) select(target.id)

    const sections = node.children
    function sync() {
      const edge = scroll.getBoundingClientRect().top + 80
      let lo = 0,
        hi = sections.length
      while (lo + 1 < hi) {
        const mid = Math.floor((lo + hi) / 2)
        if (sections[mid].getBoundingClientRect().top <= edge) lo = mid
        else hi = mid
      }
      const id = sections[lo]?.dataset.id
      if (id) select(id)
    }
    scroll.addEventListener('scroll', sync, { passive: true })
    return () => scroll.removeEventListener('scroll', sync)
  }, [stage, data?.items?.length])

  useLayoutEffect(() => {
    const list = reader.current?.parentElement.querySelector('.project-doc-list')
    const active = list?.querySelector('[aria-current]')
    if (!active) return
    const delta = active.getBoundingClientRect().top - list.getBoundingClientRect().top
    if (delta < 0) list.scrollTop += delta
    else if (delta + active.offsetHeight > list.clientHeight)
      list.scrollTop += delta + active.offsetHeight - list.clientHeight
  }, [selected, query, stage])

  async function load(download) {
    const key = ++request.current
    setBusy(true)
    try {
      const next = await a.workspaceApi('documents', { projectNo, projectVersion })
      if (key !== request.current) return
      if (next.projectNo !== projectNo || next.projectVersion !== projectVersion) throw Error('scope')
      setData(next)
      setFailed(false)
      if (download) {
        const [range, format] = download.split('-')
        const single = range === 'current' || range === 'requirement'
        const item = single ? next.items.find((t) => t.id === current.id) : null
        if (log) {
          const result = logDays(next.items, next.changes, filter)
          if (JSON.stringify(result) !== JSON.stringify(days))
            return message.info('日志已更新，请核对后重新下载')
          return saveDocument(exportDocuments(next, null, 'log', format, filter), format)
        }
        if (!next.items.length || (single && !item)) return message.warning('文档已移除，目录已更新')
        if (
          JSON.stringify(single ? item : next.items) !== JSON.stringify(single ? current : items) ||
          next.title !== data.title ||
          (range === 'all' && JSON.stringify(next.changes) !== JSON.stringify(data.changes))
        )
          return message.info('文档有更新，请核对后重新下载')
        saveDocument(
          exportDocuments(next, item, range === 'all' || range === 'requirement' ? null : stage, format),
          format,
        )
      }
    } catch {
      if (key === request.current) {
        setData(null)
        setFailed(true)
      }
    } finally {
      if (key === request.current) setBusy(false)
    }
  }
  useEffect(() => {
    load()
    return () => {
      request.current++
    }
  }, [projectNo, projectVersion, edition])

  if (failed)
    return (
      <Result
        status="warning"
        title={'无法读取' + stages[stage]}
        extra={<Button onClick={() => load()}>重试</Button>}
      />
    )
  if (!data) return <Skeleton active paragraph={{ rows: 6 }} />

  return (
    <div className="project-docs">
      <div className="project-doc-toolbar">
        <h1>{stages[stage]}</h1>
        <span className="project-doc-version" title={selection.version.title + ' · ' + projectVersion}>
          {selection.version.title} · {projectVersion}
        </span>
        {log && <span className="project-log-note">UTC+8 · 耗时为任务起止间隔</span>}
        <Space>
          <Tooltip title="刷新文档">
            <Button
              aria-label="刷新文档"
              loading={busy}
              icon={<RefreshCw size={16} />}
              onClick={() => load()}
            />
          </Tooltip>
          <Dropdown
            trigger={['click']}
            disabled={busy || (log ? !days.length : !current)}
            menu={{ items: downloads(stage, target), onClick: ({ key }) => load(key) }}
          >
            <Button type="primary" aria-label="下载文档" icon={<Download size={16} />}>
              下载
              <ChevronDown size={14} />
            </Button>
          </Dropdown>
        </Space>
      </div>
      <Card>
        {log ? (
          <div ref={reader}>
            <WorkLog
              data={data}
              days={days}
              filter={filter}
              setFilter={setFilter}
              openChapter={(id) => {
                search('')
                a.go('development', id)
              }}
            />
          </div>
        ) : !current ? (
          <Empty description="当前版本暂无需求" />
        ) : (
          <div className="project-doc-layout">
            <div className="project-doc-directory" role="navigation" aria-label="需求列表">
              <Input
                allowClear
                prefix={<Search size={15} />}
                placeholder="搜索序号、名称或编号"
                value={query}
                onChange={(e) => search(e.target.value)}
              />
              <div className="project-doc-list">
                {!!visible.length && !target && <div className="project-doc-hint">选择需求以定位章节</div>}
                {visible.map((item) => (
                  <Button
                    key={item.id}
                    type="text"
                    href={'#req-' + item.id}
                    aria-current={item === current ? 'location' : undefined}
                    onClick={(event) => jump(event, item.id)}
                  >
                    <small>
                      {item.number}　{item.id}
                    </small>
                    {item.title}
                  </Button>
                ))}
                {!visible.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="未找到需求" />}
              </div>
            </div>
            <div role="article" aria-label={stages[stage]} className="project-doc-reader" ref={reader}>
              {items.map((item) => (
                <Chapter key={item.id} item={item} stage={stage} />
              ))}
            </div>
          </div>
        )}
      </Card>
    </div>
  )
}
