import React, { useEffect, useState } from 'react'
import { Button, Tooltip } from 'antd'
import { Mic, Square } from 'lucide-react'
import './voice-input.css'

// The same recorder handles clicks and hold-to-talk. Let status.js own the
// selection, focus and project lease, including when a modal is unmounted.
export function VoiceButton({ input, disabled }) {
  const [active, setActive] = useState(false)
  const field = () => input.current?.resizableTextArea?.textArea
  useEffect(() => {
    const el = field()
    if (!el) return
    const sync = () => setActive(el.dataset.dictating === 'yes')
    const observer = new MutationObserver(sync)
    observer.observe(el, { attributes: true, attributeFilter: ['data-dictating'] })
    sync()
    return () => observer.disconnect()
  }, [input])
  const label = active ? '停止并转写' : '语音输入'
  return (
    <Tooltip title={active ? '停止并转写 · Esc 取消' : '点击说话，也可按住右 Alt'}>
      <Button
        type="text"
        htmlType="button"
        shape="circle"
        className="voice-input-btn"
        disabled={disabled}
        aria-label={label}
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => field()?.dispatchEvent(new CustomEvent('patrol:mic', { bubbles: true }))}
        icon={active ? <Square size={13} fill="currentColor" /> : <Mic size={16} />}
      />
    </Tooltip>
  )
}
