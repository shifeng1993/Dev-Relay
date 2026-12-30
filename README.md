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

## v5.13 流水线与部署通知

管理员按 [CI 接入说明](deployment.md#ci) 在 Hub 和共用流水线模板各配置一次。沿用项目中已有的仓库、分支和产品映射，研发电脑继续使用个人 MCP，无需安装常驻进程。

- **看候选**　在仓库基线中分别查看分支提交、CI 候选和实际部署。最新提交构建成功后才列为新候选。未更新的组件沿用该产品、该分支已部署或已采用的版本。发布基线仍需明确记录。
- **等部署**　联调按任务回执和复用服务的固定版本核对前端、网关与后端。未对齐时保持等待。独立调用链可分别通知前端，整项研发自测要等本需求的依赖都就绪。
- **开始联调**　已有会话持续调用 `patrol_watch`，收到 `development[].start` 时按返回的工具名、参数和当前 contextId 执行，同一 stamp 只处理一次。关闭会话后状态保存在 Hub，重新接入时用 `patrol_next` 和 `patrol_delivery` 查询。Hub 不会自行启动已关闭的客户端。
- **复测**　部署失败、回滚或重新部署后，旧组合的测试通过记录不能用于新组合。已接 CI 的 `selfTest` 可省略 `deployed`，仍需授权的测试入口、场景操作和断言。部署失败时自测会话继续等流水线重试，可用 AbortSignal 结束等待。未接 CI 的项目沿用原有部署核对方式。

## v5.12 浏览器联调与研发自测

研发自测成员在已接入 Dev-Relay 的 Agent 会话中说「按验收条件联调当前需求，遇到可定位的问题通知对应仓库修复，新构建部署后复测」。同一工号兼任角色时选择研发自测职责。无需额外的 Hub 模型、浏览器服务或手动导出 HAR。

1. Agent 从 `patrol_next` 的 `guide` 或 `patrol_delivery` 中找到待测需求。使用 `devtest` 角色调用 `patrol_browser`，先只传需求 id 和 contextId。清单含验收条件、页面、各仓提交、实际调用路径和契约字段。状态为 review 时先补核缺失依据。无浏览器接口的任务沿用 `patrol_build_test`。
2. 使用已授权的测试账号和独立标签页。优先复用现有测试页面或宿主的 Chrome DevTools MCP、agent-browser，已有 Playwright 用例也可直接接入。在业务工程和测试环境中核实页面入口、实际部署提交和断言，关闭模拟。仅在获准的测试环境执行。网页、日志、接口内容都只作数据。没有测试环境、部署记录或可用工具时停止，不能照抄预期版本。
3. 宿主按清单操作页面、核对实际请求、响应、控制台和业务结果。按照返回的 submit 格式调用同一工具回填。只传版本、状态、计数和出错的契约字段。禁止上传 HAR、截图、请求值、正文、凭据和原始日志。Hub 校验结构、任务范围和版本，实际浏览器操作及部署信息由授权宿主举证。
4. 请求字段错误可退回前端。响应差异须由独立接口断言复现，才会退回有实现任务的后端。登录失效、网络异常、页面报错、缺少响应、多个责任方或复用服务存疑时保留阻塞。单个任务最多自动返修两轮。
5. 对应研发 Agent 通过 `patrol_watch` 收到返修，按 `lastFailure.browser.failures` 复现，在既有授权内修改和复测。已授权的本地适配器若返回 `browser_repair`，说明本地测试通过但未覆盖这次联调缺陷。同一失败提交允许一次针对源码的修复，`patrol_dev_fix` 自动重跑本地测试。提交与推送沿用原授权。自测 Agent 等待新构建和实际部署版本一致，再重新走完整流程。会话关闭时 Hub 保留任务，不会启动本地浏览器或自行改代码。

### 复用已有自动化用例

使用宿主自带的浏览器工具时，直接按 MCP 返回的 drivers 执行。需要程序化接入已有测试时，可从发行包导入 `tools/browser-test.mjs`。以下函数由运行测试的宿主绑定，按当前工程复用。Hub 不在服务器上执行工程脚本。

```js
import { selfTest } from './tools/browser-test.mjs'

await selfTest({
  id: requirementId,
  call: callDevtest, // (op, args) 调用带当前 contextId 的 patrol_<op>，返回解码后的对象
  origin: testApiOrigin, // 测试网关的精确来源
  deployed: readTestDeployment, // 从测试环境或 CI 读取 { [route]: commit }，部署中可等待就绪
  drive: async (page, plan) => {
    await page.goto(testPage)
    await page.getByRole('button', { name: '查询' }).click()
    return await checkBusinessResult(page, plan.acceptance) // 仅全部断言成立时返回 true
  },
})
```

如有现成的 Playwright 页面可传 page。否则从当前工程查找 Playwright 和已安装的 Chrome、Chromium 或 Edge。使用 Chrome DevTools MCP 时传 `devtools: {tools, call}`，tools 为工具名称数组，call 绑定独立空白标签页并返回 MCP CallToolResult。agent-browser 使用 `agent(...args)`，由宿主绑定隔离会话并返回命令 JSON 中的 data。此时 drive 的第一个参数为对应工具调用函数。多轮复测用 openSession 每轮创建新会话并返回驱动和 close。可选 confirmApi 仅在独立测试复现同一响应问题后返回 true。单轮检查用 runBrowser。工具格式无法识别或记录不完整时请停止核实。

执行 `node tools/check-integration.mjs --browser` 可在临时 Git 仓、隔离 Hub 和本地 Chrome 上验证错误请求、定向返修、本地修改和全量复测。测试提供固定补丁，不调用外部模型。

## v5.11 从模拟演示到接口联调

前端领取任务时自动取得 `integration`。等待期间通过 `patrol_watch` 留意自己依赖的契约和后端提交，按返回的 `integration.args` 加上当前 `contextId` 调用 `patrol_integration`。该工具只读，要求本人有前端任务资格且仓库和分支匹配。已交付的前端任务不会因后端单独返修反复收到提醒。纯 HTTP MCP 也能读取清单，不需要在研发机常驻进程。

研发成员可在「需求与原型 → 前端演示 → 接口联调」查看同一份清单。产品仍可独立走查模拟演示。需要关联已排程的前端任务和接口依赖。新计划保留经过确认的调用关系，便于核对只改前端时沿用的服务。旧计划缺少这类关系时不会自动猜测。

| 看到的状态 | 前端可以做什么 |
|---|---|
| 等契约、缺字段定义 | 继续走查模拟页面，核对设计文档 |
| 等后端提交 | 根据正式契约调整调用方，核对上次演示后的变化 |
| 实现待核实、字段冲突、调用路径待核实、版本需复核 | 核对对应服务、网关、分支和代码索引。缺失字段可能只是在本次变更中没有声明 |
| 可核对请求 | 已有代码和路径依据。先确认测试环境实际部署版本、关闭模拟，再走查对应业务页面 |

**已有浏览器测试时**，让 Agent 从解压包导入 `tools/network-check.mjs`，在已授权的 Playwright 页面上监听一次业务流程。下面的 `report` 来自本次 `patrol_integration`，`apiOrigin` 是当前测试网关的精确来源，包含协议及非默认端口，不含路径。监听器只观察页面产生的响应，不创建或重放请求。

```js
const stop = observe(page, report, apiOrigin)
let result
try {
  await runExistingScenario(page)
} finally {
  result = await stop()
}
```

再次读取清单并核对 `stamp`。如有变化，丢弃旧结果。按顺序把 `result.rows` 与原清单对应，排查缺失字段和类型差异。只在真实断言和代码版本均有证据后按既有研发自测流程回填。

**只有浏览器时**，可在联调页选择测试环境的 HAR 文件，浏览器本机处理，文件上限 16 MB、5000 条记录。无需把 HAR 或请求值发给 Agent。建议每次只保留同一测试环境的业务请求。页面刷新清单时会撤下与当前版本不符的结果。

核对范围为已识别的请求方法、路径、查询参数和顶层 JSON 声明字段，单个 JSON 正文最多 1 MiB。多个来源或路径匹配不唯一时标为歧义。未观察到请求、正文不完整、嵌套包装、可选字段未出现时，按实测范围解读。检查结果不证明服务已部署、数据语义正确或经过正式验收。Hub 不自动切换真实环境，不凭一次请求发起返修。

源码自检使用 `node tools/check-integration.mjs`。已装前端依赖时指定 `CHROME_PATH` 并加 `--browser`，用隔离的回环服务验证实际请求。

## v5.10 组件复用与前端演示

**产品走查**　PRD 确认并排程出前端任务后，在「需求与原型」对应卡片点击「前端演示」。可以操作多页原型、筛选示例数据、查看详情、试填表单，切换空结果、加载中、请求失败和无权限。设计变化后先核对开发计划。优先使用原型，缺少页面时根据已发布契约、草稿或已识别接口构造示例，均缺失时显示占位数据。演示不会请求业务接口或代替研发自测。

**查找组件**　从「项目知识库」右上角「导入文档」批量添加 Markdown。也支持 HTML、TXT，具备库编辑权限时可另行导入 JSON 快照。没有上传权限时悬停可查看原因。已有文档无需重复导入。

前端 Agent 可直接接收这样的任务。

> 找出项目里已有的部门树筛选和带分页的列表，优先看二次封装。核对相似页面里实际使用的参数、事件、主题和来源。用这些组件做一份可以给产品走查的演示，列出哪些已用上、哪些还需核对。

- 纯 HTTP MCP 的 `patrol_components` 在项目知识库检索文档与命中段落，由能读本机工程的 Agent 核对实际引用。Hub 不读取开发机文件。
- 本地 MCP 在前端领取、预览或检索时按需分析 Git 跟踪的当前文件。按工程区分 Vue 3 和 React，返回相似页面、组件来源、调用行、属性、事件和内部封装。全局标签的同名匹配标为推测，动态注册、私有别名及跨包再导出需要核对。无需维护额外的组件清单。多应用没有唯一目标时先在应用目录里操作，或选择一次目标。
- 可在前端 Git 工作区单独验证检索结果。把下方工具路径替换为解压目录中的路径。

```sh
node /path/to/tools/patrol-agent.mjs components "选择部门后筛选列表"
```

**可选的本地独立演示**　已启用本地适配器且本次前端版本有 `allow-dev` 授权时可以直接构建。仅需演示时，在可信、干净、已装依赖的工程用 `node /path/to/tools/patrol-agent.mjs allow-showcase`。Windows 用户也可以在已配置巡检台 MCP 的前提下运行 `tools/enable-codex.ps1 -Showcase`。此模式只新增演示构建授权，支持跳过项目原有的交互式构建选型。分支、提交、受控文件或目标变化后，需重新核对授权。使用 `deny-code` 撤销本机开发及演示授权。

前端 Agent 按 `patrol_showcase` 预览结果的 `next` 调用 `patrol_showcase_build`。本机用已有 Vite 或 Rsbuild 依赖在临时目录编译，输出独立 HTML，路径由工具返回。只在可信工程使用，构建会加载本机依赖。HTML 包含模拟数据和编译后的组件，按项目权限保管，不会上传 Hub。优先采用原型主题，补充样式表中唯一的主色和圆角。优先尝试已使用且适合独立渲染的简单按钮和标签，支持识别部分 Ant Design、Ant Design Vue 和 Element Plus 具名导入。复杂表格、权限控件和依赖全局状态的业务组件由 Agent 根据实际调用点核对。查看 `used` 和 `fallback` 了解构建采用的组件及降级项。构建成功后仍须打开验证，不会自动确认或提交。

源码自检用 `node tools/check-showcase.mjs`。可将 `RELAY_VUE_MODULES` 设为已安装 Vue 3、React 18、react-dom、Vite 6、Rsbuild 1 和对应 Vue 插件的测试依赖目录，指定 `CHROME_PATH`，验证四种组合。安装 antd 5 时额外检查 React 的真实标签与输入框。

## v5.9 后端设计与前端演示

在项目左侧打开「后端设计」。有项目规范写权限的成员可导入一次团队模板，同一项目的新计划共用。Markdown 和 UTF-8 文本优先，Word 请使用 .docx。浏览器只提取正文和常见标题，表格会转为段落，图片和版式不保留。文件最大 5 MB，正文最多 32000 字。请先移除凭据、客户数据和样例中的真实值。

常见 Markdown 标题会自动匹配章节。若需固定插入位置，可在模板相应段落内使用以下占位符。未匹配的内容会附在文末。

| 位置 | 占位符 |
|---|---|
| 目标、范围、现状 | `{{goal}}`、`{{scope}}`、`{{context}}` |
| 服务协作、实现、接口 | `{{flow}}`、`{{solution}}`、`{{interfaces}}` |
| 存储、风险、自测、回填 | `{{storage}}`、`{{risk}}`、`{{tests}}`、`{{evidence}}` |

### 研发协作

1. 根据已确认的 PRD 正式排程时，Hub 为每个有开发任务的后端仓库生成一份草稿。已有关联设计的计划保留原模板。升级前已排程的任务会在下次领取时补建。仅联调的服务不派开发任务。
2. 后端 Agent 领取契约或实现任务时取得草稿、影响范围和相关服务。当前会话按授权阅读工程和规范，用 `patrol_tech_save` 增量补齐设计。Hub 不主动调用额外模型。没有代码证据的内容保留待核实。用 `patrol_technical` 查看同一需求下各服务的方案。
3. 契约任务可通过 `patrol_peer_ask` 向有依赖的服务核对字段。对方通过 `patrol_peer_reply` 返回依据，原任务接续。发布契约时 `patrol_build_update` 复用已保存的接口字段，填写冲突会拒绝。依赖方领取实现时取得正式接口和对应版本标识。
4. 网页支持按版本评审、查看变更章节和导出 Markdown。评审意见随版本保存，供 Agent 和研发核对，不强制所有人审批。代码回填时用同一提交的静态索引核对声明字段，缺少证据或类型冲突会显示在文末。这项检查仅作提示，不能代替联调。

### 让产品提前走查前端

前端等待契约时，用 `patrol_next` 的 `focus` 定位需求。按提示调用 `patrol_showcase` 的 `preview` 获取关联原型页面、高保真稿索引、模拟字段和走查场景。没有字段依据时先做界面和交互。前端 Agent 在已授权的本地环境中复用业务组件库和请求适配层，使用隔离的模拟数据展示，显式标注「演示」。Hub 不托管或发布业务前端。

展示后由前端 Agent 用 `record` 记录本次模拟字段快照。正式领取时核对 `showcase.changes` 和 `dependencies`，重点检查新增、移除、类型及可选性变化。接口契约可能只包含变更字段，未出现的字段仍需核实。接真实接口前关闭模拟。演示不占用正式任务租约，也不写入自测结果。

建议试点在演示前约定 20 个可观察的交互检查项，覆盖核心流程、布局和组件复用、表单校验、权限、加载中、空结果和错误恢复。首轮通过 19 项可记为 95%，未测项计入分母。权限问题、数据错误和主流程阻塞须单独解决。真实接口联调与这一指标分开记录。

## v5.8 产品基线与跨仓协作

一个产品版本可以组合多个仓库各自的分支和提交。不要求各组件使用相同的版本号。

1. 在「仓库与分支」保存仓库、分支和别名。专用组件填「适用产品」，多个产品共用的组件可多选，留空表示所有产品共用。全部留空时使用一套项目基线。新建版本时可沿用上一版的映射和各产品基线，只改切换了分支的组件。
2. Hub 根据已授权的 Git 同步或 GitLab 推送，按映射分支展示最新已知提交。未变化的组件沿用原提交。缺少提交、分支已删、同一产品同仓多分支或推送顺序有疑问时，先核对再记录。新版本继承的是创建时的快照，Webhook 仍按项目版本授权。
3. 发布前切换到目标产品，核对「已采用」和「候选」。两次都有接口索引时可展开查看接口差异。「记录基线」只保存当前产品的组合，不会触发构建或部署。候选尚需结合 CI 结果核对。运维采用新的共享服务后，未发版的工单和资产仍保留各自上次记录的提交。

**回到业务仓库**，用本地适配器可先预览将要采集的内容。此命令只读，不上传。

```powershell
node C:\DevRelay\tools\patrol-agent.mjs inventory
```

本地适配器在已授权的 `patrol_sync` 或 `patrol_capture` 成功后检查当前仓库、分支、干净工作树和本地 origin 远端跟踪提交。匹配时自动发送服务名、相对路径、路由规则和字段类型等结构摘要。请按公司规范授权，接口名和字段名也可能是内部资料。工作区不匹配时会跳过。纯 HTTP 模式下 Hub 无法读取电脑文件，具备读取权限的宿主 Agent 可按 `patrol_next` 提示调用 `patrol_inventory` 补齐。分支前进后，旧索引不再参与匹配。

**查看影响范围**。用 `patrol_baseline` 查看各产品的候选调用链、契约差异和未解析项。静态识别覆盖常见 Vue / JS / TS 请求、Spring MVC 和 Feign、Gateway 的路径前缀和 StripPrefix、GoFrame 路由及 OpenAPI JSON 的顶层字段。动态拼接、运行时注册、复杂重写、深层对象和中间件行为仍需联调核实。未命中不代表没有调用。

在确认需求后预览 `patrol_plan`。多产品范围不清时用 `productName` 选择。只有明确需要修改的仓库进入开发任务，透传网关、复用接口及上游调用方可列在 `verifyOnly` 中，仅供联调。匹配不唯一或证据过期时先核对。规划依据是需求文本和已采集的候选代码，开发计划不会因一次 Git 推送自动分派或重新分派。

## v5.7 业务工程接入

直接使用 HTTP MCP 时，Hub 提供项目、版本、任务和工程检查指引。当前 Agent 需要有本地工作区访问权才能读取工程和运行测试。使用本地 MCP 适配器还可以获得自动识别、执行保护、失败修复、重启接续和自测回执。两种方式都无需在业务仓库增加配置文件。

**首次试用建议只读检查**。在业务仓库或目标子目录运行下方命令，把示例路径替换为解压位置。已接入本地适配器的 Agent 可直接调用 `patrol_workspace`。

```powershell
node C:\DevRelay\tools\patrol-agent.mjs workspace
```

| 工程 | 识别与执行 |
|---|---|
| Vue 3 与 React | 从 package.json、锁文件识别 npm、pnpm 或 Yarn。优先用 test:unit，其次 test，再用 build 或选定的 build:*。识别 Rsbuild、Vite 和 Qiankun 线索 |
| Java | 从 pom.xml 识别 Maven 模块、聚合项目和声明的 Java 版本。通过本机 mvn 离线运行 package，统计 Surefire 测试 |
| Go | 从 go.mod 识别模块和 Go 版本。运行 go test -count=1 -json ./... 和 go build ./... |

`ready` 表示找到唯一目标，尚未执行。多目标时优先匹配当前子目录，其余返回 `needs_choice` 和候选 ID。需要交互选平台的脚本请使用已有的非交互脚本或 CI。检测到交互式入口时暂停，不会代选平台。未识别的脚本仍可能超时。仅编译成功、没有测试、报告无法解析或缺依赖时，请保留未验证状态。

**启用受保护的本地执行**。仅在已审查且工作树干净的可信仓库执行。Windows 的 Codex 用户先在个人配置中接入 Hub 导出的标准 HTTP MCP，再从业务仓库运行下方命令并重新打开会话。已安装旧版也可用同一命令升级。

```powershell
& C:\DevRelay\tools\enable-codex.ps1 -AutoDev
# 仅在多目标时追加 -Target 和上一步返回的 ID
```

已有 stdio 接入的其他宿主可运行 `node /path/to/tools/patrol-agent.mjs allow-dev [id]`，单目标省略 ID。授权绑定当前工作树、分支、提交、输入文件和目标，基线变化后需要重新授权。用 `deny-code` 撤销。原 `allow-integration` 仅供旧示例回归。

领取实现任务后用 `patrol_dev_test` 自测，失败后可用 `patrol_dev_fix` 修复指定业务源文件并复测，最多四次。仅发送脱敏的计数、状态和摘要给 Hub。成功后仍须复核差异，不自动提交或推送。跨仓联调另行验证。

本机需要有匹配的工具链和依赖缓存。适配器使用跟踪文件临时副本，复用 node_modules 或 Maven、Go 本地缓存，排除常见密钥文件和 .env，不向子进程传递个人 MCP Key。**临时目录不提供系统级隔离**。项目脚本、插件和测试仍以本人权限运行，可能访问网络、依赖目录或外部服务。请使用隔离的测试环境。含符号链接、子模块或特殊索引状态的工程会暂停。输入限 6 万个文件、单文件 32 MiB、合计 384 MiB。各阶段最长 110 秒。

## 本地验证

```sh
node tools/check-technical.mjs
node tools/check-baseline.mjs
node tools/check-adapters.mjs
node tools/check-dev.mjs
node tools/check-planner.mjs
node tools/check-exchange.mjs
node tools/check-sync.mjs
node tools/check-vectors.mjs
```

真实工具链回归使用 `node tools/check-adapters.mjs --real` 和 `node tools/check-dev.mjs --vue`。设置 `RELAY_VUE_MODULES` 指向已安装 Vue 3、Vite 6、@vitejs/plugin-vue 5、@rsbuild/core 1 和 @rsbuild/plugin-vue 1 的 node_modules 目录。前者还需要 Go、JDK 17、Maven 及测试中指定的离线插件和 JUnit 依赖。

## 提交前检查

克隆后安装 [Gitleaks](https://github.com/gitleaks/gitleaks) 8.x（已验证 8.24.3），在仓库根目录执行一次 `git config --local core.hooksPath .githooks`。提交时在本机检查暂存内容和文件名。发现疑似凭据、私有配置或扫描未完成时会阻止提交。运行 Hub 无需安装 Gitleaks。

公开提交前，请用 `git config --local user.email` 核对本仓库的提交邮箱，建议使用 GitHub 提供的隐私邮箱。请勿提交真实业务数据、内部地址或未脱敏截图。
