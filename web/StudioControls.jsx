import CanvasPrompt from './CanvasPrompt.jsx'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { Button, Collapse, ConfigProvider, Input, InputNumber, Select, Upload } from 'antd'
import { FileUp } from 'lucide-react'

// The studio retains layout, undo, drag and pointer state. Each property sheet
// owns its controls until the editor replaces that sheet or closes the dialog.
export function studioControls(win) {
  const roots = new Map()
  const observer = new MutationObserver((records) => {
    if (!records.some((r) => r.removedNodes.length)) return
    for (const [slot, root] of roots) {
      if (!win.contains(slot)) {
        roots.delete(slot)
        root.unmount()
      }
    }
  })
  observer.observe(win, { childList: true, subtree: true })
  const popup = (node) => node?.closest('dialog') || win
  function mount(host, control, query) {
    const slot = document.createElement('span')
    slot.className = 'pa-control'
    host.append(slot)
    const root = createRoot(slot)
    roots.set(slot, root)
    flushSync(() =>
      root.render(
        <ConfigProvider
          getPopupContainer={popup}
          theme={{ token: { colorPrimary: '#5746e8', borderRadius: 8, colorText: '#1b2030' } }}
          button={{ autoInsertSpace: false }}
          wave={{ disabled: true }}
        >
          {control}
        </ConfigProvider>,
      ),
    )
    return slot.querySelector(query)
  }
  return {
    prompt(host, options) {
      mount(host, <CanvasPrompt win={win} {...options} />, '.cp')
    },
    fold(host, label, cls) {
      // The studio reads all field values even when the group has never opened.
      return mount(
        host,
        <Collapse
          ghost
          size="small"
          className={'pa-fold ' + cls}
          expandIconPosition="end"
          items={[
            { key: 'fields', label, forceRender: true, children: <div className="pa-fold-content" /> },
          ]}
        />,
        '.pa-fold-content',
      )
    },
    number(host, label, initial, apply, disabled) {
      // Rerendering the inspector on every keystroke would steal focus and
      // prevent typing negative numbers. Commit once on blur or an explicit step.
      let committed = false
      const commit = (value) => {
        if (disabled || committed || value == null || !Number.isFinite(value)) return
        if (Math.round(value) === initial) return
        committed = true
        apply(Math.round(value))
      }
      const input = mount(
        host,
        <InputNumber
          aria-label={label}
          defaultValue={initial}
          precision={0}
          disabled={disabled}
          onStep={commit}
          onBlur={(event) => {
            const node = event.target
            if (!node.value.trim() || !Number.isFinite(Number(node.value))) {
              node.value = String(initial)
              return
            }
            commit(Number(node.value))
          }}
          onPressEnter={(event) => {
            if (!event.nativeEvent.isComposing) event.target.blur()
          }}
        />,
        'input',
      )
      input.dataset.initial = input.value
      return input
    },
    field(host, area = false, cls = '') {
      return area
        ? mount(host, <Input.TextArea className={cls} />, 'textarea')
        : mount(host, <Input className={cls} />, 'input')
    },
    select(host, options, initial, onChange, disabled) {
      let value = initial
      mount(
        host,
        <Select
          aria-label={host.textContent}
          disabled={disabled}
          options={options}
          defaultValue={value}
          style={{ width: '100%' }}
          onChange={(v) => {
            value = v
            onChange?.(v)
          }}
        />,
        '.ant-select',
      )
      return {
        get value() {
          return value
        },
        get label() {
          return options.find((o) => o.value === value)?.label
        },
      }
    },
    upload(host, accept, onFile) {
      mount(
        host,
        <Upload
          accept={accept}
          showUploadList={false}
          beforeUpload={(file) => {
            onFile(file)
            return false
          }}
        >
          <Button icon={<FileUp size={16} />}>选择组件文档</Button>
        </Upload>,
        'button',
      )
    },
    button(host, label, run, cls) {
      return mount(
        host,
        <Button type="text" className={cls} onClick={run}>
          {label}
        </Button>,
        'button',
      )
    },
    dispose() {
      observer.disconnect()
      for (const root of roots.values()) root.unmount()
      roots.clear()
    },
  }
}
