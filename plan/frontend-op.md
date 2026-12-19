# OfficialBench 一期 OP 端开发方案

**使用者只有站长本人。** 提供账号密码登录，HTTPS、限时会话、退出登录；无公开注册或其他运营角色。密码以带盐慢哈希保存。以下管理操作均由服务端校验登录态。OP 通过站内管理 API 读写托管 MySQL 8 中的模型和站点配置，公开站点只看到已发布快照。

## 管理页面

**中转站列表从空目录起步，由站长逐站决定。** OP 只列站长已录入的草稿或已启用站点，不预置、导入或要求勾选仓库示例站。建站 → 核验中转端点 → 建型号映射并填写该模型的 Key → 应用映射 → 启用站点，才进入探针集合。改显示名不改已有 slug；停用立即阻止后续付费调用，下一版快照移出目录。单独的「官方直连」栏目仅供对照。

| 入口 | 站长能做什么 |
|---|---|
| 中转站 | 维护站名、slug、官网 URL、API base URL、协议与端点路径、通道类型/标签、启停状态；按模型填写中转别名及可用协议。填写特色、亮点和适用说明，可预览 C 端详情。展示时标「站方资料」或「站长整理」，与探针结论分开。 |
| 中转站的价格与凭证 | 在站点详情维护「站方标价」；凭证入口放在「模型映射」列表的对应模型行。标价按型号/套餐录入金额、币种、计价单位、输入/输出或按次、来源 URL 与核对日期；未提供就留空。只作为目录挂牌价发布，不推导实付价、官直折扣或性价比分。每行显示模型、别名、启用状态、Key「已配置/未配置」和完整私有备注。站长可在行内设置、替换、清除本模型 Key 或单独编辑备注。新建映射默认未配置，保存 Key 后点击「应用并启用」。 |
| 模型与官方直连 | 模型目录维护稳定 ID、显示名、厂商、启停与对应站点别名。「官方直连」独立栏目维护原厂 base URL、端点、请求型号/快照及官方凭证；可核对官方资料的来源和日期。官直 Key 保持端点级管理，仅绑定已核验的原厂域名。 |
| 探针与发布 | 按站×模型查看启停、下次到期、最近两路结果、样本覆盖和脱敏证据；手动复核时选择场景并关联原配对，明确会产生 API 费用。预览当前待发布资料/测值，调用统一发布流程，再查看版本与时间。 |

## 一次操作的边界

1. **保存资料与密钥。** 管理 API 将新密钥在服务端加密后写入 MySQL 8，主密钥在部署侧。保存后界面只显示「已配置」，读接口不返回明文或可还原材料；支持替换和清除。任何密钥均不得明文持久化或进入仓库、浏览器存储、日志、Trace、快照和公开页。仅 runner/控制进程可使用，且只用于绑定域名；修改目标域名须重新核验后绑定。官直与中转凭证互不借用。
2. **启用与复核。** 保存草稿不会发探针。启用且端点/凭证已核验后按既定日程派发；停用停止新任务，历史保留当时的配置版本。官直不可测时显示原因，中转已有连通/延迟可发布，相对评分留空。手动任务单列，不能覆盖定时首发或直接填写评分。
3. **发布。** 预览分别标示目录信息、标价来源、探针事实和缺测原因。资料变更随下一版快照对外可见。缓存读取与实扣折扣独立核验，本期不建账单对账控制台。

## 页面、表单与 API

新增 `src/app/op/login/page.tsx`、`op/stations`、`op/stations/[id]`、`op/official`、`op/models`、`op/probes`、`op/publish` 页面；复用现有 UI 组件。管理布局读服务端登录态，但每个 OP handler 仍独立鉴权。字段与服务端 DTO 一次定义。下表路径共用前缀 `/api/op`，响应 JSON 使用 camelCase。对象 ID 在 URL 中传递；创建返回 201 和新对象，保存返回 200 和最新 revision，动作根据下表返回结果。

| 路由 | 入参、返回与页面行为 |
|---|---|
| `POST /session`、`GET /session`、`DELETE /session` | 登录体 `{username,password}`，成功设置随机不透明会话 cookie（Secure、HttpOnly、SameSite=Strict、Path=/），服务端仅存 token 哈希，建议 8 小时绝对到期。GET 返回 `{authenticated:boolean}`，DELETE 删除会话并清 cookie。使用单一预配置账号，密码用 Argon2id 等带盐慢哈希；登录失败给统一提示。所有写请求校验同源 Origin。 |
| `GET/POST /stations`、`GET/PATCH /stations/[id]` | 列表返回 `{items:StationAdmin[]}`，详情返回 `{item:StationAdmin}`。草稿字段 `slug,name,websiteUrl?,channelType,channelLabel?,summary?,highlights[],sourceKind,prices[],endpointId?`。读详情附 `id,enabled,revision,mappings[]`；每行附 `modelId,configured:boolean,remark:string|null,draftVersion,configVersion,enabled` 等安全字段，映射列表与行详情均显示同一备注全文。修改只接收草稿字段与 expectedRevision。 |
| `GET/POST /endpoints`、`PATCH /endpoints/[id]` | 返回列表或单项 `id,kind,vendor?,baseUrl,routes,verifiedHost?,revision`。创建/修改 `kind,baseUrl,routes,vendor?`，kind 创建后固定；列表按 kind 分栏显示，官直返回端点级 configured；relay 的 configured 仅按映射返回。原厂证据维护在对应模型 officialSources。 |
| `POST /endpoints/[id]/verify`、`PUT /endpoints/[id]/credential`、`DELETE /endpoints/[id]/credential` | verify 传 `{expectedRevision,host}`，站长核对站方/原厂资料后确认当前精确 host，控制端校验允许目标；这一步不调用模型。两个 credential 动作仅用于官直，relay 路径返回 422 并提示到模型映射行操作。PUT 传 `{expectedRevision,secret}`，仅对已核验的当前目标有效，返回 `{configured:true,revision}`。DELETE 传 expectedRevision，清除绑定并返回未配置状态。不得回传 secret、密文或 secretRef。换域名先解除绑定、停用受影响配置；替换凭证写新密文版本并重新应用绑定。 |
| `GET/POST /models`、`PATCH /models/[modelId]` | 字段 `id,displayName,shortName,vendor,officialEndpointId?,officialAlias?,officialVersion?,officialSources[]`，GET 列表含 enabled、revision。来源为 `{kind:pricing/catalog/deprecation/counting/status,url,checkedAt,summary}`。编辑已有型号不可改 ID。 |
| `PUT /stations/[id]/models/[modelId]` | 传 `{relayAlias,protocols[],expectedVersion,remark?}`（首次为 0），返回含 configured、remark 的安全映射 DTO。编辑备注复用该路由提交当前别名、协议和草稿版本；省略 remark 保留原值，null 或去首尾空白后为空即清空。只改备注无需重新 apply。 |
| `PUT/DELETE /stations/[id]/models/[modelId]/credential` | 仅站长对已有映射操作。PUT 传 `{expectedVersion,secret}` 设置或替换，要求当前中转端点已核验；DELETE 传 `{expectedVersion}` 清除。成功仅返回 `{configured:boolean,draftVersion:number}`，随后刷新该行。替换或清除立即停用本组合，保留备注；重新填入后须 apply。版本过期 409，未建映射 404，空 Key 返回 422。 |
| `POST /stations/[id]/enabled`、`POST /models/[modelId]/enabled`、`POST /stations/[id]/models/[modelId]/apply` | 站/型号开关传 `{enabled,expectedRevision}`。组合 apply 传 `{enabled,expectedVersion}`，检查协议、域名及本模型凭证绑定，启用时缺 Key 返回 422 `MODEL_CREDENTIAL_REQUIRED`（「请先为此模型配置 API Key」）；停用允许缺 Key。复制已核验的生效配置，返回 `{enabled,configVersion}`。站、型号和组合三个开关都开才创建到期任务。原厂已退役/不可调用可单路运行但不得产出相对分。保存草稿不会隐式切换这三个开关。 |
| `GET /probes`、`POST /retests` | 查询参数 `stationId?,modelId?,source?,cursor?`；返回 `{items:[{taskId,scenario,dueAt,state,source,configVersion,relayOutcome?,officialOutcome?}],nextCursor?}`，默认最近 50 条。复核传 `{parentTaskId,reason,clientRequestId}`，由父任务确定站、型号与场景，返回 202 `{taskId,reviewId}`；同一请求 ID 重发返回原编号。缺原记录时通过启用后的首个定时任务验收，禁止手填评分。 |
| `GET /probes/[id]`、`PATCH /reviews/[id]` | 详情返回 taskId、source、场景、配置版本、配对各步脱敏 Trace 和关联 reviewId；写复核传 {state,note}，只允许站长注明复测证据及处理结论，不能改 run 或绕过保真发布门槛。 |
| `POST /snapshot/preview`、`POST /snapshot/publish` | preview 从同一截止点和已保存目录生成不可变候选，返回 `{previewId,snapshot}`。publish 传 `{previewId}`，只发布此版本并返回 `{snapshotId,asOf}`；已发布同一 ID 重复点击可返回原结果。若更新的版本已发布，旧预览返回 409 并提示重新预览。 |

**表单校验。** slug/modelId 限 1–128 个小写 ASCII 字母、数字或短横线；两者创建后稳定，站点 slug 唯一，保留 `official-direct`。name/displayName/shortName 去空白后必填。站点渠道枚举 `pure-official/hybrid/reverse-pool`，基线独用 `official`；资料来源 `station/editor/official`。highlights 为纯文本列表。baseUrl 必须为已批准的公网 HTTPS origin 或其固定路径，不含用户信息、查询串或片段；routes 只收 `openaiChat/openaiResponses/anthropicNative/geminiNative` → 同域相对路径，不接受绝对 URL。核验及派发时拒绝私网/本机目的地，官直 host 必须属于该 vendor 已核实的原厂清单。映射的 protocols 是对应 routes 的非空子集。站方官网与资料链接为 HTTP(S) 公开链接，不能拿来自动替代 API 地址。

标价行按 [ListedPrice](server.md) 校验：currency 为三位大写币种，unit 取 `per1mTokens/perRequest`，金额为非负十进制字符串；token 价至少有 inputAmount/outputAmount 之一，按次价只填 requestAmount，另两列为 null。modelId 可空表示站级，planLabel、来源 URL、核对日期必填。没有材料就删除该行，不能以 0 代替空。备注为站长明文笔记，按 Unicode 字符数校验，最多 500 个字符，超长返回 422，按纯文本回显。注明「仅 OP 可见，请勿填写密钥」，不随站点特色或公开快照发布。secret 使用一次性密码框，保存或离开时清空；禁用含凭证表单的持久化、遥测和回放。保存失败显示字段级原因，不能打印请求体。

**响应和完成定义。** 通用读取为列表 {items} 或详情 {item}，PATCH 均需 expectedRevision；映射的 expectedVersion 对应 draftVersion。已有对象用 InnoDB 条件更新核对主键与期望版本并将版本加一，版本冲突返回 409；创建时重复 slug 同样返回 409。角色判断及校验在服务端重复执行，控件 disabled 不构成权限。每次替换生成新密文版本；中转只撤销本映射的旧绑定，官直轮换仍按原厂端点处理。已配置的 Key 不显示任何字符，读接口不含 secretRef、密文或其他可还原材料。新增站点和型号默认停用。401 表示需重新登录，403 表示同源/身份不符，404 表示对象不存在，409 表示版本冲突或绑定失效，422 表示字段校验失败或启动条件不足；错误体 `{error:{code,message,fields?}}` 仅返回安全描述。绑定凭证保存失败时不能显示已配置；启用不可跳过服务端校验。验收：匿名访问任何管理读写 API 被拒、登录接口无注册分支、过期后需重登；域名更改后旧凭证无法外发；浏览器刷新仅见「已配置」，OP 详情响应无凭证引用；使用同一复核 ID 只产生一个任务。
