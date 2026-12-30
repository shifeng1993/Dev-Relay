# Dev-Relay

面向研发团队的需求协作工作台。Hub 提供需求澄清、原型画布、项目知识库和跨 Agent 协作，成员通过浏览器和个人 MCP Key 接入。

## 从源码构建

使用 Node.js 22.22.0 或更高版本和 npm。在仓库根目录执行以下命令。

```sh
npm --prefix web ci
npm --prefix web run build
node run.mjs doctor
```

中文向量模型和词表随 Git 仓库一起提供，无需 Git LFS。构建时校验本地文件的 SHA-256，无需连接 Hugging Face。如果之前已成功安装依赖，只在下载模型时报错，执行 `git pull --ff-only` 后直接重跑 `npm --prefix web run build`。

内网安装依赖可使用内部 npm 镜像或离线缓存。若源码副本缺少模型文件，仍可设置 `BGE_DIR` 指向包含 `model_quantized.onnx` 和 `vocab.txt` 的目录。构建后执行 `python3 tools/build.py` 可生成 Hub ZIP，部署端只需 Node.js。

## 启动 Hub

从源码构建或解压 Hub 包后，复制 `directory.example.json` 为 `directory.json`，填写 LDAP 配置。首次启动时把示例工号换为实际管理员工号。

```sh
node run.mjs serve --admin 001
```

以后使用 `node run.mjs serve` 启动。`--admin` 会整体替换管理员名单。浏览器打开启动日志中的地址，登录后创建项目，在「MCP 服务」取得个人配置。部署和语音接入见 [HTTP 与 HTTPS 网关部署](deployment.md)。

## 本地验证

```sh
node tools/check-planner.mjs
node tools/check-exchange.mjs
node tools/check-sync.mjs
node tools/check-vectors.mjs
```

## 提交前检查

克隆后安装 [Gitleaks](https://github.com/gitleaks/gitleaks) 8.x（已验证 8.24.3），在仓库根目录执行一次 `git config --local core.hooksPath .githooks`。提交时在本机检查暂存内容和文件名。发现疑似凭据、私有配置或扫描未完成时会阻止提交。运行 Hub 无需安装 Gitleaks。

公开提交前，请用 `git config --local user.email` 核对本仓库的提交邮箱，建议使用 GitHub 提供的隐私邮箱。请勿提交真实业务数据、内部地址或未脱敏截图。
