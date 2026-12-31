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

## v5.20 在 Hub 和 Agent 中阅读同一份手册

「项目概览」优先列出与本人待办相关的需求，并显示最近五条工作记录。从概览或需求列表点击「手册」，也可点击工作日志中的需求名称，直达对应章节。

在左侧切换开发手册、联调文档、研发自测和交付时保留当前需求。目录支持按序号、标题、需求编号搜索，点击结果后定位。下载可选 Markdown 或离线 HTML，下载单条前请核对菜单里的需求编号和标题。

「工作日志」自动汇总 Hub 收到的需求协作、设计稿、开发、自测和知识库变更，具备成员管理权限的用户还可在网页查看项目管理记录。默认显示团队，可按人员、日期范围、需求筛选，切换「个人」只看本人。下载沿用当前筛选。按 UTC+8 的开始日期分组，耗时表示任务领取至回填、提问或交接的间隔。单点事件只显示记录时间。

Agent 可用 `patrol_document` 传 `stage=log` 查看团队日志，传 `view=mine` 查看本人日志。可选 `id` 和 `from`、`to`（YYYY-MM-DD，含首尾两日），团队视角可用 `person` 精确匹配日志显示名。

Agent 复用现有 MCP。调用 `patrol_document` 时沿用当前 `contextId`，传 `stage` 和需求 `id` 可只取一个章节。阶段可选 `development`、`integration`、`testing`、`handover`、`log`。省略 `id` 读取该阶段全部需求，同时省略两个参数仍返回原 PRD 和修订历史。引用时用项目、版本、需求编号和原条号，章节序号仅供阅读。

## v5.19.1 写入恢复与个人模型撤权

沿用现有 MCP、账号和数据目录。先升级 Hub。已用本地适配器的开发机同步新版工具并重开宿主会话，无需新增配置或后台进程。

- 本地适配器为写入建立独立连接。任务领取沿用原 requestId，研发更新自动生成 requestId。连接重置、短暂不可达、502/503/504 或回执不完整时，这两类操作可在 30 秒总期限内用同一请求最多重试 5 次。权限拒绝立即停止。其他写入和旧 Hub 的无编号更新不自动重放。
- Hub 在工作区同一事务内记录研发更新的请求指纹和回执，保留 24 小时，后续更新时清理过期记录。仅在调用身份、请求内容和任务状态仍匹配时返回原回执。不得借重试延长已失效的租约或覆盖更新进度。HTTP 直连可在 patrol_build_update 传 requestId，跨请求保留同一编号由宿主负责。旧客户端仍可省略。
- 收到 stale_write_receipt、write_id_conflict 或 hub_write_uncertain 时，保留现场，先用 patrol_today、patrol_delivery 或 patrol_recover 核对状态。不要换新编号盲目重发。没有重新授权时不得重新执行本地修改。
- 个人模型分工在出队后复核登录、成员和配置。用户退出或更换个人模型时，Hub 复核尚在等待的分工请求并中止失效请求，已发送的数据无法撤回。迟到的无效结果不会用于派工。
- 用 node tools/check-reliability.mjs 验证重启和回执丢失，用 node tools/check-personal.mjs 验证撤权。两项使用临时目录和本机回环服务，不调用企业模型。

## v5.19 开工与按需查询

> 继续我当前分支的任务。先确认项目、版本和进度，只展开当前需求。遇到冲突或缺少授权时告诉我。

沿用已有 MCP，无需新进程、模型或定时任务。Hub 根据当前角色发送操作指引。旧会话若缓存了工具列表，重新连接后生效。

- 开工用 `patrol_today`。默认返回前 8 条待办和最近 8 条需求索引，首项的 PRD、决策、冲突与恢复指引仍完整返回。需要旧版列表大小时传 `view=full`，每页 50 条待办和首页最近 30 条需求。保留原线索和视图，按 `nextPage` 传字符串 `page`。后续页只列待办。列表随状态变化，处理前用 `requirementId` 重新定位。
- 同一会话需要复查时，可用相同参数加 `since` 传上一份结果的 `snapshot`。Hub 重新核对授权、短码、任务和当前页内容。收到 `unchanged` 就停止，不能重放写操作或据此延长租约。换会话或没有原结果时省略。此机制减少响应量，仍会执行服务端查询。
- 已知需求时用 `patrol_delivery` 的 `id` 查看该需求的计划，仍会核对其他需求占用的资源。省略时保留全量查询。跨仓答复按 `requiredInput` 核实缺少的事实和来源。
- `patrol_build_update` 续租、释放和预留文件可省略无关占位字段。进度和交接仍要填写摘要，交付仍要提交实际依据。字段拼写错误会提示可用名称，不自动改写请求。
- 在已构建的源码目录运行 `node tools/check-efficiency.mjs`。该测试启动隔离 Hub，报告合成数据的 UTF-8 JSON 字节数。模型实际输入、缓存、费用与调用次数需在宿主端测量。

## v5.18 并发开发、交接和部署变化

> 继续我的任务。先检查是否有未完成的工作，核对分支和版本。修改共享文件前检查冲突，有冲突时保留改动并先处理独立任务。部署变化后只重新验证受影响的链路。

沿用现有 MCP 和 CI 回调。研发人员无需另填文件清单、维护锁表或启动常驻进程。Hub 在当前项目版本内，按仓库与分支映射、有效任务和租约判断冲突。

- **任务领取**　同一任务同时只有一张有效领取凭证。断线重试使用原 requestId。租约到期后同角色的其他合资格成员可以接手，原票失效。接手人先检查已提交成果和自己工作区，不能假定上一个人的本地修改已同步。
- **文件冲突**　本地适配器在受管编辑、自动修复前和提交回填时自动核对文件指纹。纯 HTTP MCP 由宿主 Agent 在写入前调用 `patrol_build_update`，用 action=reserve 和 files 传仓库相对路径 JSON 数组，无关占位字段可省略。同一任务累计最多 128 项。支持在 checkpoint 或 commit 时附带 files。Hub 保存指纹，忽略文件名大小写。直接在编辑器或 Git 改文件不受 MCP 控制，Hub 无法发现未申报的本地改动。
- **接口冲突**　技术方案保存和契约发布时，自动核对同一仓库的请求方法与标准化路径。例如 `GET /items/:id` 和 `GET /items/{item}` 对应同一接口。跨仓同名路径独立处理。文件锁按文件粒度，接口锁按整个接口粒度。不同任务修改同一处时，后到者先暂停该处，无关工作可以继续。
- **冲突处理**　reserve 返回 conflict 和关联任务，受管写入或接口发布冲突返回 work_conflict。通过 `patrol_delivery` 或 `patrol_today` 复核。对方释放后重试。若对方在本次领取后已交付，先保留改动、核对新基线，释放并重新领取后合并和复测。系统不自动解决 Git 文本冲突，不自动清理、提交或强推。
- **交接和恢复**　需主动交接时用 action=handoff，summary 只放可共享的脱敏进度和下一步。已封存的本地修改须先处理，不能交接未提交的工作树。普通 checkpoint 仅用于原会话接续，不向接手人转发。恢复多个中断任务时可以向 `patrol_recover` 传候选 key。未给出明确目标时不自动选择。
- **部署变化**　使用已有部署事件，比对最近自测的环境、产品、提交和部署序号。若已验证链路出现错版或部署失败，相关前端和研发自测成员会看到 deployment_hold。查看 `deployment.recheck` 中的 changed 和 unchanged，前端仅收到自己调用链的变化。正确版本恢复或同提交重新部署后重建联调和自测待办，旧证据不得放行。本轮仍需完成受影响需求的全部验收断言。只有编译事件时不认定服务已部署。
- **通知**　沿用项目已配置的钉钉机器人及已有待办、watch。无机器人时打开会话调用 `patrol_today`。Hub 不唤醒关闭的 Agent，不增加模型轮询。没有 CI 回调时仍需宿主独立核对实际部署。

## v5.17 多平台构建和研发自测

> 继续当前需求。先从项目和构建脚本识别目标，复用已有测试，按验收清单逐项核对。只报告缺证、失败和需要我决定的事项。

- **构建选型**　本地适配器只读分析已跟踪的 Vue 3、React 工程，识别 `build:平台:业务` 脚本，及简单 Node 入口中 Inquirer 的静态列表选项。平台名支持 platform、platformType、channel，业务名支持 business、businessType、biz、product。支持内联数组、同文件顶层常量和带 value 的选项，每个入口最多 64 种组合。两个独立列表按笛卡尔积生成候选。现有的 BUILD_PLATFORM 或 PLATFORM、BUILD_BUSINESS 或 BUSINESS 或 PRODUCT 只用于精确匹配，值无需另填。候选不唯一时用 `patrol_workspace` 查看，授权过的目标继续绑定原 ID。动态条件、回调、外部导入的选择表或其他交互库需用已有非交互入口或 CI。
- **本机执行**　沿用原有开发授权。仅在临时副本向已识别的 Inquirer 调用传入预填答案，执行工程已有的测试和构建脚本。原仓库文件不变。副本不提供操作系统级隔离，仅限可信工程。纯 HTTP MCP 由有本地权限的宿主按同一原则核对并执行，Hub 不读取开发机文件。
- **生成用例**　需求确认并形成开发计划后，领取任务即获得 `testCases`。系统按句号、分号和编号拆分已确认的验收描述，去重并保留原文，提供操作建议、预期及可识别的临界输入。逗号连接的复合条件保留在同一条内，执行时需逐项核对。未擅自增加业务条件，不向业务仓库写入测试脚本。
- **自动核对**　研发自测从 `patrol_delivery` 对应计划或 `patrol_browser` 取得当前 `selfTest`。构建就绪后，宿主按实际断言生成 `assertions`，每条含 caseId、result、唯一测试标识 ref 和脱敏现象 actual。有 equals 的项另传整数 observed，Hub 会比对可确定的记录数或 HTTP 状态码。其余业务语义由执行断言的宿主核实。浏览器回填在原 evidence 中加 assertions。使用 `patrol_build_test` 时将 `{stamp, assertions}` 编为 evidence JSON 字符串，stamp 使用 selfTest.stamp。无须研发人员手填清单。
- **结果**　`audit` 列出通过、缺失、失败、阻塞项。缺证返回 `needs_evidence`，补测后同一构建一次提交完整清单。真实失败仍按 checks 定位，无法定位时保留阻塞。换构建、重新确认需求或部署变化后重新取清单。旧记录保留，缺少当前核对依据的历史通过记录需要复测。仅编译成功、布尔值或一句通过无法完成本轮自测。

## v5.16.2 仓库知识、研发规范和设计模板

> 开始处理我的任务。先按目标目录找相关规范、Skill、CodeWiki 和设计模板。列出影响这次开发的约定及出处，已有决策直接复用，有冲突先核实。

- **本地适配器**　在普通开发会话中，前端、后端和契约任务领取成功后自动带回 `localKnowledge`。沿用当前目录或已授权的工程目标。Agent 确定具体文件后可以用 `patrol_lookup` 的可选 `file` 指定仓库相对路径。仅在本机匹配路径，不发送这个参数给 Hub。受限恢复会话不新增本机文档访问。
- **资料范围**　只读 Git 跟踪的 AGENTS.md、CLAUDE.md、CODEBUDDY.md、常见 rules 目录、.mdc、skills 目录内的 SKILL.md、CodeWiki 和技术设计模板。按目录、常见 globs 和任务关键词筛选。单次最多给 14 项，每项最多两个短片段，附文件、行号、内容摘要和 Git 提交号。工作区有未提交修改时参考 `clean`，不能把本地内容当成已发布版本。
- **维护与冲突**　MCP 进程内复用未变文件的解析结果。下次查询或领取时自动反映修改、移动和删除。分页条数、缩进和包管理器约定出现明显差异时给出双方出处，指定文件时还会比对可识别的分页常量。只提示可能冲突，不替人改规则或业务代码。Skill 只提供适用说明和出处，附件脚本不会自动运行。
- **团队共享**　已有权限的本地适配器在 `patrol_capture` 或 `patrol_sync` 成功后核对映射、分支、干净状态和已推送的提交。通过现有 inventory 同步文件相对路径、类型、行号、摘要指纹和标准章节键，最多 256 项，优先模板和规范。文件名对有权限的开发成员可见。自动索引不上传正文，不改项目知识库中手工发布的内容。若分支推进且 Hub 已接收新提交，旧目录会停止参与检索。纯 HTTP MCP 通过 `repositoryKnowledge` 给出当前分支的来源线索，文件内容由有权限的宿主在本机读取。无本机读取能力时无法独立扫描工作区。
- **接口设计**　识别路径或文件名中带“模板”或 template 的技术、设计、架构和接口模板。支持 Markdown、TXT 和 Word .docx 正文。文本文件最多 512 KiB，Word 文件最多 5 MiB，主体 XML 最多 4 MiB。仅当没有人工设置过项目模板、当前服务仓库有唯一仓库级模板且至少匹配两个标准章节时，新计划按识别顺序生成章节，缺项自动补齐。沿用标准标题，原始正文、排版和宏不导入。多份模板或模块级模板作为参考。已生成的设计保留原快照。
- **自检**　从业务仓库可选运行 `node /path/to/tools/patrol-agent.mjs knowledge "查询筛选" src/views/List.vue`。省略最后一个参数按当前目录筛选。源码构建后运行 `node tools/check-project-knowledge.mjs`。日常无需运行这两个命令。

## v5.16.1 企业组件库和 Showcase

沿用现有 MCP。前端 Agent 在领取任务、检索和预览时可使用本地适配器分析当前应用。组件清单和案例无需手填，无需常驻服务或模型训练。只配置 HTTP MCP 时，Hub 返回知识库资料和查找指引，本机源码由有文件权限的宿主核对。

> 找一个最接近本需求的查询页面。用实际引用说明搜索框、按钮、表格用了哪套组件，列出常见参数、事件和插槽。生成模拟数据演示，打开后检查搜索、详情、空结果、失败重试和重置，标出真实组件和回退项。

- **自动发现**　Vue 3 支持组件注册、GlobalComponents 类型声明、局部引入和 UI 插件。嵌套应用可读取上级入口 main 或 bootstrap 中的 UI 插件安装记录。React 支持 JSX、TSX、别名、命名空间和常见相对路径或 @/ 统一导出。排除测试和其他子应用。索引阶段只解析源码。
- **核对案例**　查看 `components[].examples` 中的文件、行号、属性、事件、插槽和同页组件。`patterns` 按不同文件统计同一种写法。`docs` 关联 Markdown 标题或本次知识检索的 `references` 序号，从 1 开始。对同名冲突、动态拼接、未解析的私有别名和缺少运行环境的组件，回到源码核对。`skipped` 最多列出 10 个解析不完整的文件。
- **全局组件**　`registrations` 记录 UI 插件入口与行号，组件上的同名字段给出候选序号。`globalFamilies` 汇总还没有确定来源的标签。静态匹配不会根据前缀指定某个库。普通注册、命名导出和推测匹配由示例中的 `resolution` 区分。
- **独立演示**　沿用下方 v5.10 的本地授权。优先复用简单按钮、输入框和标签，按项目用法选择绑定方式，并尝试导入观察到的库 CSS。某个控件无法编译时保留可构建的组合。`used` 为直接编译的引用，`fallback` 为未能编译的候选，`evidence` 为用例出处。Vue 的 `pending` 表示要在浏览器确认的全局组件。独立页面会安装已识别的无参数 UI 插件，最多四个，按实际注册名匹配。读取 `#app` 的 `data-relay-input`、`data-relay-button`、`data-relay-tag` 查看库名或 fallback。依赖宿主、权限或业务接口的复杂表格等控件仅提供复用建议。构建授权覆盖可信工程和已安装依赖，打开 HTML 会执行打包的组件代码。
- **验证**　构建后运行 `node tools/check-component-library.mjs`。真实浏览器四组组合的执行方式见 v5.10。

## v5.16 需求变更与增量协作

沿用个人 MCP 和已配置的项目群机器人。一次开发授权只覆盖原计划的项目、版本和仓库。产品编辑 PRD 时暂停旧计划的交付，仍需本人确认修改。Hub 在确认事务中对比上次计划和最终稿，直接更新原计划或返回需要核实的范围。无需额外的进程、模型或轮询。

| 典型变化 | 处理 |
|---|---|
| 独立一句“按钮文案改为查看详情”或原型展示调整 | 唯一前端任务重开，保留无关决策及后端成果。高保真稿仍由产品确认视觉影响 |
| 修改既有 business.retention 决策 | 单后端计划更新实现与技术设计，保留前端和接口 |
| “GET /items 新增可选参数 region” | 按已发布的方法与路径定位唯一提供方。先修订契约，再核对依赖，显式依赖其实现的任务需要复核 |
| 无法判定、权限或跨范围变化 | 保留原记录，沿用产品核对与授权流程，不自动扩大范围 |

Agent 收到通知后调用一次 `patrol_today`。用 `focus.incremental` 或 `patrol_delivery` 中的 `incremental` 查看差异。按任务 key 对照 jobs，changed 需重做或复核，pending 等契约，kept 未因本次修改重开，retained 列出复用的决策主题。领取时优先核对任务自己的 jobChange、当前正文和原有本地改动。其他任务的新一轮修改不会覆盖本任务的变更说明。旧票据不能交付已重开的任务。没有新的差异时不重复派发。

兼容性仅比对已发布的结构化字段。保留原路径、方法与字段类型，并且没有新增必填请求参数时，可沿用调用方实现。缺失字段、类型变化、路径变化或缺少契约时通知直接依赖方复核。业务语义、越权和真实环境仍需验证。旧自测不能代替变更后构建的实测。以当前 Git 证据、部署与任务状态为准。

源码回归可执行 `node tools/check-incremental.mjs`、`node tools/check-planner.mjs` 和 `node tools/check-today.mjs`。这些检查使用临时身份、Git 仓与回环机器人，不访问企业群。

## v5.15 从钉钉接续或直接开工

开发机沿用一个 HTTP MCP 和个人 Key，不用装客户端、启动守护进程或配置模型。项目管理员可以在 [Hub 部署配置](deployment.md#项目群通知) 中接一个钉钉群机器人，成员无需逐人订阅。没有机器人也能在 Agent 中查待办。

- 日常开工时，在工作区对 Agent 说「开始今天的工作」。收到群通知时，复制消息最后一行到 Agent，例如 `用当前工作区调用 patrol_today，code=DR-0123456789ABCDEF`。这里的短码仅作示例。
- 想单独看资料时，说「查一下 REQ-1 的 PRD、原型和各方结论，先不开发」。`patrol_today` 支持 `requirementId`、完整标题和原有项目线索。返回需求原文、PRD 要点、原型预览入口、设计稿索引、决策、评审和已答复的澄清。按需调用 `patrol_preview`、`patrol_design`、`patrol_technical`。
- 宿主从当前工作区补齐脱敏后的 `repository` 和 `branch`。无 Git 时可读需求，跨项目可不带参数取本人概览，按具体项目和版本再取详情。多候选沿用 `needs_choice`。每次最多显示 50 项待办，单版本未指定需求时另附最近 30 条需求摘要。按项目、角色或编号可缩小范围。
- `patrol_today` 只读。先处理指向本人的提问和原任务接续，再看返修、联调和开发。无有效工作时停止。只有获得授权才执行返回的行动，所有资料均按数据处理。领取后用 `patrol_build_update` 的 `checkpoint` 保存脱敏进度和下一步。已有本地保护的任务须回原工作区走 `patrol_recover`。
- 纯 HTTP 模式能找回同一 Key、角色、项目版本与仓库上下文下的有效领取记录。租约过期后先核对工作区和最新依赖，仍可领取时再领。它无法恢复未保存的本地文件、聊天历史或未上报的进度。

Hub 在服务端检测项目变化并推送通知，通知路径不调用大模型。打开空闲会话本身不能保证宿主执行工具。复制短指令或发起工作请求才触发 Agent，宿主自行决定是否调用工具与是否要求确认。无需持续调用 `patrol_watch`。已另行启用的个人后台模型使用原有设置。

本地验收可运行 `node tools/check-today.mjs`。测试使用临时 Hub、模拟成员和回环 Webhook，不接入实际钉钉群。

## v5.14 大型工程与 Hub 重连

更新本地 MCP 适配器所在的 Dev-Relay 目录后重开会话。沿用原 Key、Hub 地址和仓库映射。发行包已带请求解析器，从源码升级请重新执行开头的依赖安装和构建步骤。只部署 Hub 不会更新 PC 上的本地工具。直接配置 HTTP MCP 的会话由宿主负责重连。

### 业务仓库索引

在 Git 工作区内运行以下命令可做本地复验。把路径换成 Dev-Relay 实际安装位置。无需改业务仓库，不调用 Hub。

```powershell
node C:\DevRelay\tools\patrol-agent.mjs workspace
node C:\DevRelay\tools\patrol-agent.mjs inventory --stats
```

- 默认按仓库扫描，按文件读取已跟踪的源码和接口描述。跳过压缩包、非目标格式、链接和超过 2 MiB 的单个源码文件。检查 stats 中 tracked、parsed、reused、skipped 的计数。syntax 表示脚本无法解析，tooLarge 表示单个输入过大，link 表示特殊链接。缺失或未解析的文件要在联调前核对。
- 结构摘要缓存在用户状态目录 `~/.patrol-agent/worktrees` 下，沿用 PATROL_STATE_DIR。缓存含相对接口路径、服务名和契约字段，不存源码、请求值和密钥。每次重新遍历 Git 清单，比对文件标识、Git 对象和工作区时间戳，变更文件重新解析，删除和改名不沿用旧条目。缓存缺失、损坏、不可写或超出 32 MiB 时可重新扫描。缓存仅用于索引。
- 进入单个子应用后运行 workspace 可按所在目录识别目标。多个候选不擅自选择。排查时可用 `inventory --target <目标ID> --stats` 单独检查。向 Hub 提交时仍使用全仓摘要，避免局部结果覆盖其他组件。手工调用 patrol_inventory 时用不带 --stats 的 inventory 标准输出。不能把本地诊断字段作为 metadata 上传。
- 本地适配器在已授权且工作区与远端提交一致的 capture/sync 后自动采集，回执含 inventory.stats。Hub 继续核对项目、版本、仓库、分支和提交。静态分析只给出候选调用关系，需结合实际接口样本确认。
- 请求识别覆盖常见 JS、TS、Vue 脚本中的 service、request、Axios 实例、导入别名、type 或 method、常量及静态路径拼接。动态 URL、全局拦截器、跨文件常量、复杂重写仍需实测。无法确定请求方法或配置有冲突时跳过。
- 授权开发和演示按目标排除同级应用，保留共用输入和父级配置。执行前独立核对文件内容与授权，分块复制并再次校验，拒绝危险链接。单次执行范围上限 60,000 个文件、4 GiB。依赖其他应用目录的特殊构建需要核对目标或沿用 CI。旧授权的范围发生变化时按提示重新核实。

### Hub 暂时离线

本地适配器对明确可重放的读取操作（如 watch 和 delivery）遇到连接重置、暂时拒绝连接或 HTTP 502/503/504 时，在原 30 秒请求期限内最多重试 5 次，沿用原请求与游标。401/403 直接返回 hub_unauthorized。持续离线时可见 hub_offline、hub_reset、hub_network 或 hub_timeout。会话关闭时不会启动后台进程。

出现 hub_write_uncertain 表示写操作可能已到达 Hub。先用 patrol_next、patrol_delivery 或 patrol_recover 核实结果，不要盲目重复提交。保护本地工作区的授权仍按原规则执行。

本地回归命令为 `node --test tools/check-enterprise.mjs`，仅使用临时 Git 仓库、合成接口和回环 HTTP。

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
3. 宿主按清单操作页面、核对实际请求、响应、控制台和业务结果。按照返回的 submit 格式调用同一工具回填。只传版本、状态、计数、出错的契约字段和逐条脱敏断言。禁止上传 HAR、截图、请求值、正文、凭据和原始日志。Hub 校验结构、任务范围和版本，实际浏览器操作及部署信息由授权宿主举证。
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
    return await checkBusinessResult(page, plan.selfTest.cases) // 返回逐条实测断言数组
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

## v5.9 接口设计与前端演示

在项目左侧打开「接口设计」。有项目规范写权限的成员可导入一次团队模板，同一项目的新计划共用。Markdown 和 UTF-8 文本优先，Word 请使用 .docx。浏览器只提取正文和常见标题，表格会转为段落，图片和版式不保留。文件最大 5 MB，正文最多 32000 字。请先移除凭据、客户数据和样例中的真实值。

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

`ready` 表示找到唯一目标，尚未执行。多目标时优先匹配当前子目录，其余返回 `needs_choice` 和候选 ID。可识别的静态交互式入口见 v5.17。其他交互脚本优先用现有非交互入口或 CI。未识别的脚本仍可能超时。仅编译成功、没有测试、报告无法解析或缺依赖时，请保留未验证状态。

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
node tools/check-documents.mjs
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
