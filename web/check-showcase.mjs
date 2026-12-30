// Optional real builds. Supply a fixture node_modules with Vue 3 / React 18, Vite, Rsbuild and their Vue plugins.
import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { existsSync, mkdirSync, writeFileSync, cpSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
export async function verify({ home, mcp, base, keys, repos }, id, key) {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  })
  try {
    for (const [kind, tool] of [
      ['vue', 'vite'],
      ['react', 'vite'],
      ['vue', 'rsbuild'],
      ['react', 'rsbuild'],
    ]) {
      const cwd = join(home, kind + tool)
      mkdirSync(join(cwd, 'src/components'), { recursive: true })
      const write = (file, data) => writeFileSync(join(cwd, file), data)
      const vue = kind === 'vue'
      const withTag = !vue && existsSync(join(process.env.RELAY_VUE_MODULES, 'antd'))
      write(
        'package.json',
        JSON.stringify({
          dependencies: { [kind]: vue ? '^3.5' : '^18' },
          scripts: { build: tool + ' build' },
        }),
      )
      write('.gitignore', 'node_modules\n')
      const ext = vue ? '.vue' : '.jsx'
      write(
        'src/components/TeamButton' + ext,
        vue
          ? '<template><button data-real="yes"><slot/></button></template>'
          : 'import React from "react"; export default function TeamButton({children,...rest}){return <button data-real="yes" {...rest}>{children}</button>}',
      )
      write(
        'src/AlarmList' + ext,
        vue
          ? '<script setup>import TeamButton from "./components/TeamButton.vue"</script><template>告警列表<TeamButton @click="reload">查询</TeamButton></template>'
          : 'import TeamButton from "./components/TeamButton";export default ()=> <TeamButton onClick={reload}>查询</TeamButton>',
      )
      if (withTag)
        write(
          'src/Status.jsx',
          'import {Tag,Input} from "antd"; export default ()=> <><Tag>正常</Tag><Input/></>',
        )
      const env = { ...process.env, HOME: home, PATROL_STATE_DIR: join(home, 'state') }
      const git = (...args) => execFileSync('git', args, { cwd, env })
      git('init', '-q', '-b', 'main')
      git('remote', 'add', 'origin', 'https://' + repos.front + '.git')
      git('add', '.')
      git('-c', 'user.name=Fixture', '-c', 'user.email=dev@example.invalid', 'commit', '-qm', 'test')
      cpSync(process.env.RELAY_VUE_MODULES, join(cwd, 'node_modules'), {
        recursive: true,
        verbatimSymlinks: true,
      })
      const agent = join(base, 'tools/patrol-agent.mjs')
      execFileSync(process.execPath, [agent, 'allow-showcase'], { cwd, env })
      const child = spawn(process.execPath, [agent, 'stdio'], {
        cwd,
        env: { ...env, PATROL_MCP_KEY: keys.front, PATROL_MCP_URL: mcp },
        stdio: ['pipe', 'pipe', 'inherit'],
      })
      const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
      const send = async (name, args, error = false) => {
        child.stdin.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: name ? 'tools/call' : 'tools/list',
            params: { name, arguments: args },
          }) + '\n',
        )
        const msg = JSON.parse((await lines.next()).value)
        assert.equal(!!msg.result?.isError, error, JSON.stringify(msg).slice(0, 350))
        return name && !error ? JSON.parse(msg.result.content[0].text) : msg.result
      }
      try {
        const list = (await send()).tools.map((t) => t.name)
        assert(list.includes('patrol_showcase_build') && !list.includes('patrol_dev_fix'))
        const { contextId } = await send('patrol_next', {
          asRole: 'front',
          repository: repos.front,
          branch: 'main',
        })
        const info = await send('patrol_components', { query: '告警查询', contextId })
        assert.equal(info.reuse.components[0].name, 'TeamButton')
        const preview = await send('patrol_showcase', { id, key, action: 'preview', contextId })
        const { tool: op, args } = preview.next
        await send(op, { ...args, stamp: 'stale' }, true)
        const result = await send(op, args)
        assert(result.used.button, JSON.stringify(result))
        const page = await browser.newPage()
        page.setDefaultTimeout(4500)
        const issues = []
        page.on('pageerror', (err) => issues.push(err.message.slice(0, 100)))
        page.on('request', (r) => {
          if (/^https?:/.test(r.url())) issues.push('network')
        })
        await page.goto(pathToFileURL(result.file).href)
        assert.deepEqual(issues, [])
        const real = (text) => page.locator('[data-real=yes]').filter({ hasText: text }).first()
        if (withTag) {
          await page.locator('.ant-tag').first().waitFor()
          await page.locator('input.ant-input').waitFor()
        }
        await real('详情').click()
        await page.getByText('记录详情').waitFor()
        await page.getByLabel('演示状态').selectOption('请求失败')
        await real('重试').click()
        await page.getByLabel('搜索演示数据').fill('不存在的值')
        await page.getByText('没有匹配的数据').waitFor()
        await real('重置').click()
        await real('详情').waitFor()
        assert.deepEqual(issues, [])
        await page.close()
        assert.equal(String(git('status', '--porcelain')), '')
        write('src/extra.js', '')
        await send(op, args, true)
        console.log(
          'PASS ·',
          kind,
          tool,
          '本地 MCP、组件引用、独立 HTML、Chrome 点击与重试、无接口请求、工作区保护',
        )
      } finally {
        child.stdin.end()
      }
    }
  } finally {
    await browser.close()
  }
}
