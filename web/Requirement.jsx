import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Input, Button, Descriptions, Flex, Modal, Space, Tooltip, Typography } from 'antd'
import { ChevronDown, ChevronUp, Search } from 'lucide-react'
import './requirement.css'

export function Requirement({ title, note, close, meta, entries = [], footer = null, children }) {
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(0)
  const mark = useRef(null)
  const text = typeof note === 'string' ? note : ''
  const hits = useMemo(() => {
    if (!query) return []
    const pattern = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi')
    return Array.from(text.matchAll(pattern), (match) => match.index)
  }, [query, text])
  const index = hits.length ? cursor % hits.length : 0
  const offset = hits[index]
  useEffect(() => {
    if (offset !== undefined) mark.current?.scrollIntoView({ block: 'center' })
  }, [offset])
  function move(step) {
    if (hits.length) setCursor((index + step + hits.length) % hits.length)
  }
  return (
    <Modal
      open
      centered
      title="需求原文"
      width={840}
      footer={footer}
      onCancel={close}
      styles={{ body: { maxHeight: 'calc(100dvh - 198px)', overflowY: 'auto' } }}
    >
      <Flex vertical gap={14} className="requirement-detail">
        {text && (
          <Flex align="center" justify="space-between" gap={10} wrap>
            <Space size={5}>
              <Input
                aria-label="查找原文"
                allowClear
                maxLength={20000}
                prefix={<Search size={15} />}
                placeholder="查找原文"
                value={query}
                onChange={(e) => {
                  setCursor(0)
                  setQuery(e.target.value)
                }}
                onPressEnter={(e) => move(e.shiftKey ? -1 : 1)}
                suffix={
                  query && (
                    <Typography.Text type="secondary" aria-live="polite">
                      {hits.length ? index + 1 : 0}/{hits.length}
                    </Typography.Text>
                  )
                }
              />
              {query && (
                <>
                  <Tooltip title="上一处">
                    <Button
                      aria-label="上一处"
                      disabled={hits.length < 2}
                      icon={<ChevronUp size={16} />}
                      onClick={() => move(-1)}
                    />
                  </Tooltip>
                  <Tooltip title="下一处">
                    <Button
                      aria-label="下一处"
                      disabled={hits.length < 2}
                      icon={<ChevronDown size={16} />}
                      onClick={() => move(1)}
                    />
                  </Tooltip>
                </>
              )}
            </Space>
            <Space size={16}>
              <Typography.Text type="secondary">
                {text.length.toLocaleString('zh-CN')} 个字符
              </Typography.Text>
              <Typography.Text
                copyable={{ text, icon: ['复制原文', '已复制'], tooltips: ['复制原文', '已复制'] }}
              />
            </Space>
          </Flex>
        )}
        <Descriptions column={1} bordered size="small" layout="horizontal" className="requirement-table">
          <Descriptions.Item label="标题">
            <Typography.Text strong>{title}</Typography.Text>
            {meta && (
              <div>
                <Typography.Text type="secondary">{meta}</Typography.Text>
              </div>
            )}
          </Descriptions.Item>
          <Descriptions.Item label="需求描述">
            {text ? (
              <div className="requirement-original" tabIndex={0} role="region" aria-label="业务需求全文">
                {offset === undefined ? (
                  text
                ) : (
                  <>
                    {text.slice(0, offset)}
                    <mark ref={mark}>{text.slice(offset, offset + query.length)}</mark>
                    {text.slice(offset + query.length)}
                  </>
                )}
              </div>
            ) : (
              <Typography.Text type="secondary">暂无需求描述</Typography.Text>
            )}
          </Descriptions.Item>
          {entries.map(([label, value], i) => (
            <Descriptions.Item label={label} key={i}>
              {value}
            </Descriptions.Item>
          ))}
        </Descriptions>
        {children}
      </Flex>
    </Modal>
  )
}
