import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  App,
  Badge,
  Button,
  Card,
  Empty,
  Flex,
  Image,
  Input,
  Modal,
  Select,
  Spin,
  Tag,
  Typography,
  Upload,
  Switch,
} from 'antd'
import { CloudUploadOutlined, PictureOutlined, SearchOutlined } from '@ant-design/icons'
import './designs.css'
const { Text } = Typography
const time = (v) => new Date(v.at).toLocaleString('zh-CN', { hour12: false })
function Frame({ api, id, revision, thumb = false }) {
  const host = useRef(null)
  const [src, set] = useState('')
  useEffect(() => {
    let live = true,
      url
    set('')
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((x) => x.isIntersecting)) return
      observer.disconnect()
      api('image', { id, revision })
        .then(({ ext, data }) => {
          if (!live) return
          const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
          url = URL.createObjectURL(new Blob([bytes], { type: 'image/' + (ext === 'jpg' ? 'jpeg' : ext) }))
          set(url)
        })
        .catch(() => live && set('error'))
    })
    observer.observe(host.current)
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
      observer.disconnect()
    }
  }, [api, id, revision])
  return (
    <div ref={host} className={thumb ? 'ui-thumb' : 'ui-preview'}>
      {!src ? (
        <Spin />
      ) : src === 'error' ? (
        '未能读取图片'
      ) : (
        <Image key={revision} src={src} preview={!thumb} alt={'设计稿 V' + revision} />
      )}
    </div>
  )
}
const scopeName = (x) => x.prototype?.title || x.title || x.id
export function Designs({ a, doc, selection }) {
  const { message } = App.useApp()
  const [state, set] = useState(null),
    [filter, scope] = useState(''),
    [query, search] = useState('')
  const [active, open] = useState(null),
    [compare, toggle] = useState(false),
    [version, pick] = useState(0)
  const [adding, modal] = useState(false),
    [target, assign] = useState(''),
    [files, choose] = useState([]),
    [saving, busy] = useState(false)
  const no = selection.project.projectNo,
    v = selection.version.id
  const api = useCallback(
    (action, args = {}) => a.api('design', { projectNo: no, projectVersion: v, action, ...args }),
    [no, v, a.api],
  )
  const refresh = useCallback(
    () =>
      api('list')
        .then(set)
        .catch(() => message.error('无法读取设计稿')),
    [api, message],
  )
  useEffect(() => {
    refresh()
    const timer = setInterval(() => {
      if (!document.hidden) refresh()
    }, 20000)
    return () => clearInterval(timer)
  }, [refresh, doc.edition])
  const options = [...doc.boards, ...doc.sections].map((r) => ({ value: r.id, label: scopeName(r) }))
  const name = (id) => options.find((r) => r.value === id)?.label || '项目通用'
  const show = async (r) => {
    try {
      const { versions } = await api('history', { id: r.id })
      open({ ...r, versions })
      pick(versions[0].revision)
      toggle(false)
      await api('seen', { id: r.id, revision: versions[0].revision })
      refresh()
      window.PatrolUI.refresh()
    } catch {
      message.error('设计稿已变化，请刷新')
    }
  }
  async function upload() {
    busy(true)
    let added = 0,
      skipped = 0
    const failed = []
    const names = new Set()
    for (const f of files) {
      try {
        const title = f.name
          .trim()
          .normalize('NFC')
          .replace(/\.(png|jpe?g|webp)$/i, '')
          .toLowerCase()
        if (names.has(title) || f.size > 4 * 1024 * 1024 || !title) throw Error()
        names.add(title)
        const data = await new Promise((resolve, reject) => {
          const reader = new FileReader()
          reader.onerror = reject
          reader.onload = () => resolve(reader.result.split(',')[1])
          reader.readAsDataURL(f.originFileObj || f)
        })
        const existing = state.items.find((t) => t.title.toLowerCase() === title && t.requirement === target)
        const r = await api('put', {
          name: f.name,
          data,
          requirement: target,
          revision: existing?.revision || 0,
        })
        if (r.step === 'unchanged') skipped++
        else added++
      } catch {
        failed.push(f)
      }
    }
    busy(false)
    choose(failed)
    await refresh()
    window.PatrolUI.refresh()
    if (failed.length) message.warning(failed.length + ' 张未上传，请检查重名、文件大小和版本')
    else {
      modal(false)
      scope(target)
      search('')
      message.success('已保存 ' + added + ' 张' + (skipped ? '，跳过 ' + skipped + ' 张相同图片' : ''))
    }
  }
  const results =
    state?.items.filter(
      (t) =>
        (!filter || t.requirement === filter) &&
        [t.title, name(t.requirement)].join(' ').toLowerCase().includes(query.toLowerCase().trim()),
    ) || []
  const render = (v) => (
    <div key={v.revision} style={{ flex: 1, minWidth: 0 }}>
      <Flex align="center" gap={8} wrap style={{ marginBottom: 10 }}>
        <Tag color="blue">V{v.revision}</Tag>
        <Text type="secondary">
          {v.source === 'pixso' ? 'Pixso 同步' : v.author} · {time(v)}
        </Text>
      </Flex>
      <Frame id={active.id} revision={v.revision} api={api} />
    </div>
  )
  return (
    <Card loading={!state}>
      <Flex align="center" wrap gap={12} style={{ marginBottom: 22 }}>
        <Input
          prefix={<SearchOutlined />}
          allowClear
          value={query}
          onChange={(e) => search(e.target.value)}
          style={{ width: 260 }}
          placeholder="搜索页面或需求"
        />
        <Select
          value={filter}
          onChange={scope}
          style={{ width: 210 }}
          options={[{ value: '', label: '全部需求' }, ...options]}
        />
        <Text type="secondary" style={{ marginRight: 'auto' }}>
          {results.length} 张设计稿
        </Text>
        {state?.canWrite && (
          <Button
            type="primary"
            aria-label="上传设计稿"
            icon={<CloudUploadOutlined />}
            onClick={() => {
              assign(filter)
              choose([])
              modal(true)
            }}
          >
            上传设计稿
          </Button>
        )}
      </Flex>
      {!results.length ? (
        <Empty
          image={<PictureOutlined style={{ fontSize: 50, color: '#a9aed4' }} />}
          imageStyle={{ height: 58 }}
          description={filter || query ? '没有匹配的设计稿' : '暂无高保真设计稿'}
        />
      ) : (
        <div className="ui-frames">
          {results.map((t) => (
            <Card
              key={t.id}
              hoverable
              className="ui-frame"
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter') show(t)
              }}
              onClick={() => show(t)}
              cover={<Frame api={api} id={t.id} revision={t.revision} thumb />}
            >
              <Flex gap={8} align="center">
                <Badge dot={t.unread} color="#695ae1" />
                <Text strong ellipsis>
                  {t.title}
                </Text>
                <Tag bordered={false} color="purple">
                  V{t.revision}
                </Tag>
              </Flex>
              <Text type="secondary" ellipsis>
                {name(t.requirement)} · {t.source === 'pixso' ? 'Pixso' : t.author} · {time(t)}
              </Text>
            </Card>
          ))}
        </div>
      )}
      <Modal
        title="上传设计稿"
        open={adding}
        onCancel={() => !saving && modal(false)}
        confirmLoading={saving}
        okText="上传"
        okButtonProps={{ disabled: !files.length }}
        onOk={upload}
      >
        <Flex vertical gap={16}>
          <Select
            aria-label="关联需求"
            disabled={saving}
            value={target}
            onChange={assign}
            options={[{ value: '', label: '项目通用（不关联需求）' }, ...options]}
          />
          <Upload.Dragger
            multiple
            disabled={saving}
            accept=".png,.jpg,.jpeg,.webp"
            beforeUpload={() => false}
            fileList={files}
            onChange={(v) => choose(v.fileList)}
          >
            <p className="ant-upload-drag-icon">
              <CloudUploadOutlined />
            </p>
            <p>拖入或选择多张图片</p>
            <Text type="secondary">PNG、JPG、WebP，每张最多 4 MB。同一需求下同名图片保留历史版本。</Text>
          </Upload.Dragger>
        </Flex>
      </Modal>
      {active && (
        <Modal open title={active.title} width="88vw" footer={null} onCancel={() => open(null)}>
          <Flex align="center" gap={16} style={{ marginBottom: 16 }}>
            <Text style={{ marginRight: 'auto' }}>{name(active.requirement)}</Text>
            <Select
              style={{ width: 210 }}
              aria-label="设计稿历史"
              value={version}
              options={active.versions.map((t) => ({
                label: 'V' + t.revision + ' · ' + time(t),
                value: t.revision,
              }))}
              onChange={(v) => {
                pick(v)
                if (v === 1) toggle(false)
              }}
            />
            {version > 1 && (
              <>
                <Switch checked={compare} onChange={toggle} aria-label="对比上版" />
                对比上版
              </>
            )}
          </Flex>
          <Flex gap={16}>
            {compare && render(active.versions.find((t) => t.revision === version - 1))}
            {render(active.versions.find((t) => t.revision === version))}
          </Flex>
        </Modal>
      )}
    </Card>
  )
}
