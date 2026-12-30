import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const base=mkdtempSync(join(tmpdir(),'trial 安装 '))
try{
 const file=join(base,'config.toml')
 const original='model = "example"\r\n[mcp_servers."patrol"]\r\nurl = "http://127.0.0.1:47830/mcp"\r\nhttp_headers = { Authorization = "Bearer synthetic_token" }\r\n\r\n[other]\r\nvalue = 1\r\n'
 const run=(action,success=true)=>{
  const p=spawnSync(process.execPath,[fileURLToPath(new URL('./patrol-agent.mjs',import.meta.url)),action],{encoding:'utf8',env:{...process.env,CODEX_HOME:base,HOME:base,USERPROFILE:base}})
  assert(!/synthetic_token/.test(p.stdout+p.stderr))
  assert.equal(p.status===0,success)
  return readFileSync(file,'utf8')
 }
 writeFileSync(file,original)
 const configured=run('enable')
 assert(configured.includes('PATROL_MCP_KEY')&&configured.includes('stdio')&&!configured.includes('http_headers'))
 const installed=spawnSync(process.execPath,[join(base,'.patrol-agent','patrol-agent.mjs'),'status'],{cwd:base,encoding:'utf8',env:{...process.env,HOME:base,USERPROFILE:base}})
 assert.equal(installed.status,0)
 assert.equal(installed.stdout.trim(),'git_unavailable')
 assert(configured.includes('tool_timeout_sec = 300'))
 const previous=configured.replace(', "JAVA_HOME", "GOPATH", "GOMODCACHE"','')
 assert.notEqual(previous,configured)
 writeFileSync(file,previous)
 assert.equal(run('enable'),configured)
 const old=previous.replace('tool_timeout_sec = 300\r\n','').replace(', "MYSQLD", "CHROME_PATH"','')
 assert.notEqual(old,configured)
 writeFileSync(file,old)
 assert.equal(run('enable'),configured)
 assert.equal(run('enable'),configured)
 assert.equal(run('disable'),original)
 const custom=original.replace('url =','enabled = true\r\nurl =')
 writeFileSync(file,custom)
 assert.equal(run('enable',false),custom)
 console.log('PASS · 隔离用户配置，一次启用、重复无变动、无凭据输出、撤回、定制配置保护')
}finally{rmSync(base,{recursive:true,force:true})}
