import React, { useEffect, useState } from 'react'
import { App, Alert, Button, Flex, InputNumber, Select, Space, Spin, Typography, Upload } from 'antd'
import { FileSpreadsheet } from 'lucide-react'

export function PrdPicker({ onPick, replace = false, disabled = false }) {
  if (!replace)
    return (
      <Upload.Dragger
        accept=".xls,.xlsx"
        maxCount={1}
        showUploadList={false}
        disabled={disabled}
        beforeUpload={(file) => {
          onPick(file)
          return Upload.LIST_IGNORE
        }}
        style={{ padding: '32px 24px', borderRadius: 14, background: '#f8f9ff' }}
      >
        <FileSpreadsheet size={38} color="#6357e7" />
        <Typography.Title level={5}>拖入 Excel 文件，或点击选择</Typography.Title>
        <Typography.Text type="secondary">支持 .xlsx、.xls，最大 8 MB</Typography.Text>
        <div style={{ marginTop: 20 }}>本地预览工作表，确认后只提交选中的需求正文。</div>
      </Upload.Dragger>
    )
  return (
    <Upload
      accept=".xlsx,.xls"
      maxCount={1}
      disabled={disabled}
      showUploadList={false}
      beforeUpload={(file) => {
        onPick(file)
        return Upload.LIST_IGNORE
      }}
    >
      <Button
        type={replace ? 'link' : 'default'}
        disabled={disabled}
        icon={<FileSpreadsheet size={16} />}
        title="选择 Excel 文件（.xlsx 或 .xls，最多 8 MB）"
      >
        {replace ? '更换文件' : '导入 PRD'}
      </Button>
    </Upload>
  )
}

function preview(sheets, selected, range) {
  return sheets
    .flatMap(({ name, lines }, i) => {
      if (!selected.includes(i)) return []
      const text = lines
        .filter(([n]) => n >= (range[0] ?? 1) && n <= (range[1] ?? Infinity))
        .map(([, text]) => text)
        .join('\n')
      return text ? ['【' + name + '】\n' + text] : []
    })
    .join('\n\n')
}

// A file belongs only to this import dialog. The Hub receives the reviewed text.
export function ExcelSource({ file, form, busy, onPick, onPreview }) {
  const { modal } = App.useApp()
  const [sheets, setSheets] = useState([])
  const [error, setError] = useState('')
  const [selected, setSelected] = useState([0])
  const [range, setRange] = useState([])
  useEffect(() => {
    if (!/\.xlsx?$/i.test(file.name) || file.size > 8 * 1024 * 1024) {
      setError('请选择不超过 8 MB 的 .xlsx 或 .xls 文件。')
      return
    }
    let worker, timer
    function stop() {
      clearTimeout(timer)
      worker?.terminate()
    }
    function fail(message) {
      stop()
      setError(message)
    }
    try {
      worker = new Worker('/excel-worker.js')
      timer = setTimeout(() => fail('解析时间过长，请精简工作簿后重试。'), 16000)
      worker.onerror = () => fail('解析器加载失败，请检查 Hub 连接。')
      worker.onmessage = ({ data }) => {
        stop()
        if (!data.sheets?.length) return setError(data.error || '未找到有文字的可见工作表。')
        setSheets(data.sheets)
        form.setFieldValue(
          'title',
          file.name
            .replace(/\.xlsx?$/i, '')
            .trim()
            .slice(0, 36),
        )
        onPreview(preview(data.sheets, [0], []))
      }
      worker.postMessage(file)
    } catch {
      fail('浏览器未能启动 Excel 解析器。')
    }
    return stop
  }, [file, form, onPreview])
  const single = selected.length === 1 ? sheets[selected[0]] : null
  function change(next, rows) {
    const apply = () => {
      setSelected(next)
      setRange(rows)
      onPreview(preview(sheets, next, rows))
    }
    if (form.getFieldValue('note') === preview(sheets, selected, range)) return apply()
    modal.confirm({
      title: '更新正文预览？',
      content: '调整工作表或行范围会替换你修改过的正文。',
      cancelText: '保留修改',
      okText: '更新预览',
      onOk: apply,
    })
  }
  return (
    <Flex vertical gap={10} style={{ marginBottom: 16 }}>
      <Flex justify="space-between" align="center" gap={12}>
        <Typography.Text ellipsis={{ tooltip: file.name }} strong>
          {file.name}
        </Typography.Text>
        <PrdPicker replace disabled={busy} onPick={onPick} />
      </Flex>
      {error ? (
        <Alert showIcon type="warning" message={error} />
      ) : !sheets.length ? (
        <Spin />
      ) : (
        <>
          <Flex align="center" gap={12} wrap>
            <Select
              mode="multiple"
              aria-label="选择工作表"
              style={{ flex: '1 1 240px' }}
              maxTagCount={2}
              value={selected}
              placeholder="选择工作表"
              options={sheets.map((s, i) => ({ label: s.name, value: i }))}
              onChange={(v) => change(v, [])}
            />
            {single && (
              <Space size={6}>
                <Typography.Text type="secondary">行范围</Typography.Text>
                {['起始行', '结束行'].map((label, i) => {
                  const max = single.lines.at(-1)[0]
                  return (
                    <React.Fragment key={label}>
                      {i === 1 && '至'}
                      <InputNumber
                        aria-label={label}
                        precision={0}
                        min={1}
                        max={max}
                        value={range[i] ?? (i ? max : 1)}
                        onChange={(n) => change(selected, i ? [range[0], n] : [n, range[1]])}
                      />
                    </React.Fragment>
                  )
                })}
              </Space>
            )}
          </Flex>
          <Typography.Text type="secondary">
            仅在本机读取文字和计算结果，忽略图片与附件。
          </Typography.Text>
        </>
      )}
    </Flex>
  )
}
