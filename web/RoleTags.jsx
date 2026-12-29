import React, { useState } from 'react'
import { Tag, Tooltip } from 'antd'
import './role-tags.css'

const labels = {
  pm: '项目经理',
  product: '产品经理',
  front: '前端',
  back: '后端',
  ui: 'UI',
  devtest: '研发自测',
}

export function RoleTags({ values, highlight }) {
  const [open, setOpen] = useState(false)
  const assigned = new Set(values ?? [])
  const roles = Object.keys(labels).filter((role) => assigned.has(role))
  if (!roles.length) return null

  function chip(role) {
    return (
      <Tag className="role-chip" data-role={role} bordered={false} key={role}>
        {labels[role]}
      </Tag>
    )
  }

  if (roles.length === 1) return chip(roles[0])
  const title = roles.map((role) => labels[role]).join('、')
  return (
    <Tooltip
      title={title}
      trigger={['hover', 'focus']}
      open={open}
      onOpenChange={setOpen}
      mouseEnterDelay={0.16}
    >
      <span
        className="role-chips"
        tabIndex={0}
        role="group"
        aria-label={'兼任角色　' + title}
        onKeyDown={(event) => {
          if (open && event.key === 'Escape') {
            event.stopPropagation()
            setOpen(false)
          }
        }}
      >
        {chip(roles.includes(highlight) ? highlight : roles[0])}
        <Tag className="role-chip role-overflow" bordered={false}>
          +{roles.length - 1}
        </Tag>
      </span>
    </Tooltip>
  )
}
