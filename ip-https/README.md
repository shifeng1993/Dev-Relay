# 巡检台 5.19.0-rc.1 使用内网 IP 开启 HTTPS

本工具可选，适用于允许自行设置信任的内网试用环境。支持同一台 Linux 上的 Hub 和 Nginx，默认 Hub 监听 127.0.0.1:47830，Nginx 独占 8443。服务器尽量使用固定内网 IP。客户端换座位或 IP 不影响登录。

## 1. Linux 生成

把本目录放到受保护的位置，进入目录，用普通用户执行以下命令，换成 Nginx 所在机器实际内网 IPv4。

```sh
sh issue-ip.sh 10.0.0.20
```

首次会创建加密的根私钥，按提示设置口令并重新输入以签发证书。记录脚本输出的 server.开头目录名和 SHA256。根证书 5 年，服务器证书 180 天。生成后妥善离线保管 private 目录及口令。根私钥能签发其他网站的证书，切勿发给用户或放入站点目录。服务器私钥也不能发给用户。

## 2. Linux 部署

确认 Nginx 支持 TLS 1.2/1.3，http 块会加载 conf.d/*.conf，且 8443、下面的文件名没有被其他站点使用。把第一行换成刚才输出的目录，已部署过的实例先备份原配置和密钥。以下命令适合使用系统 Nginx 服务的机器。

```sh
OUT=./server.XXXXXXXX
sudo install -d -m 700 /etc/nginx/ssl/patrol-ip
sudo install -m 600 "$OUT/patrol.key" "$OUT/patrol.fullchain.pem" /etc/nginx/ssl/patrol-ip/
sudo install -m 644 "$OUT/patrol.conf" /etc/nginx/conf.d/patrol-ip.conf
sudo nginx -t && sudo systemctl reload nginx
```

若 Nginx 尚未启动，将 reload 换成 start。只向获准的客户端开放 TCP 8443。用原 Hub 账号、原数据目录，先停旧进程并备份。在 Hub 目录运行下列命令。首次部署还需准备 directory.json 和 --admin 管理员工号。已有 systemd 服务按 Hub 网关指南更新启动参数并重启，不要重复启动。原来用独立网关时另加 --gateway-ip 127.0.0.1 并去掉 --ip。

```sh
node run.mjs serve --public-url https://10.0.0.20:8443
```

## 3. Windows 信任一次

仅复制 Patrol-Root.cer。在文件所在目录打开 PowerShell，先检查 SHA256，与 Linux 端通过独立可信渠道确认的值逐字比对。

```powershell
Get-FileHash .\Patrol-Root.cer -Algorithm SHA256
```

公司策略允许并核对一致后，执行以下命令，确认导入到当前用户的受信任根证书颁发机构。保留输出的指纹，以便停用。若受管理的电脑阻止导入，请交 IT 分发。

```powershell
Import-Certificate -FilePath .\Patrol-Root.cer -CertStoreLocation Cert:\CurrentUser\Root
```

完全退出再打开浏览器，访问 https://10.0.0.20:8443/healthz 。应无证书警告并显示 Hub READY。然后访问首页，允许麦克风，测试右 Alt 和语音澄清。若有警告，检查 IP、时间、证书和信任策略，不要强行跳过。流式 ASR 还要求 Hub 能连到配置的识别服务。

MCP 改为 https://10.0.0.20:8443/mcp ，原个人 Key 沿用。部分 Agent 有独立证书库，需要按其支持方式额外信任根证书。private/root.crt 是同一根证书的公开 PEM 格式。不要关闭 TLS 校验。

## 4. 续签或停用

到期前或服务器 IP 变化时，在原工具目录恢复原 private 目录，使用相同命令签发新证书，安装新文件并重载 Nginx。保留同一根证书时 Windows 无需重复导入。IP 变更时同步调整 Hub --public-url 和 MCP 地址。

停用时，运行 certmgr.msc，在当前用户「受信任的根证书颁发机构 → 证书」中按导入时记录的指纹核对，只移除本次试用根证书。请勿按名称批量删除。
