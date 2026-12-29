import React, { useRef, useState } from 'react'
import { Alert, Button, Empty, Flex, Input, List, Modal, Typography } from 'antd'
import { RotateCcw, Search, Trash2 } from 'lucide-react'
import './recycle-bin.css'

const { Text } = Typography
const errors = {
  missing_section: '这条需求已不在回收站中，请刷新查看最新状态。',
  other_owner: '只能恢复本人的需求。',
  product_only: '当前工号已没有本项目的产品权限。',
  no_access: '当前工号没有访问此项目版本的权限。',
  scope_exists: '本版本已有相同编号的需求，无法覆盖。请核对需求列表。',
  login_required: '登录已过期，请重新登录后再试。',
}
const deletionKey = (entry) => entry.ticket ?? entry.id + '/' + entry.removedAt
const dateTime = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function RecycleBin({ items = [], restore }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [pending, setPending] = useState(null)
  const [notice, setNotice] = useState(null)
  const [restored, setRestored] = useState(() => new Set())
  const lock = useRef(false)

  // A refreshed snapshot can arrive after the restore response. A second deletion
  // of the same requirement gets a different timestamp and remains recoverable.
  const available = items.filter((entry) => !restored.has(deletionKey(entry)))
  const keyword = query.trim().toLowerCase()
  const results = available
    .filter(({ id, title }) => [id, title].some((value) => value?.toLowerCase().includes(keyword)))
    .sort((a, b) => b.removedAt.localeCompare(a.removedAt))

  async function recover(entry) {
    const key = deletionKey(entry)
    if (lock.current || restored.has(key)) return
    lock.current = true
    setPending(key)
    setNotice(null)
    try {
      await restore(entry.id, entry.ticket)
      setRestored((seen) => new Set(seen).add(key))
      setNotice({ type: 'success', message: '已将「' + (entry.title || entry.id) + '」恢复到需求与原型。' })
    } catch (e) {
      setNotice({
        type: 'error',
        message: errors[e?.message] || '暂时无法确认恢复结果，请检查连接并刷新需求列表后再试。',
      })
    } finally {
      lock.current = false
      setPending(null)
    }
  }

  return (
    <>
      <Button
        icon={<Trash2 size={16} />}
        onClick={() => {
          setNotice(null)
          setQuery('')
          setOpen(true)
        }}
      >
        回收站
      </Button>
      <Modal
        open={open}
        title="回收站"
        centered
        width={720}
        footer={null}
        className="recycle-bin"
        closable={!pending}
        keyboard={!pending}
        maskClosable={!pending}
        onCancel={() => {
          if (!lock.current) setOpen(false)
        }}
      >
        <Flex vertical gap={14}>
          <Text type="secondary">
            仅可恢复本版本中自己的需求。旧任务不会重启，已确认的 PRD 需复核。
          </Text>
          <Flex align="center" justify="space-between" gap={12}>
            <Input
              aria-label="搜索已删除的需求"
              placeholder="搜索需求名称或编号"
              prefix={<Search size={15} />}
              style={{ maxWidth: 300 }}
              allowClear
              disabled={!!pending}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Text type="secondary">
              {keyword ? '找到 ' : '共 '}
              {results.length} 条
            </Text>
          </Flex>
          {notice && <Alert role={notice.type === 'error' ? 'alert' : 'status'} showIcon {...notice} />}
          {results.length ? (
            <List
              className="recycle-list"
              rowKey={deletionKey}
              dataSource={results}
              renderItem={(entry) => {
                const restoring = pending === deletionKey(entry)
                return (
                  <List.Item
                    actions={[
                      <Button
                        key="restore"
                        aria-label={restoring ? '恢复中' : '恢复'}
                        loading={restoring}
                        disabled={!!pending && !restoring}
                        icon={<RotateCcw size={15} />}
                        onClick={(event) => {
                          if (event.detail < 2) recover(entry)
                        }}
                      >
                        {restoring ? '恢复中' : '恢复'}
                      </Button>,
                    ]}
                  >
                    <List.Item.Meta
                      title={entry.title || entry.id}
                      description={
                        <Flex vertical gap={2}>
                          <Text type="secondary">
                            {entry.id} · {entry.pages} 个页面 · {entry.comments} 条标注 · v{entry.revision}
                          </Text>
                          <Text type="secondary">删除于 {dateTime.format(new Date(entry.removedAt))}</Text>
                        </Flex>
                      }
                    />
                  </List.Item>
                )
              }}
            />
          ) : (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description={!available.length ? '当前版本暂无可恢复的需求' : '没有匹配的需求'}
            />
          )}
        </Flex>
      </Modal>
    </>
  )
}
