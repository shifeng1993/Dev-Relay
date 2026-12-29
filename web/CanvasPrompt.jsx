import React, { useEffect, useRef, useState } from 'react'
import { Button, Input, Upload, Tooltip } from 'antd'
import { ArrowUp, ImagePlus, X } from 'lucide-react'
import { VoiceButton } from './VoiceInput'
import './canvas-prompt.css'

// Re-encode in the browser so the preview and model see the same orientation,
// without the original file name, metadata or a remote image URL.
async function prepare(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw Error('请使用 PNG、JPG 或 WebP 图片')
  if (file.size > 12 * 1024 * 1024) throw Error('请选择 12 MB 以内的图片')
  const bitmap = await createImageBitmap(file).catch(() => null)
  if (!bitmap) throw Error('图片无法读取，请换一张截图')
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    let scale = Math.min(1, 1920 / Math.max(bitmap.width, bitmap.height))
    let blob
    for (const quality of [0.92, 0.86, 0.78, 0.72]) {
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
      if (blob && blob.size <= 1300000) break
      scale *= 0.8
    }
    if (!blob || blob.size > 1300000) throw Error('请裁剪图片后再试')
    const size = canvas.width + ' × ' + canvas.height
    canvas.width = canvas.height = 96
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, 96, 96)
    ctx.drawImage(bitmap, 0, 0, 96, 96)
    const pixels = ctx.getImageData(0, 0, 96, 96).data
    const palette = new Map()
    let dark = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]]
      if (Math.max(...rgb) < 115) dark++
      if (Math.max(...rgb) - Math.min(...rgb) < 45 || Math.min(...rgb) > 174) continue
      const bucket = rgb.map((v) => v >> 5).join()
      const entry = palette.get(bucket) ?? { count: 0, rgb }
      entry.count++
      palette.set(bucket, entry)
    }
    const best = Array.from(palette.values()).sort((a, b) => b.count - a.count)[0]
    const accent = best && '#' + best.rgb.map((v) => v.toString(16).padStart(2, '0')).join('')
    return { blob, size, accent, dark: dark > 96 * 96 * 0.23 }
  } finally {
    bitmap.close()
  }
}

function encode(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('无法读取参考图'))
    reader.onload = () => resolve(reader.result.split(',')[1])
    reader.readAsDataURL(blob)
  })
}

const colors = {
  蓝: '#2563eb',
  紫: '#7048dc',
  绿: '#079669',
  橙: '#ec701f',
  红: '#d93c55',
  青: '#0891a6',
}
function localPlan(text, photo) {
  const color = text.match(/#[0-9a-f]{6}\b/i)?.[0] || colors[text.match(/([蓝紫绿橙红青])色/)?.[1]]
  const style = /卡片|分栏|浅绿/.test(text)
    ? 'mint'
    : /紧凑|深色|深蓝/.test(text)
      ? 'ink'
      : /简洁|表格|浅色/.test(text)
        ? 'paper'
        : null
  const title = text
    .match(/标题(?:改成|改为|换成|设为|[：:])\s*[“「"]?([^，。；\n”」"]{1,36})(?:[”」"，。；\n]|$)/)?.[1]
    ?.trim()
  return { text, style: style ?? (photo?.dark ? 'ink' : null), color: color || photo?.accent, title }
}

export default function CanvasPrompt({
  win,
  model,
  host,
  draft,
  update,
  generate,
  whole,
  continuing,
  composer,
}) {
  const [text, setText] = useState(draft.text)
  const [photo, setPhoto] = useState(draft.photo)
  const [preview, setPreview] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [over, setOver] = useState(false)
  const input = useRef()
  const root = useRef()
  const ticket = useRef(0)
  useEffect(() => {
    if (!photo) {
      setPreview('')
      return
    }
    const url = URL.createObjectURL(photo.blob)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photo])
  function change(value, image) {
    setError('')
    setText(value)
    setPhoto(image)
    update({ text: value, photo: image })
  }
  React.useImperativeHandle(composer, () => ({
    insert(example, selection) {
      if (busy || text.trim()) return
      change(example, photo)
      requestAnimationFrame(() => {
        const area = input.current?.resizableTextArea?.textArea
        if (!area || area.value !== example) return
        const start = selection ? example.lastIndexOf(selection) : example.length
        input.current.focus()
        area.setSelectionRange(start, start + (selection?.length ?? 0))
      })
    },
  }))
  async function attach(file) {
    const seq = ++ticket.current
    setBusy(true)
    setError('')
    try {
      const data = await prepare(file)
      if (ticket.current !== seq || !root.current?.isConnected) return
      change(draft.text, data)
      input.current?.focus()
    } catch (e) {
      if (seq === ticket.current) setError(e.message)
    } finally {
      if (seq === ticket.current) setBusy(false)
    }
  }
  useEffect(() => {
    const allowed = () =>
      root.current?.isConnected &&
      !root.current.closest('[inert]') &&
      !win.querySelector('dialog[open],.ant-modal-wrap:not([style*="display: none"])')
    const paste = (e) => {
      const file = Array.from(e.clipboardData.files).find((f) => f.type.startsWith('image/'))
      if (
        file &&
        allowed() &&
        (!e.target.closest('textarea,input,[contenteditable]') || root.current.contains(e.target))
      ) {
        e.preventDefault()
        attach(file)
      }
    }
    const drag = (e) => {
      if (!allowed() || !e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (e.type === 'drop') {
        setOver(false)
        if (e.dataTransfer.files[0]) attach(e.dataTransfer.files[0])
      } else setOver(true)
    }
    const leave = (e) => {
      if (!win.contains(e.relatedTarget)) setOver(false)
    }
    win.addEventListener('paste', paste)
    win.addEventListener('dragover', drag)
    win.addEventListener('drop', drag)
    win.addEventListener('dragleave', leave)
    return () => {
      ticket.current++
      win.removeEventListener('paste', paste)
      win.removeEventListener('dragover', drag)
      win.removeEventListener('drop', drag)
      win.removeEventListener('dragleave', leave)
    }
  }, [win, draft])
  async function submit() {
    if (busy || (!text.trim() && !photo)) return
    setBusy(true)
    setError('')
    try {
      const brief = text.trim().replace(/\s+/g, ' ')
      if (!model) await generate({ local: localPlan(brief, photo) })
      else
        await generate({
          brief: brief || '参考图片重新设计所选范围，保留业务含义与已锁定的组件。',
          image: photo ? await encode(photo.blob) : undefined,
        })
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const action = continuing ? '继续改稿' : '生成方案'
  const upload = photo ? '替换图片' : '添加图片'
  const details = model
    ? '发送至 ' +
      model +
      (host ? '（' + host + '）' : '') +
      '，包含要求、需求原文、' +
      (whole ? '全部画板' : '当前画板') +
      (photo ? '和参考图' : '')
    : '支持改标题、样式和页面跳转' + (photo ? '，参考图只用于提取配色' : '')
  return (
    <div className="cp" ref={root}>
      <div className={'cp-box' + (over ? ' cp-over' : '')}>
        {photo && (
          <div className="cp-photo">
            {preview && <img src={preview} alt="参考图预览" />}
            <span>
              参考图<small>{photo.size}</small>
            </span>
            <Button
              type="text"
              aria-label="移除参考图"
              icon={<X size={15} />}
              disabled={busy}
              onClick={() => change(text, null)}
            />
          </div>
        )}
        <Input.TextArea
          ref={input}
          autoFocus={!!win.closest?.('.journey')}
          variant="borderless"
          aria-label="描述改稿要求"
          aria-keyshortcuts="Alt"
          value={text}
          maxLength={2000}
          readOnly={busy}
          autoSize={{ maxRows: 7 }}
          onChange={(e) => change(e.target.value, photo)}
          placeholder={
            over ? '松开添加参考图' : continuing ? '继续描述要调整的地方…' : '描述改动，或粘贴参考图…'
          }
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="cp-row">
          <Upload
            showUploadList={false}
            accept="image/png,image/jpeg,image/webp"
            disabled={busy}
            beforeUpload={(file) => {
              attach(file)
              return false
            }}
          >
            <Tooltip placement="topRight" title={upload + ' · 支持粘贴或拖入 PNG、JPG、WebP'}>
              <Button
                type="text"
                shape="circle"
                className="cp-attach"
                aria-label={upload}
                disabled={busy}
                icon={<ImagePlus size={18} />}
              />
            </Tooltip>
          </Upload>
          <span className="cp-voice-hint">
            {text.length >= 1800 ? (
              text.length + '/2000'
            ) : (
              <>
                按住 <kbd>右 Alt</kbd> 说话
              </>
            )}
          </span>
          <VoiceButton input={input} disabled={busy} />
          <Tooltip
            placement="topRight"
            title={
              <>
                {action} · Enter 发送，Shift + Enter 换行
                <br />
                {details}
              </>
            }
          >
            <Button
              type="primary"
              shape="circle"
              aria-label={action}
              className="cp-submit"
              icon={<ArrowUp size={18} strokeWidth={2.3} />}
              onClick={submit}
              disabled={!text.trim() && !photo}
              loading={busy}
            />
          </Tooltip>
        </div>
      </div>
      {model ? (
        <Tooltip placement="topRight" title={details}>
          <div className="cp-footnote" tabIndex={0}>
            发送给 {model} · 含需求、{whole ? '全部画板' : '当前画板'}
            {photo ? '和参考图' : ''}
          </div>
        </Tooltip>
      ) : (
        photo && <div className="cp-footnote">仅在本地提取参考图配色</div>
      )}
      {error && (
        <div className="cp-error" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
