# 巡检台 Hub 5.19.1-rc.1 部署

**没有域名时**　同机 Nginx 可使用 [IP 自签工具](ip-https/README.md)，入口为 https://内网IPv4:8443 。使用生成的 patrol.conf 即可，跳过下面的域名站点安装步骤。

每套 Hub 选一个用户入口。Windows 浏览器和 Agent 使用同一个入口，MCP 在该地址后加 `/mcp`。无需 Remote SSH、Windows 常驻程序或独立语音端口。

| 使用方式 | 用户访问地址举例 | Hub 监听 | 录音 |
| --- | --- | --- | --- |
| HTTP 直连 | http://10.0.0.20:47830 | 10.0.0.20:47830 | 远程浏览器一般不开放麦克风，仍可记录操作、标注、补文字 |
| 同机 Nginx | https://patrol.example.com | 127.0.0.1:47830 | 浏览器信任证书并允许麦克风后可用 |
| 另一台公司网关 | https://patrol.example.com | 10.0.0.20:47830 | 同上，需转发 WebSocket |

首次安装使用 Node.js 22.22.0，按 README 准备 directory.json。命令中的管理员 001、域名、地址和证书路径都要换成实际值。已有系统先停服、备份整个 .patrol-agents-21 和配置，使用原服务账号、PATROL21_HOME 和 LDAP 配置。已有管理员时省略 --admin，传入会替换名单。

### 从旧版更新

升级 v5.19.1 时先用独立目录验证新包，核对本地 Git 差异。若内网单独修改过 LDAP 绑定或部门映射，保留原改动并在隔离环境合并验证，不要直接覆盖。备份原程序、数据、服务配置和 CI 绑定。开发机使用本地 MCP 适配器时同步更新工具目录并重启宿主会话，沿用原个人配置。服务与个人电脑可以使用同一发行包。只使用 HTTP MCP 的宿主无需安装本地工具，断线恢复能力以宿主为准。

## 项目群通知

在 Hub 所在的 Linux 服务器上，使用已有的 `PATROL_CHANNELS` 文件或新建一个仅服务账号可读的 JSON 文件。项目只需配置一次。把下面的示例项目编号和地址换成实际值，已有 `channels` 个人配置时保留该数组。

```json
{
  "groups": [
    {
      "projectNo": "APP",
      "webhook": "https://example.invalid/replace-with-your-robot-webhook",
      "keyword": "巡检台"
    }
  ]
}
```

如果机器人启用了加签，在同一条目增加 `signSecret`。自定义关键词须与机器人设置相符。省略 `projectVersion` 适用该项目所有版本，仅试点一个版本时填该字段。每个项目版本只允许命中一条群配置，重叠时跳过群推送。群机器人由项目共用，不需要给成员逐个开通。原个人 `channels` 仍按个人订阅生效，同一地址由群通知合并发送。

手动启动前执行 `export PATROL_CHANNELS=/etc/patrol/channels.json`，或在 systemd 的 `[Service]` 中加入 `Environment=PATROL_CHANNELS=/etc/patrol/channels.json`，重载服务配置并重启 Hub。不要提交配置文件或把机器人地址、签名密钥发给 Agent。Hub 须能访问该 Webhook。停用时移除该群条目即可，不影响 MCP 查询。

群内只发项目编号、版本、角色与事项类型、数量和短码，不发需求正文、仓库地址、工号、Key 或票据。使用项目成员可见的群。短码最多保留 7 天有效期，Hub 只按当前账号、权限、任务状态和仓库分支返回相符内容。已处理、未分配给本人或已失效的短码无法领取任务。普通查待办不需要短码。

服务端复用现有约 3 秒调度周期，按项目版本合并新事项，同一群地址限频，重启沿用已发送记录。明确拒收时最多尝试 3 次，超时或回执不明时避免重复投递。漏收可直接说「开始今天的工作」。群消息只负责提醒，处理状态由 MCP 回填。无需开通钉钉入站回调、监听本机端口或设置定时模型请求。

## 1. 直接使用 HTTP

新装或从网关切回直连，在 Hub 目录运行以下命令。

```sh
node run.mjs serve --direct --ip 10.0.0.20 --admin 001
```

首次安装默认直连，单网卡时可省略 --ip。HTTP 登录和 MCP 请求在网络上使用明文，仅用于允许明文的隔离试用网和测试账号。请限制端口访问。localhost 和 127.0.0.1 的浏览器例外只对用户本机成立。

## 2. 通过 HTTPS 网关录音

准备一个内部 DNS 名称以及公司终端和 Agent 宿主信任的证书链。使用独立域名根路径，不支持子路径。只需在 Nginx 部署证书，Hub 保持 HTTP。没有证书时可使用公司已有的 HTTPS 入口。

**Nginx 和 Hub 同机**，在 Hub 目录执行以下命令。

```sh
node run.mjs serve --public-url https://patrol.example.com --admin 001
```

**公司网关在另一台机器上**，例如 Hub 为 10.0.0.20，网关回源地址为 10.0.0.10。使用下面这条命令代替同机命令。

```sh
node run.mjs serve --public-url https://patrol.example.com --ip 10.0.0.20 --gateway-ip 10.0.0.10 --admin 001
```

--gateway-ip 填 Hub 实际看到的网关来源 IPv4，与用户工号和登录无关。当前支持一个固定来源。仅允许该网关连接 Hub 的 47830，保护网关与 Hub 之间的 HTTP 链路。切回同机网关时显式使用 --gateway-ip 127.0.0.1 并去掉 --ip。LDAP 仍沿用原协议，网页 HTTPS 不会加密 LDAP 或网关回源链路。

**Nginx 配置**，将随包的 patrol-nginx.conf 交给网关管理员。在 Nginx 的 http 块中 include 一次。例如在已加载 conf.d/*.conf 的环境下，将文件放到 /etc/nginx/conf.d/patrol.conf。

1. 把两处 patrol.example.com 换为实际域名，填写证书链和私钥路径。外部端口若为 8443，将 listen 改为 8443，--public-url 也需加 :8443。
2. 同机保留 proxy_pass 指向 127.0.0.1:47830。独立网关改为 http://10.0.0.20:47830。已有自定义端口的实例以实际端口为准。
3. 保留外部 Host（含非默认端口），透传浏览器原始 Origin，覆盖 X-Forwarded-Proto 为 https。保留 Cookie、Authorization 和 WebSocket Upgrade。禁止转发 /v1/ 管理接口。
4. 让管理员在网关执行 `nginx -t`，成功后按现有方式重载，例如 `systemctl reload nginx`。不要将私钥放入巡检台目录或压缩包。

## 3. 重启和切换

serve 前台运行，deploy 后台启动，参数相同。入口设置保存在原数据目录。重启时不传入口参数会沿用上次配置。切换前先停止原进程，前台按 Ctrl+C，后台用 `node run.mjs down`，systemd 用 `systemctl stop patrol-hub`。用另一种方式的命令重新启动。原数据目录和 LDAP 配置保持一致时，项目及个人 MCP Key 保留，浏览器需重新登录。更新 Agent 的 MCP 地址及已登记的 GitLab Webhook 地址。

使用随包 systemd 模板时，首次设置可按 README 的服务账号和数据目录执行 `node run.mjs deploy --public-url https://patrol.example.com --admin 001`，再按原步骤 down 并启动服务。也可将对应参数直接写入模板的 ExecStart，执行 daemon-reload 后启动。切换模式时记得同步修改显式参数。

## 4. 验证

- 在 Hub 账号下运行 `node run.mjs health`，确认 url 是预期入口。在 Windows 打开入口加 `/healthz`，应看到 Hub READY。网关模式下不能用内网 HTTP 地址代替外部地址。
- 登录后打开「MCP 服务」，核对服务地址。网关示例应显示 https://patrol.example.com/mcp。无需重新领取原 Key。
- 允许浏览器访问麦克风，焦点放到普通文本框，按住右 Alt 说话后松开。再由需求负责人进入画布进行语音澄清。若需要流式 ASR，先在个人设置里配置 Key，且 Hub 必须能连接获准的识别服务。未允许音频外发时请先配置内网兼容服务，见 README。
- 使用流式 ASR 时，浏览器网络面板中的 /identity/asr-stream 应为 WSS，握手返回 101。101 仅证明网关握手，最终还需验证文字转写。若出现 forbidden，检查 Host、Origin、网关来源和 X-Forwarded-Proto。502 则核对回源地址、监听端口和防火墙。
- 如无麦克风提示，检查页面证书、站点权限及 `window.isSecureContext`。服务器启动成功不代表证书受信、LDAP 登录或 ASR 服务均已实测。

参考 [Nginx WebSocket 代理说明](https://nginx.org/en/docs/http/websocket.html) 和 [浏览器麦克风权限](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)。

<a id="ci"></a>
## 可选的 CI 构建与部署通知

Hub 通过回调获知部署结果。接入只需改 Hub 和共享流水线模板。未配置时接口关闭，原有浏览器联调流程可继续使用。

### 1. 在 Hub 绑定目标环境

先核对项目版本下各组件的仓库、分支和产品归属。每个项目版本的每个产品支持一个测试环境。不同产品可复用仓库，分别上报各自环境的部署结果。没有产品分组时使用空字符串。新版本需添加对应的绑定。

用 `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"` 为每个绑定生成独立令牌。使用以下结构在代码目录外创建 `/etc/dev-relay/ci-hooks.json`，替换示例值，限制为 Hub 服务账号可读。不要使用个人 MCP Key。

```json
[
  {
    "projectNo": "DEMO",
    "projectVersion": "R1",
    "product": "运维",
    "environment": "test",
    "token": "<替换为生成的独立令牌>"
  }
]
```

启动前设置 `PATROL_CI_HOOKS=/etc/dev-relay/ci-hooks.json`。使用 systemd 时在该服务的 [Service] 段加入 `Environment=PATROL_CI_HOOKS=/etc/dev-relay/ci-hooks.json`，重载服务配置并重启 Hub。修改绑定后也需要重启。首次接入时按实际部署记录为现有组件各补报一次 deploy success，以后只报有变化的组件。无法确认的版本留空等待，禁止用分支最新提交代替实际部署记录。

### 2. 共享流水线配置一次

把发行包的 `tools/ci-report.mjs` 放在受信任的共用执行机上（Node.js 22.22+，无 npm 依赖）。设置 `RELAY_CI_URL` 为 Hub 的完整回调地址，例如 `https://patrol.example.com/hooks/ci`，将绑定令牌存入流水线的受保护、掩码变量 `RELAY_CI_TOKEN`。只给受信任的上报步骤使用。优先使用 HTTPS。不要把令牌传给不可信的分支脚本。

| 上报字段 | 默认读取 | 其他 CI 或独立部署任务可覆盖 |
| --- | --- | --- |
| repository | CI_PROJECT_URL | RELAY_REPOSITORY，使用已映射的业务仓库地址，不含凭据 |
| branch | CI_COMMIT_BRANCH | RELAY_BRANCH，使用构建来源分支 |
| commit | CI_COMMIT_SHA | RELAY_COMMIT，使用制品对应的完整小写 Git 提交 |
| sequence | CI_PIPELINE_ID | RELAY_SEQUENCE，递增正整数 |

将下列命令分别放到对应事件的步骤中。构建和部署分离时，部署任务从实际制品元数据取仓库、分支和提交，不能取部署脚本自身的 Git 信息。

```sh
# 构建完成
node /opt/patrol/tools/ci-report.mjs build success
# 开始替换环境中的制品
node /opt/patrol/tools/ci-report.mjs deploy running
# 仅当目标实例完成切换且健康检查通过
node /opt/patrol/tools/ci-report.mjs deploy success
# 失败分支改报 deploy failed 或 build failed，取消时用 canceled
```

同一绑定、仓库和分支的 build 与 deploy 分别排序。一次操作的 running 与终态使用同一序号。重试、重新部署和回滚使用更大的序号，回滚提交填回滚后实际运行的版本。若 CI 重跑复用同一流水线号，应从首次接入起使用包含尝试次序的递增序号。网络重发重复使用原事件。丢失回调时按实际记录补报，Hub 不主动查询流水线。

### 3. 没有 Node 的流水线

可直接发送 `POST /hooks/ci`，请求头包含 `Authorization: Bearer <令牌>` 和 `Content-Type: application/json`。正文仅允许以下六项，不上传日志、密钥或业务数据。

```json
{"repository":"https://git.example.com/team/service","branch":"main","commit":"0123456789abcdef0123456789abcdef01234567","stage":"deploy","status":"success","sequence":102}
```

HTTP 200 返回 recorded（已记录）、unchanged（重复）或 ignored（迟到）。403 检查令牌与入口，404 检查是否启用，409 检查仓库映射、载荷及序号冲突。各 CI 平台可在公共模板映射上述变量或直接转发标准事件，平台原始回调格式需在内网核对。

### 4. 验收

在测试环境选一条只读查询。先上报构建成功，确认联调仍等待。再按部署记录逐个上报依赖，确认另一产品的同名服务不能解除等待。最后一个依赖就绪时，观察在线 Agent 的 `patrol_watch` 返回 start。使用测试账号完成查询并回填，再用更大序号上报回滚，确认旧证据失效。部署失败先排查环境，不自动退回业务代码。该接口不触发实际部署。
