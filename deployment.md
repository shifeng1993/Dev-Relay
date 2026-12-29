# 巡检台 Hub 5.6.0-rc.1 部署

**没有域名时**　同机 Nginx 可使用 [IP 自签工具](ip-https/README.md)，入口为 https://内网IPv4:8443 。使用生成的 patrol.conf 即可，跳过下面的域名站点安装步骤。

每套 Hub 选一个用户入口。Windows 浏览器和 Agent 使用同一个入口，MCP 在该地址后加 `/mcp`。无需 Remote SSH、Windows 常驻程序或独立语音端口。

| 使用方式 | 用户访问地址举例 | Hub 监听 | 录音 |
| --- | --- | --- | --- |
| HTTP 直连 | http://10.0.0.20:47830 | 10.0.0.20:47830 | 远程浏览器一般不开放麦克风，仍可记录操作、标注、补文字 |
| 同机 Nginx | https://patrol.example.com | 127.0.0.1:47830 | 浏览器信任证书并允许麦克风后可用 |
| 另一台公司网关 | https://patrol.example.com | 10.0.0.20:47830 | 同上，需转发 WebSocket |

首次安装使用 Node.js 22.22.0，按 README 准备 directory.json。命令中的管理员 001、域名、地址和证书路径都要换成实际值。已有系统先停服、备份整个 .patrol-agents-21 和配置，使用原服务账号、PATROL21_HOME 和 LDAP 配置。已有管理员时省略 --admin，传入会替换名单。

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
