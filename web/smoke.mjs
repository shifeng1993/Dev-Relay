import { utils, write } from '@e965/xlsx'
// Local regression suite. Use an isolated LDAP fixture and a throwaway test account.
// No writes go to the user's running Hub, production directory or browser profile.
import assert from 'node:assert/strict'
import { mkdtemp, rm, realpath, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createServer } from 'node:net'
import { createServer as httpServer } from 'node:http'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import WebSocket from '../pilot/live/vendor/ws/index.cjs'
import { gzipSync, gunzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'

const {
  PATROL_SMOKE_STAFF: staff,
  PATROL_SMOKE_PASSWORD: password,
  PATROL_SMOKE_DIRECTORY: directory,
  CHROME_PATH: executablePath,
} = process.env
assert(staff && password && directory && executablePath, 'See web/README.md for test fixture parameters')
assert.equal(
  new URL(JSON.parse(await readFile(directory, 'utf8')).url).hostname,
  '127.0.0.1',
  'Use local LDAP fixture only',
)
const home = await realpath(await mkdtemp(join(tmpdir(), 'patrol-ui-')))
const cmd = fileURLToPath(new URL('../run.mjs', import.meta.url))
const env = {
  ...process.env,
  PATROL21_HOME: home,
  PATROL_MODEL_CATALOG: '',
  PATROL_AGENT_CATALOG: join(home, 'mock-vision.json'),
  PATROL_ASR_ADAPTER: '',
  PATROL_EDIT_CONFIG: '',
}
delete env.PATROL_SMOKE_PASSWORD
const cli = (...args) =>
  promisify(execFile)(process.execPath, [cmd, ...args], {
    cwd: home,
    env,
    timeout: 20000,
  })
const probe = createServer()
probe.listen(0, '127.0.0.1')
await once(probe, 'listening')
const port = String(probe.address().port)
await new Promise((r) => probe.close(r))
let started, browser, gateway
const token = randomUUID()
const seen = []
const model = httpServer(async (req, res) => {
  let raw = ''
  for await (const chunk of req) raw += chunk
  const { messages } = JSON.parse(raw)
  const parts = messages[1].content
  const data = JSON.parse(typeof parts === 'string' ? parts : parts[0].text)
  const jpeg = parts[1]?.image_url?.url
  seen.push({
    key: req.headers.authorization === 'Bearer ' + token,
    image: jpeg?.startsWith('data:image/jpeg;base64,/9j/'),
    brief: data.brief,
    previousTitle: data.prototype.pages.find((pg) => pg.id === data.focusPage)?.title,
  })
  if (seen.length === 1) {
    res.writeHead(400)
    res.end()
    return
  }
  const pg = data.prototype.pages.find((t) => t.id === data.focusPage)
  pg.title = seen.length === 3 ? '演示改稿终版' : '演示改稿结果'
  pg.type = 'form'
  pg.inputs = [{ label: '下载名称', required: true }]
  pg.elements = [{ id: 'extra-detail', kind: 'alert', text: '请核对下载内容' }]
  pg.appearance = { primary: '#197e44', radius: 10, density: 'compact' }
  res.end(
    JSON.stringify({
      choices: [{ message: { content: JSON.stringify(data.prototype) } }],
    }),
  )
})
const streamKeys = []
const speechService = new WebSocket.WebSocketServer({
  server: model,
  path: '/sauc',
})
speechService.on('connection', (ws, req) => {
  streamKeys.push(req.headers['x-api-key'])
  let frames = 0
  ws.on('message', (bytes) => {
    const seq = bytes.readInt32BE(4)
    assert.equal(Math.abs(seq), ++frames)
    const pcm = gunzipSync(bytes.subarray(12))
    if (seq === 1) {
      assert.equal(JSON.parse(pcm).audio.rate, 16000)
      return
    }
    const end = seq < 0
    const text = end ? '流式听写结果' : '正在说话'
    const body = gzipSync(
      JSON.stringify({
        result: { text, utterances: [{ text, definite: end, start_time: 0 }] },
      }),
    )
    const header = Buffer.from([17, end ? 147 : 145, 17, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    header.writeInt32BE(seq, 4)
    header.writeUInt32BE(body.length, 8)
    ws.send(Buffer.concat([header, body]))
  })
})
try {
  model.listen(0, '127.0.0.1')
  await once(model, 'listening')
  env.PATROL_ASR_STREAM_URL = 'ws://127.0.0.1:' + model.address().port + '/sauc'
  await writeFile(
    env.PATROL_AGENT_CATALOG,
    JSON.stringify([
      {
        model: 'Vision-Test',
        endpoint: 'http://127.0.0.1:' + model.address().port,
        scopes: ['PRD-002/R1'],
      },
    ]),
  )
  const gitToken = randomUUID()
  const gitSource = { repository: 'git.example/team/alert', branch: 'main' }
  env.PATROL_GIT_HOOKS = join(home, 'hooks.json')
  await writeFile(
    env.PATROL_GIT_HOOKS,
    JSON.stringify([
      {
        projectNo: 'PRD-001',
        projectVersion: 'R15',
        ...gitSource,
        token: gitToken,
      },
    ]),
  )
  await cli('init', '127.0.0.1', port)
  if (process.env.PATROL_SMOKE_NGINX) {
    gateway = await (await import('./test-gateway.mjs')).gateway(home, port, cmd)
    const ready = await cli('deploy','--public-url',gateway.url,'--directory',resolve(directory),'--admin',staff)
    started = true
    assert.equal(JSON.parse(ready.stdout).mcp, gateway.url + '/mcp')
    await gateway.check()
  } else {
    const ready = await cli('deploy','--direct','--ip','127.0.0.1','--directory',resolve(directory),'--admin',staff)
    started = true
    assert.equal(JSON.parse(ready.stdout).web, 'http://127.0.0.1:' + port + '/')
  }
  await cli('book', 'PRD-001', 'R15', '巡检与运营协同')
  await cli('solo', 'PRD-001', staff)
  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: [...(gateway?['--ignore-certificate-errors-spki-list='+process.env.PATROL_SMOKE_SPKI]:[]),'--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  })
  const p = await browser.newPage({ viewport: { width: 1366, height: 768 } })
  p.setDefaultTimeout(8000)
  await p.addInitScript(() => {
    window.SpeechRecognition = class LocalSpeech {
      static async available() {
        return 'available'
      }
      get processLocally() {
        return true
      }
      set processLocally(v) {}
      start() {}
      stop() {
        const r = Object.assign([{ transcript: '语音改稿' }], {
          isFinal: true,
        })
        this.onresult?.({ resultIndex: 0, results: [r] })
        if (window.delayRecognition) window.finishRecognition = () => this.onend?.()
        else this.onend?.()
      }
      abort() {}
    }
  })
  const dictate = async (el, cancel = false) => {
    await el.focus()
    await p.keyboard.down('AltRight')
    try {
      await p.locator('[data-dictating=yes]').waitFor({ timeout: 2400 })
      if (cancel) await p.keyboard.press('Escape')
    } finally {
      await p.keyboard.up('AltRight')
    }
    await p.locator('[data-dictating=yes]').waitFor({ state: 'hidden' })
  }
  const clickDictate = async (el, cancel = false) => {
    const mic = p.locator('.bs-side .cp .voice-input-btn')
    await mic.click()
    await p.locator('[data-dictating=yes]').waitFor({ timeout: 2200 })
    if (cancel) await p.keyboard.press('Escape')
    else await mic.click()
    await p.locator('[data-dictating=yes]').waitFor({ state: 'hidden' })
  }
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const url = (gateway?.url ?? 'http://127.0.0.1:' + port) + '/'
  p.on('request', (req) => {
    if (!req.url().startsWith(url) && /^https?:/.test(req.url())) errors.push('Unexpected network request')
  })
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const enter = async () => {
    await p.locator('.pa-project-button').first().click()
    await button('新建版本').waitFor()
  }
  const canvas = () => p.waitForSelector('.cv-pages')
  await p.route('**/status.js', async (route) => {
    assert.equal(
      await p.locator('article:visible, header.studio-bar:visible, main > footer:visible').count(),
      0,
    )
    await route.continue()
  })
  await p.goto(url)
  await p.unroute('**/status.js')
  await p.getByPlaceholder('请输入工号').fill(staff)
  await p.getByPlaceholder('请输入密码').focus()
  await p.keyboard.press('AltRight', { delay: 340 })
  assert.equal(await p.locator('[data-dictating=yes]').count(), 0)
  assert.equal(await p.getByPlaceholder('请输入密码').inputValue(), '')
  await p.getByPlaceholder('请输入密码').fill(password)
  await click('登录')
  await button('新建项目').waitFor()
  if (gateway) {
    const cookie = (await p.context().cookies()).find(c=>c.name==='__Host-patrol')
    assert(cookie?.secure && cookie.httpOnly && cookie.sameSite==='Strict')
    assert(await p.evaluate(()=>window.isSecureContext && !!navigator.mediaDevices?.getUserMedia))
    console.log('PASS · HTTPS 登录、安全 Cookie 和麦克风上下文')
  }
  const controls = async (name) => {
    const raw = await p.evaluate(() =>
      Array.from(document.querySelectorAll('button,input,textarea,select,summary'))
        .filter(
          (node) =>
            node.checkVisibility({ checkVisibilityCSS: true }) &&
            node.getClientRects().length &&
            !node.closest('[inert]') &&
            !node.matches('[class*=ant-]') &&
            !node.closest(
              '.ant-input-affix-wrapper,.ant-select,.ant-upload,.ant-slider,.ant-checkbox,.ant-radio,.ant-table,.ant-modal-close,.ant-pagination,.ant-tabs,.ant-input-number,.ant-popover,.ant-picker',
            ),
        )
        .map(
          (node) =>
            node.tagName +
            '.' +
            node.className +
            ' ' +
            (node.getAttribute('aria-label') || node.textContent).slice(0, 15),
        ),
    )
    assert.deepEqual(
      [...new Set(raw)],
      [],
      name + ' 发现未使用组件库的控件 ' + JSON.stringify([...new Set(raw)]),
    )
  }
  const snap = async (name) => {
    await controls(name)
    if (process.env.PATROL_SCREENSHOTS)
      await p.screenshot({
        path: join(process.env.PATROL_SCREENSHOTS, name + '49.png'),
        animations: 'disabled',
      })
  }
  p.on('pageerror', (e) => console.error(e.message))
  let clearVoiceDraft = false
  p.on('dialog', async (dialog) => {
    if (clearVoiceDraft && dialog.type() === 'beforeunload') return dialog.accept()
    errors.push('unexpected browser dialog ' + dialog.type())
    await dialog.dismiss()
  })
  const active = p.locator('.ant-modal:visible').first()
  async function aligned(name) {
    await active.locator('.ant-modal-close').waitFor()
    await p.waitForTimeout(330)
    const diff = await active.evaluate((el) => {
      const center = (sel) => {
        const box = el.querySelector(sel).getBoundingClientRect()
        return box.top + box.height / 2
      }
      return Math.abs(center('.ant-modal-title') - center('.ant-modal-close'))
    })
    assert(diff <= 1, name + ' title offset ' + diff)
  }
  const dismiss = async () => {
    await active.locator('.ant-modal-close').click()
    await active.waitFor({ state: 'hidden' })
  }
  const personal = async (name) => {
    await click('我的账号')
    await p.getByRole('menuitem', { name, exact: true }).click()
  }
  const profile = async () => {
    const label = await button('我的账号').innerText()
    await click('我的账号')
    const info = p.locator('.pa-account-menu:visible .pa-account-info')
    await info.waitFor()
    const detail = await info.innerText()
    assert(detail.includes('工号'))
    await p.getByRole('menuitem', { name: '个人 Agent' }).waitFor()
    await click('我的账号')
    await info.waitFor({ state: 'hidden' })
    return [label, detail]
  }
  const initialProfile = await profile()
  const voiceKey = randomUUID()
  const nextKey = randomUUID()
  p.on('request', (req) => {
    if (req.url().endsWith('/identity/asr') && [voiceKey, nextKey].some((k) => req.postData()?.includes(k)))
      errors.push('asr key was not sealed')
  })
  await personal('语音识别')
  const keyInput = active.getByLabel('流式 ASR API Key', { exact: true })
  await keyInput.waitFor()
  await aligned('语音识别')
  assert.equal(await active.locator('.ant-tag').count(), 0)
  assert.doesNotMatch(await active.innerText(), /豆包流式|同一工号的所有项目|请确认符合公司规定/)
  await snap('asr')
  await keyInput.focus()
  await p.keyboard.press('AltRight', { delay: 330 })
  assert.equal(await keyInput.inputValue(), '')
  await keyInput.fill(voiceKey)
  await click('保存')
  await active.waitFor({ state: 'hidden' })
  await p.reload()
  await personal('语音识别')
  await active.getByPlaceholder('输入新的 API Key').waitFor()
  assert.equal(await active.locator('.ant-tag').count(), 0)
  assert.equal(await keyInput.inputValue(), '')
  await keyInput.fill(nextKey)
  await click('替换 Key')
  await active.waitFor({ state: 'hidden' })
  await click('新建项目')
  const testField = active.getByLabel('项目编号', { exact: true })
  await testField.focus()
  await p.keyboard.down('AltRight')
  await p.locator('.dictation-status').filter({ hasText: '正在说话' }).waitFor()
  assert.equal(await testField.inputValue(), '')
  await p.keyboard.up('AltRight')
  await p.waitForFunction(() => !document.querySelector('[data-dictating=yes]'))
  assert.equal(await testField.inputValue(), '流式听写结果')
  assert.deepEqual(streamKeys, [nextKey])
  await active.locator('.ant-modal-close').click()
  await click('放弃修改')
  await active.waitFor({ state: 'hidden' })
  await personal('语音识别')
  await click('移除 Key')
  await click('移除')
  await active.waitFor({ state: 'hidden' })
  await personal('语音识别')
  await active.getByPlaceholder('请输入 API Key').waitFor()
  await dismiss()
  console.log('PASS · 首屏无连接检查页、个人 ASR 加密保存/替换/移除、模拟麦克风与本机流式服务')

  await click('我的账号')
  await p.waitForTimeout(300)
  await snap('account')
  await click('我的账号')
  await click('MCP 服务')
  await active.getByRole('button', { name: '领取个人 Key' }).click()
  const keyBox = active.getByLabel('个人 Key', { exact: true })
  await keyBox.waitFor()
  assert.equal(await active.getByLabel('个人设置项目版本').count(), 0)
  assert.equal(await active.getByText(/打开项目|Agent 采集|任务说明/).count(), 0)
  await click('查看个人 Key')
  await p.waitForFunction(() => document.querySelector('input[aria-label="个人 Key"]')?.value.length === 43)
  const personalKey = await keyBox.inputValue()
  assert.equal(await active.getByLabel('服务地址',{exact:true}).inputValue(),url+'mcp')
  await click('隐藏个人 Key')
  assert((await keyBox.inputValue()).startsWith('•'))
  await click('复制配置')
  await p.getByText('配置已复制', { exact: true }).waitFor()
  await p.evaluate(() =>
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          throw Error('denied')
        },
      },
    }),
  )
  await click('复制配置')
  await p.locator('.ant-modal-confirm-title').filter({ hasText: '复制失败，显示含 Key 的内容？' }).waitFor()
  assert.equal(await active.locator('textarea').count(), 0)
  await p.locator('.ant-modal-confirm').getByRole('button', { name: '取消' }).click()
  await p.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
  await p.evaluate(() => delete navigator.clipboard)
  console.log('PASS · 首页领取、显隐、复制配置、失败不展示明文，无需选择项目')
  await dismiss()
  await personal('钉钉通知')
  await active.getByRole('combobox', { name: '个人设置项目版本' }).waitFor()
  await dismiss()
  await click('新建项目')
  await aligned('新建项目')
  assert.equal(await active.getByRole('menu').count(), 0)
  // An ordinary Ant Input, without a mic button or per-field opt-in.
  const bareInput = active.getByLabel('项目编号', { exact: true })
  await dictate(bareInput)
  assert.equal(await bareInput.inputValue(), '语音改稿')
  await bareInput.fill('PRD-ADMIN')
  await bareInput.focus()
  await p.keyboard.down('AltRight')
  await p.locator('[data-dictating=yes]').waitFor()
  await active.getByLabel('首个版本').focus()
  await p.keyboard.up('AltRight')
  assert.equal(await bareInput.inputValue(), 'PRD-ADMIN')
  assert.equal(await p.locator('[data-dictating=yes]').count(), 0)
  console.log('PASS · 普通输入框自动支持听写、切换焦点取消、密码框不触发')
  await active.getByLabel('首个版本').fill('R1')
  await active.getByLabel('项目名称').fill('管理演练')
  await snap('createProject')
  await click('创建项目')
  await active.waitFor({ state: 'hidden' })
  await button('分配成员').waitFor()
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2200)
  await snap('projects')
  await click('分配成员')
  await active.getByText('成员与角色').first().waitFor()
  await dismiss()
  await enter()
  assert.deepEqual(await profile(), initialProfile)
  assert.equal(await p.locator('.pa-rail').getByText('离线处理').count(), 0)
  await click('返回项目列表')
  await enter()
  console.log('PASS · 首页独立创建项目与成员授权入口、账号一致、首页个人设置与 Agent 接入、Logo 回到首页')
  await click('项目成员')
  await p.locator('.org-person .role-chips').first().focus()
  assert.equal(await p.locator('.org-person').count(), 1)
  await p.locator('.ant-tooltip-inner:visible').waitFor()
  assert.equal(await p.locator('.org-person .role-chip').count(), 2)
  assert.match(
    await p.locator('.ant-tooltip-inner:visible').innerText(),
    /产品经理、前端、后端、UI、研发自测/,
  )
  await p.keyboard.press('Escape')
  await p.locator('.org-person .role-chips').blur()
  await p.waitForTimeout(300)
  await snap('org')
  await click('项目设置')
  await button('仓库与分支').waitFor()
  assert.equal(await button('新建项目').count(), 0)
  assert.equal(await button('新建版本').count(), 0)
  assert.equal(await button('变更记录').count(), 0)
  await snap('settings')
  const routesDrawer = p.locator('.wsp-routes .ant-drawer-content:visible')
  await click('仓库与分支')
  await routesDrawer.getByLabel('仓库别名').fill('报警服务')
  await routesDrawer.getByLabel('仓库地址').fill('git.example/team/alert')
  await routesDrawer.getByLabel('分支', { exact: true }).fill('main')
  await p.waitForTimeout(350)
  assert.equal(await active.count(), 0)
  assert(
    await routesDrawer.evaluate((el) => {
      const bounds = el.getBoundingClientRect()
      const mid = (sel) => {
        const b = el.querySelector(sel).getBoundingClientRect()
        return b.y + b.height / 2
      }
      return (
        Math.abs(innerWidth - bounds.right) < 1 &&
        bounds.left > innerWidth / 2 &&
        Math.abs(mid('.ant-drawer-title') - mid('.ant-drawer-close')) < 2
      )
    }),
  )
  await snap('routes')
  await click('保存映射')
  await routesDrawer.waitFor({ state: 'hidden' })
  await click('仓库与分支')
  await routesDrawer.getByLabel('仓库别名').waitFor()
  assert.equal(await routesDrawer.getByLabel('仓库别名').inputValue(), '报警服务')
  await click('添加映射')
  assert.equal(await routesDrawer.getByLabel('仓库地址').count(), 2)
  await routesDrawer.locator('.ant-drawer-close').click()
  await click('放弃修改')
  await routesDrawer.waitFor({ state: 'hidden' })
  console.log('PASS · 仓库与分支右侧抽屉、映射保存及未保存修改保护')
  await click('角色权限')
  await active.locator('.ant-checkbox-input').first().waitFor()
  await aligned('角色权限')
  assert.equal(await active.locator('.ant-checkbox-input').count(), 42)
  await p.locator('.ant-message-notice:visible').first().waitFor({ state: 'hidden' })
  await snap('rights')
  await active.getByRole('checkbox', { name: /前端.*知识库文档/ }).check()
  await click('保存权限')
  await p.getByText('设置已保存。').waitFor()
  await active.waitFor({ state: 'hidden' })
  await button('项目成员').waitFor()
  for (const [name, marker, screen] of [
    ['钉钉通知', /保存钉钉通知|尚未配置你的钉钉机器人/, 'ding'],
    ['个人 Agent', '离线时查资料', 'agent'],
    ['MCP 服务', '服务地址', 'access'],
  ]) {
    if (name === 'MCP 服务') await click(name)
    else await personal(name)
    await active.getByText(marker, { exact: false }).first().waitFor()
    await aligned(name)
    assert.equal(await active.getByRole('tab').count(), 0)
    await p.locator('.ant-message-notice:visible').first().waitFor({ state: 'hidden' })
    await snap(screen)
    if (name === '个人 Agent') {
      assert(await active.getByRole('button', { name: '保存' }).isDisabled())
      await active.getByRole('switch').click()
      await active.locator('.ant-modal-close').click()
      await click('继续编辑')
      await p.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
      await click('保存')
      await p.getByText('已启用离线查找。').waitFor()
      await active.getByRole('combobox', { name: '离线等待时间' }).waitFor()
      await snap('offline')
      await active.getByRole('switch').click()
      await click('保存')
      await p.getByText('已关闭离线查找。').waitFor()
    } else if (name === 'MCP 服务') {
      await click('查看个人 Key')
      await p.waitForFunction(
        () => document.querySelector('input[aria-label="个人 Key"]')?.value.length === 43,
      )
      assert((await keyBox.inputValue()) === personalKey)
    }
    await dismiss()
  }
  console.log('PASS · 组织去重、角色提示、权限保存、独立通知与离线设置、弹框顶栏对齐')
  await click('我的协作')
  const inbox = p.locator('.pa-inbox')
  await inbox.getByText(/^待处理 /).click()
  await inbox.getByText('暂无待处理事项').waitFor()
  assert.equal(await inbox.getByText(/后台回执|历史回执/).count(), 0)
  await inbox.getByText(/^全部 /).click()
  await p.waitForTimeout(320)
  await snap('inbox')
  // UI fixture only. Isolate task display from account and project storage.
  const fixtures = [
    {
      key: 'test1',
      kind: 'assign_point',
      title: '告警批量导出',
      id: 'REQ-1',
      notice: true,
      outcome: 'unassigned',
      number: 1,
      role: 'product',
      target: 'front',
      question: '筛选条件变化后，是否清空已选告警？',
      people: ['001', '002'],
    },
    {
      key: 'test2',
      kind: 'consult',
      title: '导出历史',
      id: 'REQ-2',
      state: 'busy',
      role: 'back',
      runner: 'host',
      question: '历史记录如何处理已过期的下载链接？',
    },
    {
      key: 'test3',
      kind: 'feedback',
      title: '告警批量导出',
      id: 'REQ-1',
      notice: true,
      number: 2,
      role: 'product',
      target: 'ui',
      outcome: 'answered',
      question: '下载失败时能否给出重试入口？',
      answer: '在失败行展示原因和重试按钮。',
    },
  ]
  const fakeMine = async (route) => {
    const body = route.request().postDataJSON()
    if (!['mine', 'seen', 'assign'].includes(body.op)) return route.continue()
    if (body.op !== 'mine') {
      if (body.op === 'assign') assert.equal(body.member, '002')
      const index = fixtures.findIndex((t) => t.key === body.key)
      assert(index >= 0)
      fixtures.splice(index, 1)
    }
    await route.fulfill({ json: { items: fixtures, handoffs: [] } })
  }
  await p.route('**/identity/workspace', fakeMine)
  await click('刷新待办')
  await inbox.getByText('待处理 1', { exact: true }).waitFor()
  await p.waitForTimeout(240)
  await snap('inboxExample')
  await inbox.getByText('新回复 1', { exact: true }).click()
  await inbox.getByText('标为已读', { exact: true }).click()
  await inbox.getByText('暂无新回复').waitFor()
  await inbox.getByText('待处理 1', { exact: true }).click()
  await inbox.getByRole('combobox', { name: '负责人' }).click()
  await p.locator('.ant-select-item-option').filter({ hasText: '002' }).click()
  await inbox.getByRole('button', { name: '分派' }).click()
  await inbox.getByText('暂无待处理事项').waitFor()
  fixtures[0].runner = 'personal'
  await click('刷新待办')
  await inbox.getByText('正在查资料', { exact: true }).waitFor()
  await inbox.getByText('待处理 1', { exact: true }).waitFor()
  await p.unroute('**/identity/workspace', fakeMine)
  await click('刷新待办')
  await inbox.getByText('全部 0', { exact: true }).waitFor()
  console.log('PASS · 协作页直接分派、已读后自动更新列表（模拟待办）')
  assert.equal(await active.count(), 0)
  console.log('PASS · 我的协作页内切换待处理、隐藏空回执，无二次弹窗')
  await click('项目概览')
  await button('新建版本').waitFor()
  assert.equal(await button('新建澄清').count(), 0)
  assert.equal(await button('导入 PRD').count(), 0)
  assert.equal(await p.getByText('创建共享示例').count(), 0)
  await click('需求与原型')
  await click('新建澄清')
  await aligned('新建澄清')
  assert.equal(await active.locator('input[type=file]').count(), 0)
  assert.equal(await active.getByText(/导入|Excel/).count(), 0)
  assert.equal(await active.getByRole('textbox').count(), 2)
  assert.equal(await active.getByLabel('需求描述').count(), 1)
  await snap('new')
  const description = active.getByLabel('需求描述')
  await description.fill('前原有后')
  await description.evaluate((el) => el.setSelectionRange(1, 3))
  assert.equal(await active.locator('.voice-input-btn,[title*="右 Alt"]').count(), 0)
  await dictate(description)
  assert.equal(await description.inputValue(), '前语音改稿后')
  await dictate(description, true)
  assert.equal(await description.inputValue(), '前语音改稿后')
  const titleInput = active.locator('input').first()
  await dictate(titleInput)
  assert.equal(await titleInput.inputValue(), '语音改稿')
  await titleInput.fill('')
  await description.fill('')
  console.log('PASS · 标题与需求描述右 Alt 听写，替换选区与 Esc 取消保留原文')
  await dismiss()
  await click('项目知识库')
  const knowledgeUpload = p.locator('.kb-actions input[type=file]').first()
  const mdText = '# 分页说明\n\n普通列表每页显示二十条。\n'.repeat(1700)
  const md = {
    name: '分页说明.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(mdText),
  }
  await knowledgeUpload.setInputFiles(md)
  await p.locator('.kb-row').first().waitFor()
  await p.reload()
  await dictate(p.getByLabel('搜索项目知识'))
  assert.equal(await p.getByLabel('搜索项目知识').inputValue(), '语音改稿')
  await p.getByLabel('搜索项目知识').fill('二十条')
  await click('查看文档 分页说明.md')
  await p.locator('.kb-document-text').first().waitFor()
  assert.equal((await p.locator('.kb-document-text').first().textContent()).trim(), mdText.trim())
  await snap('kbRead')
  await dismiss()
  await p.getByLabel('搜索项目知识').fill('')
  await knowledgeUpload.setInputFiles(
    ['技术栈.md', '二开组件库.md', '项目规范.md'].map((name) => ({
      name,
      mimeType: 'text/markdown',
      buffer: Buffer.from('# ' + name.slice(0, -3) + '\n\n项目文档上传演示。'),
    })),
  )
  await p.locator('.kb-row').nth(3).waitFor()
  for (const label of ['技术栈', '二开组件库', '项目规范'])
    await p.locator('.kb-category').filter({ hasText: label }).first().waitFor()
  await snap('docs')
  await knowledgeUpload.setInputFiles({
    name: '通用规范.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('# 通用规范\n普通列表默认每页 20 条。'),
  })
  await p.getByText('1 条规范建议').first().waitFor()
  await click('查看文档 通用规范.md')
  await click('设为默认规范')
  await click('确认发布')
  await p.getByText('规范已发布，Agent 下次读取项目时生效。').waitFor()
  const invoke = async (op, args) => {
    const out = await mcp('patrol_' + op, args, personalKey)
    assert.equal(out.isError, false, out.content[0].text.slice(0, 72))
    return JSON.parse(out.content[0].text)
  }
  const readGit = () => invoke('next', { ...gitSource, asRole: 'front' })
  const startGit = await readGit()
  assert.equal(startGit.document.knowledge.pinned.find((t) => t.topic === 'display.pageSize').value, '20')
  const gitArgs = {
    contextId: startGit.contextId,
    asRole: 'front',
    ...gitSource,
  }
  const entry = {
    topic: 'display.pageSize',
    level: 'code',
    applies: '普通列表',
    path: 'src/list.ts#rows',
    value: '20',
    text: '列表默认20条',
  }
  const oldHead = 'a'.repeat(40),
    newHead = 'b'.repeat(40)
  await invoke('capture', {
    ...gitArgs,
    baseRevision: String(startGit.capture.baseRevision),
    commit: oldHead,
    items: JSON.stringify([entry]),
  })
  const pushed = await fetch(url + 'hooks/gitlab', {
    method: 'POST',
    headers: { 'X-Gitlab-Token': gitToken, 'X-Gitlab-Event': 'Push Hook' },
    body: JSON.stringify({
      object_kind: 'push',
      ref: 'refs/heads/main',
      project: { git_http_url: 'https://git.example/team/alert.git' },
      before: oldHead,
      after: newHead,
      total_commits_count: 1,
      commits: [{ id: newHead, added: [], removed: [], modified: ['src/list.ts'] }],
    }),
  })
  assert.equal((await pushed.json()).pending, 1)
  await p.reload()
  await p.getByText(/1 项等待 Agent 复核/).click()
  await p.getByText('已暂停引用').waitFor()
  await p.waitForTimeout(400)
  await snap('context')
  const afterGit = await readGit()
  assert.equal(afterGit.capture.sources[0].pending.length, 1)
  const updated = await invoke('capture', {
    ...gitArgs,
    baseRevision: String(afterGit.capture.baseRevision),
    commit: newHead,
    items: JSON.stringify([entry]),
  })
  await invoke('sync', {
    ...gitArgs,
    baseRevision: String(updated.revision),
    before: newHead,
    commit: 'c'.repeat(40),
    changedTopics: '[]',
  })
  assert.equal((await readGit()).capture.sources[0].pending.length, 0)
  console.log('PASS · 规范建议发布、Git 推送暂停旧依据、MCP 补采、无关变更跳过')
  const kbSearch = await (
    await p.request.post(url + 'identity/semantic', {
      headers: { origin: url.slice(0, -1) },
      data: { projectNo: 'PRD-001', projectVersion: 'R15', query: '分页大小' },
    })
  ).json()
  assert.equal(kbSearch.available, true)
  assert(kbSearch.hits.length > 0)
  await click('UI 设计稿')
  const frameA = await p.screenshot()
  const uploadFrame = async (buffer) => {
    await click('上传设计稿')
    await active
      .locator('input[type=file]')
      .setInputFiles({ name: '告警列表.png', mimeType: 'image/png', buffer })
    await active.locator('.ant-modal-footer .ant-btn-primary').click()
    await active.waitFor({ state: 'hidden' })
  }
  await uploadFrame(frameA)
  await p.locator('.ui-frame img').waitFor()
  await uploadFrame(await p.screenshot())
  await p.locator('.ui-frame').getByText('V2').click()
  await active.getByRole('switch', { name: '对比上版' }).click()
  await active.locator('.ui-preview img').nth(1).waitFor()
  await p.waitForFunction(
    () =>
      [...document.querySelectorAll('.ui-preview img')].filter((el) => el.complete && el.naturalWidth > 0)
        .length === 2,
  )
  await p.waitForTimeout(450)
  await snap('designs')
  await dismiss()
  const frames = (await readGit()).uiDesigns
  assert.equal(frames[0].revision, 2)
  const img = await mcp(
    'patrol_design',
    { contextId: startGit.contextId, id: frames[0].id, revision: '1' },
    personalKey,
  )
  assert.equal(img.content[0].type, 'image')
  assert.equal(img.content[0].data, frameA.toString('base64'))
  console.log('PASS · 离线语义检索、高保真设计稿上传、历史对比、MCP 按版本取图')
  assert.equal(await button('项目动态').count(),0)
  await click('工作日志')
  const workTable=p.getByRole('table',{name:'工作日志'})
  await workTable.getByText('项目知识库',{exact:true}).first().waitFor()
  await workTable.getByText('项目管理',{exact:true}).first().waitFor()
  await workTable.getByText('UI 设计稿',{exact:true}).first().waitFor()
  assert.equal(await p.locator('.project-worklog table').count(),1)
  await snap('worklogChanges')
  console.log('PASS · 知识库 Markdown 上传、全文搜索、读回与变更记录')
  for (const name of ['项目知识库', '项目成员', '我的协作', '工作日志', '需求与原型']) {
    await click(name)
    await p.getByRole('heading', { name, exact: true }).waitFor()
  }
  await p.getByRole('button', { name: /创建共享示例/ }).click()
  await canvas()
  await click('我的项目')
  await enter()
  await p.locator('.ov-requirements .br-frame').first().waitFor()
  assert.equal(await p.getByRole('button', { name: /进入画布/ }).count(), 0)
  assert.equal(await p.locator('.pa-rail').getByText('项目文档').count(),0)
  await p.locator('.pa-events').getByText('告警批量导出',{exact:true}).first().waitFor()
  await p.locator('.ov-requirements').getByRole('button',{name:'打开开发手册 REQ-FLOW',exact:true}).click()
  await p.locator('.project-doc-reader').waitFor()
  assert.match(p.url(), /development#req-REQ-FLOW$/)
  const designFixture = async (route) => {
    if (route.request().postDataJSON().op !== 'technical') return route.continue()
    const doc = {id:'REQ-FLOW',route:'front',plan:'p',title:'告警批量导出',service:'列表查询',
      revision:1,status:'draft',at:new Date().toISOString()}
    await route.fulfill({json:{template:{name:'内置模板'},
      documents:[doc,{...doc,route:'old',archived:true},{...doc,id:'MISSING',route:'missing'}]}})
  }
  await p.route('**/identity/workspace', designFixture)
  await click('接口设计')
  const designChapter = p.getByRole('button',{name:/打开开发手册/})
  await designChapter.first().waitFor()
  assert.equal(await designChapter.count(),1)
  await designChapter.click()
  await p.locator('.project-doc-reader').waitFor()
  assert.match(p.url(), /development#req-REQ-FLOW$/)
  await p.unroute('**/identity/workspace', designFixture)
  await p.reload()
  await p.locator('.project-doc-reader').waitFor()
  assert.match(p.url(), /\/development(?:#req-.*)?$/)
  await p.locator('.project-doc-reader').getByText(/批量导出 → 确认导出/).first().waitFor()
  await snap('documents')
  await p.setViewportSize({ width: 1100, height: 768 })
  await p.getByRole('navigation', {name: '需求列表'}).getByRole('link', { name: /告警批量导出/ }).waitFor()
  const toolbar = p.locator('.project-doc-toolbar')
  assert(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth && el.clientHeight < 90))
  await snap('documentsCompact')
  await p.setViewportSize({ width: 1366, height: 768 })
  const sections = ['开发手册', '联调文档', '研发自测', '交付']
  const menu = await p.locator('.pa-rail .pa-nav-title, .pa-rail button').allTextContents()
  assert.deepEqual(menu.slice(menu.indexOf('研发流程') + 1, menu.indexOf('团队')), sections)
  for (const name of [...sections.slice(1),sections[0]]) {
    await p.locator('.pa-rail').getByRole('button', { name, exact: true }).click()
    await toolbar.getByText(name,{exact:true}).waitFor()
    assert.match(await p.locator('.project-doc-identity h2').innerText(),/告警批量导出/)
    assert.equal(await p.locator('.project-doc-chapter').count(),1)
  }
  assert.deepEqual(await p.locator('.project-doc-reader h3').allTextContents(),['1.1 范围','1.2 原文','1.3 逐条实现对照','1.4 各角色澄清口径'])
  const downloadDoc=async(format,index)=>{
    await click('下载文档')
    const pending = p.waitForEvent('download')
    await p.locator('.ant-dropdown:visible').getByRole('menuitem').filter({ hasText: '.' + format }).nth(index).click()
    const download = await pending
    const text = await readFile(await download.path(), 'utf8')
    assert.ok(text.includes('告警批量导出'))
    if (format === 'html') assert.match(text, /^<!doctype html>/)
    return text
  }
  for (const [format, index] of [['md', 0], ['html', 1], ['md', 2], ['html', 3]]) {
    const text=await downloadDoc(format,index)
    assert.equal(sections.every((section)=>text.includes(section)),index>=2)
    assert.equal(text.includes('工作日志'),index===3)
  }
  // A project-only change will not bump the requirement revision.
  const changedLog = async (route) => {
    if (route.request().postDataJSON().op !== 'documents') return route.continue()
    const response = await route.fetch()
    const json = await response.json()
    json.changes.push({area:'项目管理',work:'更新版本基线',end:Date.now(),status:'已更新'})
    await route.fulfill({response,json})
  }
  await p.route('**/identity/workspace', changedLog)
  await click('下载文档')
  await p.locator('.ant-dropdown:visible').getByRole('menuitem').filter({hasText:'.md'}).nth(3).click()
  await p.getByText('文档有更新，请核对后重新下载').waitFor()
  await p.unroute('**/identity/workspace', changedLog)
  await click('刷新文档')
  await button('下载文档').click({trial:true})
  await click('项目概览')
  await click('查看工作日志')
  await workTable.waitFor()
  await p.reload()
  await p.locator('.project-worklog table').first().waitFor()
  assert.match(p.url(), /\/worklog$/)
  await snap('worklog')
  for (const old of ['activity','changes']) {
    await p.goto(p.url().replace('/worklog','/'+old))
    await workTable.waitFor()
    assert.match(p.url(), /\/worklog$/)
  }
  assert.deepEqual(await p.locator('.project-worklog table').first().locator('thead th').allTextContents(),['时间段','人员','需求','工作内容','产出','耗时','状态'])
  const filters=p.locator('.project-log-filters')
  await filters.getByText('个人',{exact:true}).click()
  await workTable.getByText('告警批量导出',{exact:false}).first().waitFor()
  assert.equal(await filters.getByRole('combobox',{name:'筛选人员'}).count(),0)
  await filters.getByText('团队',{exact:true}).click()
  await filters.getByRole('combobox',{name:'筛选人员'}).click()
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
  await filters.getByPlaceholder('开始日期').click()
  for(let i=0;i<2;i++)await p.locator('.ant-picker-dropdown:visible .ant-picker-cell-today').first().click()
  await p.locator('.ant-picker-dropdown:visible').waitFor({ state:'hidden' })
  const endDate=await filters.getByPlaceholder('结束日期').inputValue()
  assert.ok(endDate)
  assert.equal(endDate,await filters.getByPlaceholder('开始日期').inputValue())
  await filters.getByRole('button',{name:'重置'}).click()
  await filters.getByRole('combobox',{name:'筛选需求'}).fill('REQ-FLOW')
  await p.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({hasText:'REQ-FLOW'}).first().click()
  assert.doesNotMatch(await workTable.innerText(),/项目管理/)
  const mdLog=await downloadDoc('md',0)
  assert.match(mdLog,/\| 时间段 \| 人员 \| 需求 \| 工作内容/)
  assert.doesNotMatch(mdLog,/项目管理/)
  assert.doesNotMatch(await downloadDoc('html',0),/项目管理/)
  await workTable.getByRole('button',{name:'打开开发手册 REQ-FLOW',exact:true}).first().click()
  await p.locator('.project-doc-reader').waitFor()
  assert.match(p.url(), /development#req-REQ-FLOW$/)
  await p.goBack()
  await workTable.waitFor()
  assert.doesNotMatch(await workTable.innerText(),/项目管理/)
  await p.setViewportSize({width:900,height:768})
  assert(await p.locator('.pa-scroll').evaluate(el=>el.scrollWidth<=el.clientWidth))
  await p.setViewportSize({width:1366,height:768})
  await filters.getByRole('button',{name:'重置'}).click()
  await workTable.getByText('项目管理',{exact:true}).first().waitFor()
  console.log('PASS · 工作日志合并变更、个人与团队切换、筛选及双格式下载')
  await click('需求与原型')
  await click('打开画布 告警批量导出')
  await canvas()
  await p.goBack()
  await button('打开画布 告警批量导出').waitFor()
  await p.goForward()
  await canvas()
  await p.reload()
  await canvas()
  console.log('PASS · 单项目目录、概览、导航、返回与恢复')
  const route = async (suffix) => p.waitForURL((u) => u.pathname.endsWith(suffix))
  await route('/walk/alerts')
  await button('展开 Agent').waitFor()
  assert.equal(await p.locator('.bs-side').count(), 0)
  await p.locator('.bs-edges').getByText('下载历史').waitFor()
  assert.deepEqual(await profile(), initialProfile)
  assert.deepEqual(
    await p
      .locator('.tool-dock .j-modes button:visible')
      .evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label'))),
    ['操作', '标注'],
  )
  assert.equal(
    await p
      .locator('.j-head [aria-label="走查路径"], .j-head [aria-label="重新演练"], .cv-path, .j-path')
      .count(),
    0,
  )
  await p.locator('.j-head .device-choice').waitFor()
  console.log('PASS · 画布移除走查路径和重新演练，保留设备切换')
  await snap('walk')
  await personal('语音识别')
  await keyInput.fill(voiceKey)
  await click('保存')
  await active.waitFor({ state: 'hidden' })
  await click('语音澄清')
  await p.locator('.trace-interim').filter({ hasText: '正在说话' }).waitFor()
  await click('结束澄清')
  const walkthroughText = p.locator('.j-rail textarea.cv-draft:visible')
  await walkthroughText.waitFor()
  assert.equal(await walkthroughText.inputValue(), '流式听写结果')
  clearVoiceDraft = true
  await p.reload()
  clearVoiceDraft = false
  await canvas()
  await click('展开 Agent')
  const promptMic = p.locator('.bs-side .cp .voice-input-btn')
  await promptMic.click()
  await p.locator('.dictation-status').filter({ hasText: '正在说话' }).waitFor()
  await promptMic.click()
  await p.waitForFunction(() => document.querySelector('.bs-side textarea')?.value === '流式听写结果')
  assert.deepEqual(streamKeys, [nextKey, voiceKey, voiceKey])
  await p.locator('.bs-side textarea').fill('')
  await click('收起 Agent')
  await personal('语音识别')
  await click('移除 Key')
  await click('移除')
  await active.waitFor({ state: 'hidden' })
  console.log('PASS · 画布讲解与原型 Agent 实时口述共用个人识别配置，最终文字进入各自草稿')

  await p.keyboard.press('Shift+c')
  await p.getByText('逐处点选或拖框，完成后填意见', { exact: true }).waitFor()
  await p.keyboard.press('z')
  await p.locator('.journey.marking').waitFor({ state: 'hidden' })
  await p.setViewportSize({ width: 1100, height: 768 })
  await p.waitForTimeout(380)
  await snap('compact')
  assert(await p.locator('.pa-top').evaluate((el) => el.scrollWidth <= el.clientWidth), '窄桌面顶栏溢出')
  await p.setViewportSize({ width: 1366, height: 768 })
  await p.waitForTimeout(380)
  assert.equal(await p.locator('.bs-side a').count(), 0)
  await p.keyboard.press('c')
  await p.locator('.journey.marking').waitFor()
  await p.keyboard.press('c')
  await click('标注')
  assert.equal(await p.locator('.journey.marking').count(), 1)
  await p.keyboard.press('z')
  assert.equal(await p.locator('.journey.marking').count(), 0)
  await p.keyboard.press('v')
  assert.equal(await p.locator('.journey.narrating').count(), 0)
  await p.keyboard.down('AltRight')
  await p.locator('.journey.narrating').waitFor()
  const assertRecordingLock = async () => {
    for (const name of ['展开 Agent', '版本历史']) {
      const control = button(name)
      assert(await control.isDisabled())
      await control.evaluate((el) => el.click())
    }
    assert.equal(await p.locator('.bs-side').count(), 0)
  }
  await assertRecordingLock()
  assert(await button('结束澄清').isVisible())
  await p.keyboard.press('c')
  await p.locator('.journey.narrating.marking').waitFor()
  await p.keyboard.press('z')
  await p.locator('.journey.narrating:not(.marking)').waitFor()
  await snap('voice')
  await p.evaluate(() => (window.delayRecognition = true))
  await p.keyboard.up('AltRight')
  await p.waitForFunction(() => !!window.finishRecognition)
  await assertRecordingLock()
  await p.evaluate(() => window.finishRecognition())
  await p.locator('.j-rail textarea.cv-draft:visible').waitFor()
  assert.equal(await p.locator('.j-rail textarea.cv-draft:visible').inputValue(), '语音改稿')
  assert(await button('展开 Agent').isEnabled())
  assert(await button('版本历史').isEnabled())
  clearVoiceDraft = true
  await p.reload()
  clearVoiceDraft = false
  await canvas()
  await click('语音澄清')
  await assertRecordingLock()
  await click('取消讲解')
  assert(await button('展开 Agent').isEnabled())
  assert(await button('版本历史').isEnabled())
  console.log('PASS · 录制和转写期间禁用 Agent 与历史，结束或取消后恢复')
  console.log('PASS · Z/C 与右 Alt 独立、语音中标注、结束校对（模拟本地识别）')
  await p.keyboard.press('c')
  await p.locator('.journey.marking').waitFor()
  await click('展开 Agent')
  const brief = p.getByLabel('描述改稿要求')
  await brief.waitFor()
  assert(await brief.evaluate((el) => document.activeElement === el))
  assert.equal(await p.locator('.journey.marking').count(), 0)
  assert.equal(await p.locator('.tool-dock:visible').count(), 0)
  assert.equal(await button('语音澄清').count(), 0)
  assert.equal(await button('标注').count(), 0)
  await snap('agentOpen')
  await p.evaluate(() => {
    const probe = (window.tooltipProbe = { max: 0 })
    function frame() {
      if (!window.tooltipProbe) return
      const root = document.scrollingElement
      probe.max = Math.max(probe.max, root.scrollWidth - innerWidth, root.scrollHeight - innerHeight)
      requestAnimationFrame(frame)
    }
    frame()
  })
  await button('收起 Agent').hover()
  await p.locator('.ant-tooltip-inner:visible').filter({ hasText: '收起并保留' }).waitFor()
  await p.waitForTimeout(300)
  await p.mouse.move(10, 10)
  await p.waitForTimeout(350)
  const overflow = await p.evaluate(() => {
    const { max } = window.tooltipProbe
    delete window.tooltipProbe
    return max
  })
  assert.equal(overflow, 0, '侧边提示框进出动画不应改变全页滚动范围')
  await button('收起 Agent').focus()
  for (const key of ['c', 'Shift+c', 'm']) await p.keyboard.press(key)
  assert.equal(await p.locator('.journey.marking,.j-rail:visible').count(), 0)
  await p.keyboard.down('AltRight')
  try {
    await p.locator('.bs-side [data-dictating=yes]').waitFor({ timeout: 2500 })
  } finally {
    await p.keyboard.up('AltRight')
  }
  await p.waitForFunction(() => document.querySelector('.bs-side textarea').value === '语音改稿')
  assert.equal(await p.locator('.journey.narrating').count(), 0)
  await click('收起 Agent')
  await p.locator('.tool-dock:visible').waitFor()
  assert.equal(await button('操作').getAttribute('aria-pressed'), 'true')
  await click('展开 Agent')
  assert.equal(await brief.inputValue(), '语音改稿')
  await brief.fill('')
  console.log('PASS · 录制保护、展开 Agent 退出标注、右 Alt 听写、收起恢复操作与保留改稿')
  for (const name of ['组件库', '新增画板', '页面连线', '可视化编辑', '手动微调', '自由画布'])
    assert.equal(await button(name).count(), 0)
  const overview = () => p.locator('.bs-toggle').getByText('流程图', { exact: true }).click()
  await overview()
  await p.locator('.bs-stage .art-board').first().waitFor()
  assert(await p.locator('.bs-stage .art-arrows path').count())
  assert.equal(await p.locator('.j-grid:visible').count(), 0)
  assert((await p.locator('.bs-stage').boundingBox()).height > 500)
  assert.equal(await p.locator('.tool-dock:visible').count(), 0)
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2400)
  await p.locator('.ant-message-notice:visible').first().waitFor({ state: 'hidden' })
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2000)
  await snap('map')
  assert.equal(await p.locator('.art-arrows path:not([data-action])').count(), 0)
  const sourceTrigger = p.locator('.art-board[data-id=alerts] button[data-link-to]').first()
  await sourceTrigger.click()
  const focusWire = p.locator('.art-arrows path.focus')
  assert.equal(await focusWire.count(), 1)
  assert.equal(await focusWire.getAttribute('data-action'), await sourceTrigger.getAttribute('data-spot'))
  assert.equal(await focusWire.getAttribute('data-to'), await sourceTrigger.getAttribute('data-link-to'))
  await p.mouse.move(10, 10)
  await snap('wire')
  const alertBoard = p.locator('.bs-stage .art-board[data-id=alerts]')
  const otherBoard = p.locator('.bs-stage .art-board').nth(1)
  const otherId = await otherBoard.getAttribute('data-id')
  await otherBoard.click()
  await route('/studio/' + otherId)
  assert.equal(await otherBoard.getAttribute('aria-pressed'), 'true')
  await click('收起 Agent')
  assert.equal(await p.locator('.tool-dock:visible').count(), 0)
  await click('标注讨论')
  await otherBoard.waitFor()
  await click('流程页面')
  await p.locator('.canvas-nav button[title=告警列表]').click()
  await route('/studio/alerts')
  await p.reload()
  await alertBoard.waitFor()
  await alertBoard.press('Enter')
  await route('/walk/alerts')
  await overview()
  await otherBoard.dblclick()
  await route('/studio/' + otherId)
  assert(await otherBoard.isVisible())
  await alertBoard.click()
  await route('/studio/alerts')
  await p.locator('.bs-toggle').getByText('预览', { exact: true }).click()
  await route('/walk/alerts')
  await click('展开 Agent')
  console.log('PASS · 画板和侧栏单击保留流程图，刷新、双击、Enter、预览及侧边提示框无溢出')
  await brief.fill('')
  await clickDictate(brief)
  assert.equal(await brief.inputValue(), '语音改稿')
  assert(!(await p.locator('.bs-side header').innerText()).includes('本地指令'))
  await brief.fill('请')
  await brief.press('End')
  await dictate(brief)
  assert.equal(await brief.inputValue(), '请语音改稿')
  await brief.fill('')
  for (const key of ['z', 'c']) await brief.press(key)
  await brief.press('v', { delay: 450 })
  assert.equal(await brief.inputValue(), 'zcv')
  await brief.fill('')
  async function pasteImage() {
    await brief.focus()
    await p.evaluate(async () => {
      const c = document.createElement('canvas')
      c.width = 480
      c.height = 280
      const ctx = c.getContext('2d')
      ctx.fillStyle = '#f5f7fb'
      ctx.fillRect(0, 0, 480, 280)
      ctx.fillStyle = '#175cbb'
      ctx.fillRect(0, 0, 480, 48)
      ctx.fillStyle = '#fff'
      ctx.fillRect(24, 72, 200, 180)
      ctx.fillRect(246, 72, 210, 180)
      const blob = await new Promise((done) => c.toBlob(done))
      const data = new DataTransfer()
      data.items.add(new File([blob], 'screen.png', { type: 'image/png' }))
      document.activeElement.dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      )
    })
    await p.getByAltText('参考图预览').waitFor()
  }
  await brief.fill('卡片布局，标题改为告警处理')
  await pasteImage()
  await snap('prompt')
  async function historyOnly() {
    const side = p.locator('.bs-side[aria-label="版本历史"]')
    await side.waitFor()
    assert.equal(await p.locator('.bs-side').count(), 1)
    assert.equal(await side.locator('header button').count(), 1)
    assert.equal(await side.locator('.bs-input,.bs-starters,.bs-agent-toggle').count(), 0)
    assert(!(await side.innerText()).includes('原型 Agent'))
  }
  await click('版本历史')
  await historyOnly()
  await p.locator('.bs-version').first().waitFor()
  await click('关闭版本历史')
  await p.getByAltText('参考图预览').waitFor()
  assert.equal(await brief.inputValue(), '卡片布局，标题改为告警处理')

  await click('生成方案')
  await button('采用方案').waitFor()
  assert.equal(await p.locator('.art-board').count(), 2)
  assert((await p.locator('.art-board').last().innerText()).includes('告警处理'))
  assert(await p.locator('.art-board').last().locator('[style*="--kit-color"]').count())
  await snap('proposal')
  await brief.fill('标题改为告警详情')
  await click('继续改稿')
  await p.getByText('第 2 轮改稿 · 未保存').waitFor()
  assert((await p.locator('.art-board').last().innerText()).includes('告警详情'))
  assert(await p.locator('.art-board').last().locator('[style*="--kit-color"]').count())
  await click('修改要求')
  assert.equal(await brief.inputValue(), '标题改为告警详情')
  await brief.fill('')
  console.log('PASS · 原型内多轮改稿、保留上轮样式、撤回一轮、恢复草稿')
  await click('修改要求')
  assert.equal(await brief.inputValue(), '卡片布局，标题改为告警处理')
  await click('移除参考图')
  await brief.fill('')
  await brief.fill('新增下载详情弹窗，点击查看下载时打开下载详情弹窗。')
  await click('生成方案')
  await button('采用方案').waitFor()
  await p.locator('.art-board .j-screen.j-dialog[role=dialog]').first().waitFor()
  await click('试走方案')
  const popupTrial = p.locator('dialog.art-trial[open]')
  await popupTrial.locator('.j-screen button[data-mark=查看下载]:visible').first().click()
  const popup = popupTrial.locator('.j-screen.j-dialog[role=dialog]')
  await popup.waitFor()
  await p.waitForTimeout(300)
  await snap('dialog')
  await popup.locator('button[data-mark=关闭]').click()
  await popup.waitFor({ state: 'hidden' })
  await click('退出试走')
  await popupTrial.waitFor({ state: 'hidden' })
  console.log('PASS · 按钮打开弹窗、关闭返回来源页')
  await click('修改要求')
  await brief.fill('新增下载详情页，点击查看下载时打开下载详情页。')
  await click('生成方案')
  await button('采用方案').waitFor()
  assert((await p.locator('.bs-thread').innerText()).includes('新增「下载详情页」'))
  await click('修改要求')
  await brief.fill('把下载历史移到导出失败前面，点击查看下载跳转到导出失败')
  await overview()
  assert((await brief.inputValue()).includes('下载历史'))
  await click('生成方案')
  await button('采用方案').waitFor()
  await snap('links')
  await click('试走方案')
  await p.locator('dialog.art-trial[open]').waitFor()
  await p.waitForTimeout(300)
  await snap('trial')
  await click('退出试走')
  await p.locator('dialog.art-trial').waitFor({ state: 'hidden' })
  await click('采用方案')
  await button('确认保存').waitFor()
  await p.keyboard.press('Escape')
  await active.waitFor({ state: 'hidden' })
  await route('/studio/alerts')
  await click('采用方案')
  await aligned('保存新版')
  await snap('save')
  await click('确认保存')
  await p.locator('.bs-side .bs-caption').filter({ hasText: '想怎么改' }).waitFor()
  await p.reload()
  await canvas()
  assert((await p.locator('.canvas-nav button').allInnerTexts())[3].includes('下载历史'))
  await click('版本历史')
  await historyOnly()
  await p.locator('.bs-version:enabled').first().waitFor()
  await snap('history')
  await p.locator('.bs-version:enabled').first().click()
  await button('回退到此版本').waitFor()
  await historyOnly()
  await click('返回当前版')
  await p.locator('.bs-side').waitFor({ state: 'hidden' })
  console.log('PASS · 版本历史独占右栏，关闭恢复 Agent 的原有展开状态、文字与图片草稿')
  await route('/studio/alerts')
  await p.locator('.bs-toggle').getByText('预览', { exact: true }).click()
  await route('/walk/alerts')
  await p.locator('.j-grid input[type=checkbox]:visible').first().check()
  await p.locator('button[data-mark=查看下载]:visible').first().click()
  await route('/walk/failed')
  await p.locator('.canvas-nav button[title=告警列表]').click()
  await route('/walk/alerts')
  console.log('PASS · 粘贴截图、本地取色、按要求改标题和卡片、返回保留输入及移除图片')
  console.log('PASS · 同页走查和流程图、提示词新增、排序、改跳转、试走、保存与版本历史')
  const current = await button('原始大小').innerText()
  await p.locator('.j-grid').hover()
  await p.mouse.wheel(0, -90)
  await p.waitForFunction(
    (prev) => document.querySelector('.scale-control [aria-label="原始大小"]').innerText !== prev,
    current,
  )
  await click('适应')
  console.log('PASS · 工作区、表单、滚轮缩放')
  await click('标注')
  const field = p.locator('.j-rail textarea.ant-input:visible').first()
  async function point(drag = false) {
    const r = await p.locator('button[data-spot=action-0]:visible').first().boundingBox()
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2
    if (!drag) return p.mouse.click(x, y)
    await p.mouse.move(x - 30, y - 10)
    await p.mouse.down()
    await p.mouse.move(x + 30, y + 10, { steps: 8 })
    await p.mouse.up()
  }
  await point(true)
  assert.equal(await p.locator('.j-rail .j-speak,.j-rail .voice-input-btn').count(), 0)
  await dictate(field)
  assert.equal(await field.inputValue(), '语音改稿')
  assert.equal(await p.locator('.journey.narrating').count(), 0)
  await field.fill(' ')
  await p.waitForTimeout(250)
  await snap('mark')
  assert(
    await p.locator('.j-rail:visible > .j-between').evaluate((el) => {
      const mid = (sel) => {
        const rect = el.querySelector(sel).getBoundingClientRect()
        return rect.y + rect.height / 2
      }
      return ['button[aria-label="关闭标注"] svg', 'button[aria-label="标注操作"] svg'].every(
        (sel) => Math.abs(mid('h3') - mid(sel)) <= 1,
      )
    }),
  )
  await click('关闭标注')
  assert.equal(await p.locator('.j-chip').count(), 0)
  await point()
  await field.fill('第一处')
  await click('展开 Agent')
  assert.equal(await p.locator('.j-chip').count(), 1)
  assert.equal(await p.locator('.journey.marking,.j-rail:visible').count(), 0)
  await click('收起 Agent')
  await p.locator('.j-chip').first().click()
  assert.equal(await field.inputValue(), '第一处')
  await click('关闭标注')
  await click('返回项目列表')
  await click('留在画布')
  await p.locator('.ant-modal-wrap').waitFor({ state: 'hidden' })
  await point(true)
  await field.fill('第二处')
  assert.equal(await p.locator('.j-chip').count(), 2)
  assert.equal(await p.getByRole('button', { name: '提交', exact: true }).count(), 1)
  await click('提交')
  await p.locator('.j-chip').first().waitFor({ state: 'hidden' })
  await click('标注讨论')
  await p.locator('.j-point').first().click()
  await controls('讨论详情')
  const replyField = p.getByPlaceholder('回复这条标注…').first()
  await dictate(replyField)
  assert.equal(await replyField.inputValue(), '语音改稿')
  await replyField.fill('')
  await click('标注操作')
  await controls('标注菜单')
  await p.getByRole('menuitem', { name: '删除标注' }).click()
  await p.waitForFunction(() => document.querySelectorAll('.j-point').length === 1)
  const noUndoOverlay = async () => {
    assert.equal(await p.locator('.j-undo').count(), 0)
    assert.equal(await p.getByText(/已删除标注/).count(), 0)
  }
  await noUndoOverlay()
  await click('语音澄清')
  await click('结束澄清')
  await field.waitFor()
  assert.equal(await field.inputValue(), '语音改稿')
  await noUndoOverlay()
  await field.click()
  await click('标注操作')
  await p.getByRole('menuitem', { name: '删除标注' }).click()
  await field.waitFor({ state: 'hidden' })
  await noUndoOverlay()
  console.log('PASS · 删除标注后立即语音澄清、校对和删除草稿，画布无撤销浮层')
  await click('需求与原型')
  await click('删除需求 告警批量导出')
  await click('确认删除')
  await p.getByText('从第一张画布开始').waitFor()
  await p.reload()
  await click('回收站')
  await active
    .getByText(/1 条标注|1 个标注/)
    .first()
    .waitFor()
  await click('恢复')
  await active.getByText(/已将.*告警批量导出/).waitFor()
  await dismiss()
  await click('打开画布 告警批量导出')
  await canvas()
  await click('标注讨论')
  await p.waitForFunction(() => document.querySelectorAll('.j-point').length === 1)
  await click('需求与原型')
  console.log('PASS · 删除需求并恢复后保留一条标注，已删标注不再显示')
  await click('项目概览')
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2200)
  await snap('overview')
  await click('新建版本')
  await active.getByLabel('项目版本', { exact: true }).fill('R14')
  await active.getByLabel('版本名称').fill('历史巡检')
  await aligned('新建版本')
  await snap('version')
  await click('创建版本')
  await route('/PRD-001/R14/overview')
  await p.locator('.pa-ver').click()
  await p.locator('.ant-select-item-option').filter({ hasText: 'R15' }).click()
  await route('/PRD-001/R15/overview')
  await p.locator('.ov-requirements .br-frame').first().waitFor()
  assert.equal(await p.getByRole('button', { name: /进入画布/ }).count(), 0)
  await click('需求与原型')
  await click('打开画布 告警批量导出')
  await canvas()
  await cli('book', 'PRD-002', 'R1', '服务运营')
  await cli('solo', 'PRD-002', staff)
  await p.reload()
  await canvas()
  await p.locator('.pa-ver').click()
  await p.locator('.ant-select-item-option').filter({ hasText: 'R14' }).click()
  await button('新建版本').waitFor()
  assert((await p.locator('.pa-head').innerText()).includes('R14'))
  assert(!(await p.locator('body').innerText()).includes('告警批量导出'))
  await click('切换项目')
  await p.getByRole('menuitem', { name: /服务运营/ }).click()
  await button('新建版本').waitFor()
  assert((await p.locator('.pa-head').innerText()).includes('PRD-002'))
  await click('需求与原型')
  await click('新建澄清')
  await active.getByLabel('标题', { exact: true }).fill('长文测试')
  const text = '历史记录应支持按照下载时间筛选。'.repeat(300) + '\n\n第二段保留'
  const body = active.locator('textarea').last()
  await dictate(body)
  assert.equal(await body.inputValue(), '语音改稿')
  console.log('PASS · Agent 框与新建澄清长按右 Alt 转写、V 正常输入')
  await body.fill(text)
  const source = await body.inputValue()
  assert.equal(source, text)
  await click('创建澄清')
  await canvas()
  await route('/walk/step1')
  assert.equal(await button('重新演练').count(), 0)
  assert.equal(await p.locator('.j-screen:visible .j-actions:empty').count(), 0)
  await p.reload()
  await canvas()
  await click('需求原文')
  assert.equal(await active.getByLabel('业务需求全文').textContent(), source)
  await dismiss()
  console.log('PASS · 概览新建版本、手写澄清仅含标题与长文、原文持久化')
  const previousURL = p.url()
  await click('需求与原型')
  await click('查看详情 长文测试')
  await active.locator('.ant-descriptions-bordered').getByText('需求描述', { exact: true }).waitFor()
  assert.equal(await active.getByLabel('业务需求全文').textContent(), source)
  await aligned('需求原文')
  await snap('detail')
  await dismiss()
  await click('删除需求 长文测试')
  await click('取消')
  await active.waitFor({ state: 'hidden' })
  await click('删除需求 长文测试')
  await button('确认删除').waitFor()
  await p.waitForTimeout(320)
  await snap('delete')
  await click('确认删除')
  await p.getByText('从第一张画布开始').waitFor()
  await p.goto(previousURL)
  await route('/PRD-002/R1/requirements')
  await p.getByText('从第一张画布开始').waitFor()
  assert.equal(await button('删除需求 长文测试').count(), 0)
  await click('创建共享示例')
  await canvas()
  await route('/REQ-FLOW/walk/alerts')
  await click('需求与原型')
  await click('删除需求 告警批量导出')
  await click('确认删除')
  await p.getByText('从第一张画布开始').waitFor()
  await click('创建共享示例')
  await canvas()
  await route('/REQ-FLOW-2/walk/alerts')
  await click('需求与原型')
  await click('回收站')
  await aligned('回收站')
  await active.getByText('长文测试', { exact: true }).waitFor()
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2000)
  await snap('bin')
  await active.getByLabel('搜索已删除的需求').fill('长文')
  assert.equal(await active.getByRole('button', { name: '恢复', exact: true }).count(), 1)
  await click('恢复')
  await active.getByText(/已将.*长文测试/).waitFor()
  await dismiss()
  const thumb = await p.locator('.br-row').filter({ hasText: '长文测试' }).locator('.br-cover').boundingBox()
  await p.mouse.click(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2)
  await canvas()
  assert.equal(p.url(), previousURL)
  await p.reload()
  await canvas()
  await click('需求原文')
  assert.equal(await active.getByLabel('业务需求全文').textContent(), source)
  await dismiss()
  await click('需求与原型')
  await click('回收站')
  await click('恢复')
  await active.getByText(/已将.*告警批量导出/).waitFor()
  await dismiss()
  await p.reload()
  await p.locator('.pa-all .pa-entry').first().waitFor()
  assert.equal(await p.locator('.pa-all .pa-entry').count(), 3)
  await click('打开开发手册 REQ-FLOW-2')
  const docDirectory = p.getByRole('navigation', { name: '需求列表' })
  await docDirectory.locator('[aria-current="location"]').filter({hasText:'REQ-FLOW-2'}).waitFor()
  assert.match(p.url(), /development#req-REQ-FLOW-2$/)
  const searchDocs = docDirectory.getByPlaceholder('搜索序号、名称或编号')
  await searchDocs.fill('3')
  await docDirectory.getByRole('link',{name:/^3/}).first().waitFor()
  await searchDocs.fill('不存在的需求')
  await click('下载文档')
  assert.equal(await p.locator('.ant-dropdown:visible .project-download-target').count(),0)
  await p.locator('.project-doc-toolbar h1').click()
  await searchDocs.fill('长文测试')
  await docDirectory.getByRole('link', { name: /长文测试/ }).click()
  assert.equal(await p.locator('.project-doc-chapter').count(),3)
  await p.locator('.project-doc-grid').first().waitFor()
  await searchDocs.fill('REQ-FLOW-2')
  await docDirectory.getByRole('link', { name: /REQ-FLOW-2/ }).click()
  await searchDocs.fill('')
  await click('联调文档')
  await docDirectory.locator('[aria-current="location"]').filter({hasText:'REQ-FLOW-2'}).waitFor()
  assert.match(p.url(),/\/integration#req-REQ-FLOW-2$/)
  await p.reload()
  await docDirectory.locator('[aria-current="location"]').filter({hasText:'REQ-FLOW-2'}).waitFor()
  await click('开发手册')
  await docDirectory.locator('[aria-current="location"]').filter({hasText:'REQ-FLOW-2'}).waitFor()
  await snap('documentsMultiple')
  await click('需求与原型')
  const importBtn = p.locator('.pa-head').getByRole('button', { name: '导入 PRD', exact: true }).first()
  const primary = p.locator('.pa-head').getByRole('button', { name: '新建澄清', exact: true })
  const positions = await Promise.all([importBtn.boundingBox(), primary.boundingBox()])
  assert(Math.abs(positions[0].y - positions[1].y) < 3)
  await snap('requirements')
  const book = utils.book_new()
  utils.book_append_sheet(
    book,
    utils.aoa_to_sheet([
      ['功能', '说明'],
      ['导出', '保留前导零 001'],
    ]),
    '业务规则',
  )
  utils.book_append_sheet(book, utils.aoa_to_sheet([['隐藏内容']]), '其他')
  for (const bookType of ['xls', 'xlsx']) {
    await importBtn.click()
    await active.locator('.ant-upload-drag').waitFor()
    await aligned('导入 PRD')
    await snap('importPrd')
    await active.locator('input[type=file]').setInputFiles({
      name: '规则.' + bookType,
      mimeType: 'application/octet-stream',
      buffer: write(book, { type: 'buffer', bookType }),
    })
    await active.getByLabel('Excel 正文预览').waitFor()
    await aligned('导入 PRD')
    assert.equal(await active.getByLabel('标题', { exact: true }).inputValue(), '规则')
    if (bookType === 'xls') {
      await dismiss()
      assert.equal(await p.locator('.pa-all .pa-entry').count(), 3)
    }
  }
  await snap('excel')
  const imported = await active.getByLabel('Excel 正文预览').inputValue()
  assert(imported.includes('保留前导零 001') && !imported.includes('隐藏内容'))
  await active.getByLabel('标题', { exact: true }).fill('独立导入的需求')
  await active.getByLabel('Excel 正文预览').fill(imported + '\n补充说明')
  await active.getByLabel('起始行').press('ArrowUp')
  await click('保留修改')
  await p.locator('.ant-modal-confirm').waitFor({ state: 'hidden' })
  assert.equal(await active.getByLabel('Excel 正文预览').inputValue(), imported + '\n补充说明')
  await click('确认导入')
  await canvas()
  await p.reload()
  await canvas()
  await click('需求原文')
  assert.equal(await active.getByLabel('业务需求全文').textContent(), imported + '\n补充说明')
  await dismiss()
  await click('需求与原型')
  await button('打开画布 独立导入的需求').waitFor()
  assert.equal(await p.locator('.pa-all .pa-entry').count(), 4)
  if (process.env.PATROL_SCREENSHOTS) await p.waitForTimeout(2200)
  await snap('boardList')
  console.log('PASS · 导入 PRD 与新建澄清并排，XLS 取消不写入，XLSX 独立预览、编辑、导入及刷新')
  console.log('PASS · 回收站检索、按原编号恢复、保留需求全文、同名示例互不覆盖')
  console.log('PASS · 删除取消、确认、旧地址失效、重新创建示例使用新编号')
  await personal('个人 Agent')
  const researchSwitch = active.getByRole('switch')
  if ((await researchSwitch.getAttribute('aria-checked')) !== 'true') await researchSwitch.click()
  await active.locator('.ant-select[aria-label="查找方式"] .ant-select-selector').click()
  await p.locator('.ant-select-item-option').filter({ hasText: '个人模型 ·' }).first().click()
  await active.getByPlaceholder('填写本人的模型 API Key').fill(token)
  await click('保存')
  await p.getByText('已启用离线查找。').waitFor()
  await dismiss()
  await p.reload()
  await click('打开画布 独立导入的需求')
  await canvas()
  await click('展开 Agent')
  await brief.fill('参考截图，把标题改为演示改稿结果')
  await pasteImage()
  await snap('vision')
  await click('生成方案')
  await p.locator('.art-tip').filter({ hasText: '模型拒绝' }).waitFor()
  assert.equal(await brief.inputValue(), '参考截图，把标题改为演示改稿结果')
  await p.getByAltText('参考图预览').waitFor()
  await click('生成方案')
  await button('采用方案').waitFor()
  assert.equal(seen.length, 2)
  assert(seen.every((r) => r.key && r.image && r.brief.includes('参考截图')))
  await brief.fill('继续优化标题')
  await click('继续改稿')
  await p.getByText('第 2 轮改稿 · 未保存').waitFor()
  assert.equal(seen[2].previousTitle, '演示改稿结果')
  assert(!seen[2].image)
  await click('采用方案')
  await click('确认保存')
  await p.locator('.bs-side .bs-caption').filter({ hasText: '想怎么改' }).waitFor()
  await p.reload()
  await canvas()
  await p.locator('.canvas-nav button[title=演示改稿终版]').waitFor()
  await p.locator('.j-screen:visible').getByText('请核对下载内容').first().waitFor()
  assert(await p.locator('.j-screen:visible').getByText('下载名称').count())
  assert(await p.locator('.j-screen[style*="#197e44"]:visible').count())
  console.log('PASS · 本地模拟视觉接口，当前工号模型收到图文、拒绝保留、重试预览、采用及刷新')
  await click('我的项目')
  await p.waitForSelector('.pa-directory')
  assert.equal(await p.locator('.pa-folder').count(), 2)
  assert.equal(await p.locator('.pa-project-button').count(), 3)
  await snap('versionsHome')
  // Management and product ownership are independent, even with a personal MCP key.
  const scope = { projectNo: 'PRD-002', projectVersion: 'R1' }
  await writeFile(join(home, 'pm.json'), JSON.stringify({ pm: [staff], product: [], front: [], back: [] }))
  await cli('replace-team', scope.projectNo, join(home, 'pm.json'))
  const web = async (op, data) =>
    p.request.post(url + 'identity/' + op, {
      headers: { origin: url.slice(0, -1) },
      data,
    })
  assert.equal((await (await web('canvas', scope)).json()).error, 'product_only')
  const creds = await (await web('key_issue', scope)).json()
  assert.deepEqual(creds.capture.roles, ['pm'])
  async function mcp(name, args, key = creds.key) {
    const reply = await fetch(url + 'mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + key,
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args },
      }),
    })
    return (await reply.json()).result
  }
  const result = await mcp('patrol_next', { ...scope, asRole: 'pm' })
  assert.equal(result.isError, false, result.content[0].text.slice(0, 75))
  const context = JSON.parse(result.content[0].text)
  assert.deepEqual(context.availableRoles, ['pm'])
  assert.equal(context.capture.enabled, true)
  const live = await mcp('patrol_live', {
    contextId: context.contextId,
    id: 'TEST',
  })
  assert.equal(live.isError, true)
  console.log('PASS · 项目经理单独任职、MCP 识别角色及禁止代替产品发起澄清')
  await click('我的账号')
  await p.getByRole('menuitem', { name: '退出登录' }).click()
  await p.waitForSelector('input[type=password]')
  await p.goBack()
  assert.equal(await p.locator('.pa-folder,.journey').count(), 0)
  await p.goto(url + 'status')
  await button('立即检查').waitFor()
  await click('立即检查')
  await p.locator('#state').filter({ hasText: 'Hub 在线' }).waitFor()
  await controls('服务状态')
  assert.deepEqual(errors, [])
  console.log('PASS · 跨项目、版本隔离、退出后不可返回、无外网请求')
} catch (e) {
  const p = browser?.contexts()[0]?.pages()[0]
  if (p) {
    console.error('page', new URL(p.url()).pathname)
    if (process.env.PATROL_SCREENSHOTS)
      await p.screenshot({
        path: join(process.env.PATROL_SCREENSHOTS, 'error49.png'),
      })
  }
  throw e
} finally {
  speechService.close()
  model.close()
  await browser?.close()
  try {
    gateway?.stop()
  } finally {
    if (started) await cli('down')
    await rm(home, { recursive: true, force: true })
  }
}
