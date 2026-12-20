# OfficialBench 一期服务端开发方案

## 一条写入链路，一份公开快照

站长在 OP 配置站点、模型和官方直连 → 同仓控制进程为启用的站点×模型排期 → 单地域、单机 runner 经鉴权 HTTPS 领取任务 → 同机向中转和原厂并发发送同题、同参数的请求 → 回传两路结果 → 控制进程聚合并发布 → Next.js 公开页只读快照。页面访问不触发付费请求。起步使用托管 MySQL 8，无需 MQ、时序库或独立评分服务。

**唯一探针集合由站长在 OP 定义。** 空库初始化不导入业务目录，空库允许零站运行。控制进程只枚举 OP 已写入的 `station_models`：站点、型号、组合均启用，有已应用配置，且域名已核验、该站×型号的中转凭证已绑定，才准建付费任务。领取租约和每步外发前复核当前资格，定时、手动和校准共用此门槛；停用后尚未发出的步骤跳过，已发结果保留。官直是对照腿，不计入中转站集合；其绑定不可用时，只有合格的中转腿可发。

仓库约 13 家 seed 中转、前端常量及文档示例均只作展示夹具，不得导入生产目录、生成任务或充当空库兜底。预算中的「1 站 × 5 模型」是算例；实际组合数按上述合格映射逐条计数，不把站点与全部型号做笛卡尔积。

| MySQL 8 保存什么 | 如何使用 |
|---|---|
| 站点、模型、官方端点与站点型号映射 | 存官网、已核验 API 域名/端点、协议、别名、通道类型、特色、启停、配置版本与加密凭证引用。挂牌价存金额、币种、计价单位、适用型号/档位、来源及核对日期。模型列表从库读取。 |
| 探针任务、配对记录与脱敏 Trace | 每个任务记录用例、计划时刻、测点 region、配置版本及定时/手动来源。两路用同一配对编号，各自保存发起时刻、状态、首字、流事件摘要、usage 与用例判定。一期只标实际测点。 |
| 聚合结果、复核记录与版本化快照 | 保留窗口、应发/实发/有效数、缺测原因、脱敏证据引用和方法版本。OP 手动复测关联原记录；定时首发统计只取原定时样本。 |

控制进程用短事务领取或签出租约；runner 仅访问控制端和绑定的目标域名，不直连公网数据库。按计划槽位去重，按任务、步骤和线路幂等接收结果。只有一侧成功也保存；已发但状态不明的调用记缺测，避免失联后重复扣费。原厂挂牌价、别名、退役公告、tokenizer/计数规则及状态来自一手官方渠道，记录来源与日期。测量 TTFT、流式、答案和 usage 时实际调用官直 API。

## 已确认的单测点日程

以下按每个启用的站点×型号计，1 对为中转和官直各一次。工作日、周末同频，全天不分峰谷。

| 检查 | 每次到期执行与发布口径 |
|---|---|
| 连通与首字 | 每小时 1 对短回显，每日 24 对。取首个可见答案，全时段近 7 天成功样本算 P50/P95；有效首发算 7d/30d 探针成功率、日序列与错误分布。未派发、探针故障另列覆盖。 |
| 长流 | 每日 1 对定长流，发布带日期的 TPS 和分块抖动日点。 |
| 保真盲测 | 每日同批 3 对，代码、推理边界、多约束指令各 1 题。隐藏来源，用单测或预定答案判分；首次用官直独立重复样本校准波动。日批只作观察，跨日积累并用新题复核后才发布相对保真分或疑似降级告警。只解释交付偏差，不鉴定底层型号或量化位宽。 |
| 协议与能力 | 每日原生协议 2 对、工具调用及结果回填 2 对、严格结构化输出 1 对。每天同题分别跑低/高 thinking 两档。双档均答对且各有推理证据才通过。双档有效时以答案计入保真度，不计入 TTFT。 |
| 缓存 | 每日一组冷暖请求，复用约 8K token 的任务专属前缀。按响应计量验证读取命中，单独展示首字变化和实扣折扣核验结果。无专用计量/实付价探针。 |

## 发布契约与安全

- **公开读接口。** `GET /api/public/snapshot` 返回当前版本、截至时刻、方法版本、测点、已发布站点/模型目录、标价来源、各站模型指标与能力结果；详情及脱敏证据按 `snapshotId + slug` 取同版数据。版本完整生成后事务切换。控制进程定时发布，站长可在 OP 主动发布同一流程。公开返回字段用白名单，不暴露 API base URL、凭证引用或私有题目。
- **缺测契约。** 指标携带可空值、状态、时间窗与样本数。区分未测、样本不足、官直缺测、已核验不支持。缺官直仍发布已有中转连通/延迟，相对分暂缓。实付价、官直折扣、十并发、图片/PDF 与长上下文均无一期测值，不以零填充。暂停依赖价格或多地域的旧综合分、性价比榜与加权视角，避免暗改权重；站点可按单项有效指标比较。
- **唯一管理入口。** OP 仅站长账号密码登录，无公开注册和其他运营账号。全程 HTTPS，`op_admins` 登录密码用带盐 scrypt 单向哈希，会话限时；所有管理写操作由服务端校验身份。中转与官直凭证分栏，后者只绑定原厂端点。API 凭证加密存 MySQL，保存后只显示「已配置」，读接口不返回明文或可还原材料。仅控制进程解密并通过鉴权 HTTPS 交给持有有效租约的 runner 在内存使用，只发往已核验绑定域名；仓库、日志、Trace、快照、公开页及错误信息均不含密钥。

## 实现入口与数据库

在现有 Next.js App Router 内开发。共享 DTO 放 `src/lib/contracts/{public,op,runner}.ts`；浏览器只能导入公开或 OP 的类型。`src/server/db.ts` 使用 `mysql2/promise` 连接池和参数化查询，`db/schema.sql` 定义 MySQL 8 空库结构；`src/server/{catalog,auth,secrets,tasks,snapshot}.ts` 分别处理配置、会话、密钥加密、任务状态机和快照。`src/app/api/{public,op,runner}/` 的 Route Handlers 负责校验和转交。常驻入口 `scripts/control.ts` 按分钟检查到期槽，每小时聚合并发布；`scripts/runner.ts` 使用 `src/runner/` 的原生协议适配器与版本化用例。两进程独立于 HTTP 请求生命周期。用例与隐藏答案只存在私有运行环境，执行生成代码时使用无网络、限时、限内存的隔离环境。

**数据库连接。** 本地、测试和生产各用独立 MySQL 8 库，通过 `db/schema.sql` 初始化。C 端使用只读账号，OP 与控制进程使用写账号。Runner 经 HTTPS 访问控制面。

**凭证存储。** API Key 由服务端加密后存入 MySQL。主密钥由部署环境提供，Runner 只接收已领取任务的目标凭证。

**列类型。** 应用生成 UUID，实体 ID 存 `CHAR(36) CHARACTER SET ascii COLLATE ascii_bin`；模型 ID 和 slug 用同字符集及排序规则的 `VARCHAR(128)`，槽位键用 `VARCHAR(512)`。外键与目标列类型、长度、字符集、排序规则一致。人读文本用 utf8mb4；对象和列表用原生 JSON；计数/版本用 INT UNSIGNED，布尔用 TINYINT(1)，服务端显式转为 DTO boolean。时间列用 DATETIME(6)，应用只写 UTC、连接会话设 `time_zone='+00:00'`；按 Asia/Shanghai 分桶，公开时间为 UTC ISO 8601。标价 JSON 内金额保留十进制字符串。`?` 为允许 NULL，其他列非空，唯一键索引完整列。

| 表 | 列及约束 |
|---|---|
| `op_sessions` | `token_hash BINARY(32)` 主键（会话令牌 SHA-256 摘要）、`expires_at`。部署时只配置一个登录名及带盐慢哈希，无用户/角色管理表。 |
| `stations` | `id, slug UNIQUE, name, website_url?, channel_type, channel_label?, summary?, highlights JSON, source_kind, prices JSON, endpoint_id?, enabled, revision`。目录资料允许先存草稿；价格项见 OP 方案。 |
| `endpoints` | `id, kind(relay/official), vendor?, base_url, routes JSON, verified_host?, secret_ref?, revision`。中转端点提供地址、域名核验和协议；其旧 secret_ref 仅供一次性升级。官直保持端点级 Key，多个型号可共用同一原厂端点。routes 是协议键到相对路径的映射。 |
| `encrypted_credentials` | `id CHAR(36) PK, endpoint_id, kind, station_id?, model_id?, ciphertext BLOB, nonce BINARY(12), auth_tag BINARY(16), key_version VARCHAR(64), created_at`。`secret_ref` 形态仍为 `mysql:<uuid>`，指向不可变的业务凭证版本。新中转记录归属一个端点、站和模型；官直记录两项归属列均为 NULL。 |
| `models` | `id VARCHAR(128) PK, display_name, short_name, vendor, official_endpoint_id?, official_alias?, official_version?, official_sources JSON, enabled, revision`。来源项为 `kind,url,checkedAt,summary`，涵盖价目、别名、退役、计数规则及状态。 |
| `station_models` | `station_id, model_id, relay_alias, protocols JSON, relay_secret_ref VARCHAR(512)?, remark VARCHAR(500)?, enabled, draft_version INT, active_config JSON?, config_version INT`；联合主键。保存草稿递增 draft_version；apply 核对 draft_version 后递增 config_version，生成当版配置副本（别名、端点/协议、绑定域名及凭证版本引用，无明文）。relay_secret_ref 指向本组合的密文。remark 为 OP 私有明文笔记（utf8mb4，最多 500 个字符，空白存 NULL），禁止填写密钥；不进入配置副本、任务、日志、Trace 或公开快照。修改备注只更新草稿版本，不撤销生效配置或触发任务。 |
| `probe_tasks` | `id, slot_key UNIQUE, station_id, model_id, scenario, source, parent_task_id?, due_at, region, method_version, config_version, config JSON, case_seed, state, lease_owner?, lease_epoch INT, lease_until?`。建复合索引 (state,due_at,id)。config 为派发配置副本。 |
| `probe_runs` | `id, task_id, step INT, leg(relay/official), state, started_at?, finished_at?, outcome?, http_code?, timings JSON?, usage JSON?, checks JSON?, evidence JSON?`；唯一键 `(task_id,step,leg)`。配对编号取 taskId＋step，顺序组编号取 taskId。保留必要的脱敏断言与事件摘要。 |
| `reviews`、`snapshots` | reviews：`id, original_task_id, retest_task_id?, reason, state(open/confirmed/closed), note?, updated_at`。snapshots：`id, region, cutoff_at, method_version, state(preview/published), payload JSON, published_at?`。快照自含聚合结果与证据白名单；不额外建一套写模型。当前版本由下行指针引用，旧版本只读。 |
| `snapshot_head` | `region PRIMARY KEY, snapshot_id?`，复合外键只允许指向同地区快照。初始化广州、纽约的空指针。 |

ID 默认主键，外键引用真实目录对象；目录和映射草稿版本从 1 起，新建前 expectedVersion 用 0。快照仅从已启用站点/型号和已应用映射投影，纯草稿不进入公开目录；已启用站的资料修改随下次发布可见，停用后停止派发并从下一版目录移出，过往版本可读。预览与自动发布均在 InnoDB REPEATABLE READ 的一致性快照事务内读取目录与观测，以该次截止点构建候选。发布另开短事务，按地区主键 `SELECT … FOR UPDATE` 锁住 snapshot_head，核对当前及候选版本，把候选转 published、更新指针后一起提交。空库首发也锁同一行；同一已发布 ID 重提幂等，不移动指针；不同候选 cutoff 不晚于当前即返回 409。失败保留原指针与历史 payload。公开读取用一条 SELECT 关联指针与已发布快照。

### 中转模型凭证生效

- **生效与撤销。** apply 启用时校验已核验端点和该映射的 relay_secret_ref，将其写入 active_config.relay.secretRef；缺 Key 返回 422 `MODEL_CREDENTIAL_REQUIRED`。模型 Key 替换或清除时用同一事务校验 draftVersion、换新引用或置 NULL、递增 draftVersion，并停用该映射及清空 active_config。重新 apply 才可外发；其他模型不受影响。换端点或修改绑定域名时撤销受影响映射的凭证引用及生效配置，重新核验并逐模型绑定，禁止把旧 Key 带往新域名。

## 调度与 runner 的 HTTPS 协议

建任务、领租约和每步 start 均以任务的 stationId、modelId 查当前映射，核对启停、configVersion、已核验端点及域名，以及映射的 relay_secret_ref 与 active_config、任务副本中的 relay.secretRef 一致。控制端只解密归属匹配的模型密文；runner 只向绑定域名使用该 Key。没有运行时站级回退，也不借其他模型或官直 Key。官直腿仍依据原厂端点的 endpoints.secret_ref 独立核验。

- scenario 固定为 `heartbeat, stream, code, reasoning, instructions, native, tools, structured, cache, thinking`；source 为 `scheduled, manual, calibration`。用例定义返回 step 列表、依赖、支持参数、结束条件和断言。native 为两种端点/模式，tools 为同线路调用→回填，cache 为同线路冷→暖（间隔约 3 秒），thinking 为同题低→高；其余每任务一对。首次 calibration 对三个盲题分别增加官直重复样本，manual 复核使用独立新实例。每站每型号每个北京时间小时/日/指定星期的槽用 `region/stationId/modelId/scenario/slotStart` 去重；启用后从下一到期槽开始。三族共享日期批次，不共享题目。不追发已经错过的历史样本。
- runner 独立使用工作负载身份通过 HTTPS 认证。控制端核验令牌签名、受众和允许的 runner 身份；OP 会话不能领任务。OP 写接口只写加密的新版本；控制端仅向有效租约对应的 runner 提供已绑定目标所需的内存态凭证，runner 不直连数据库。请求头、请求体中的凭证、错误响应原文禁止写日志；使用 HTTPS 固定域名/端口，不跟随到其他目标的重定向。
- `POST /api/runner/lease`（空对象）→ 204 无任务，或 200 返回 `taskId,leaseEpoch,leaseUntil,scenario,source,configVersion,methodVersion,caseSeed,region,steps,targets`。steps 每项含 `step,variant,dependsOn?`；targets 每路含协议、baseUrl、path、boundHost、secretRef、requestModel，官直不可用可为空。InnoDB 短事务按到期条件及 due_at,id 排序，以 `LIMIT 1 FOR UPDATE SKIP LOCKED` 领取；在同一事务更新 owner/epoch/有效期并提交，再接受 start。跳锁仅用于领取任务；状态 `queued → leased → running → done/incomplete`。权威时钟由控制端提供。
- `POST /api/runner/tasks/[id]/start` 传 `leaseEpoch,step,legs[]`，首次成功 200 才准外发，并先落各线路 started 意图；判定已开始返回 409，不再外发。两路同题同预算并发，缺官直仅启动 relay。工具下一步使用各自上一步结果，缺前置步骤就标缺测。已确认停用或绑定失效的配置不可继续外发。
- `POST …/[id]/renew` 传 leaseEpoch 延长有效租约；`POST …/[id]/result` 逐线路传 `leaseEpoch,step,leg,startedAt,finishedAt,outcome,httpCode?,timings,usage,checks,evidence`。控制端校验 step/leg、数值范围及身份，白名单写库。相同回传 200 幂等，不同内容或过期 epoch 409。举例：`timings={ttftMs,streamMs,visibleTokensAfterFirst,itlJitterMs}`，缺数据用 null；usage 仅保留归一化计数 `inputTokens,outputTokens,cachedReadTokens,cacheWriteTokens,reasoningTokens`（各可空）。outcome 为 `ok/rate_limit/upstream_error/protocol_error/truncated/timeout/network_error/invalid_probe`。checks 只存用例版本定义的布尔或数值断言，不回传密钥、认证头、全量对话。
- 未开始的租约过期可换 epoch 重领；一旦登记 started，过期未回报的线路为 unknown，整组 incomplete，不自动重付费。已保存的另一侧继续可用。中转/官方分别统计自己的首发，质量对照只比较同 task/step、等价版本和参数的成对结果。手动复核创建新 task，不更新原 run；重复点击用同一客户端请求 ID 去重。

**用例输入。** heartbeat 用按种子生成的短码并要求回显；stream 要求逐行产生定长编号清单，收齐预期行才算完整。native 在 OpenAI 的适用 Chat/Responses 各测一条，Claude/Gemini 在原生端点分别测非流/流；不支持的协议不找其他模型代答。tools 先让模型调用两个无副作用的本地工具，再验回填对应 ID 与最终答案；structured 用带必填项、枚举和嵌套的 Schema 独立验最终输出。cache 每组新建共同前缀实例、按各自线路隔离缓存，尾问等长，冷请求完整后约 3 秒发暖请求。code 用隐藏单测、reasoning 用唯一解、instructions 用逐条断言，同题两路不向判题器提供线路标签。正式任务只存必要的判定和摘要；三族的每日样本分别记账。

幂等写入依托 `UNIQUE(slot_key)` 和 `UNIQUE(task_id,step,leg)`。遇 MySQL 1062 核实冲突的业务键，查回原记录并比对，其他错误照常上报。创建响应使用应用生成的 ID，必要时按主键回读。续租和结果结算在同一事务核对任务行的 owner、epoch 和有效期；付费调用在事务外执行。[MySQL 锁定读取](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)

实现默认：手动 slot_key 取 `manual:clientRequestId`，校准取 `calibration:原配对编号`。租期初设 120 秒，runner 每 30 秒续租，可运维调整。线路 state 取 `started/finished/unknown/skipped`；停用、前置失败或官直不可测的线路标 skipped，不计实发。started 是调用意图，发出与否不明仍计覆盖缺口。各步终态后结算整组；两腿有明确错误也要各记首发失败，HTTP 200 后断流不得过关。

## 公开快照 v1（公共类型唯一来源）

为减少接口数量，**一期详情与最新 Trace 都在同一快照内**。只实现 `GET /api/public/snapshot`（当前）与同一路由的可选 `?snapshotId=UUID`（已发布历史），按 slug 在 payload 中查详情。200 始终返回 `{snapshot: Snapshot | null}`；当前无发布为 null，指定版本不存在为 404。读取不可触发聚合、派发或付费。公开对象只显式构造下列字段；不可序列化 DB 行或复用 OP 响应。

| 类型 | 字段（TS 记法，时间/日期/ID 均为 string） |
|---|---|
| Snapshot | `schemaVersion:1, snapshotId, asOf, methodVersion, region, stats:{monitoredStations:number,modelCount:number,probes24h:number}, models:Model[], stations:Station[], observations:Observation[]`。stats 分别计有定时样本的在测站（近 24h）、公开型号数、24h 已结束且实际发出的定时线路请求数。 |
| Model / Station | Model 公开 `id,displayName,shortName,vendor`。Station 公开 `slug,name,websiteUrl:string|null,channelType,channelLabel:string|null,summary:string|null,highlights:string[],sourceKind,prices:ListedPrice[],modelIds:string[]`。官直基线使用保留 slug `official-direct`；与同模型对照时取对应站配对的官直腿。 |
| Observation | `stationSlug,modelId,relay:LegMetrics,official:LegMetrics,fidelityScore:Metric,fidelityDelta:Metric,fidelityFamilies:[{family,bothPassed:number,officialPassed:number}],alert:{label,reviewId,checkedAt,families:string[]}\|null,latencyRankEligible:{p50:boolean,p95:boolean},capabilities:Capability[],recentTraces:Trace[]`。每站×型号一行。题族计数与分数同窗，分数截至日取 fidelityScore.windowEnd；alert 仅列已确认且尚未解除的题族。两项排名资格由服务端分别判定。 |
| Metric / LegMetrics | Metric 必含 `value:number|null,status,windowStart,windowEnd,sampleCount:number,planned:number,sent:number`；status 取 `measured/unmeasured/insufficient_samples/baseline_missing/unsupported`，只有 measured 有值，合法零值保留。LegMetrics 含 `ttftP50Ms,ttftP95Ms,uptime7d,uptime30d` 四个 Metric、`uptimeDaily30d:[{date,rate:Metric}],streamDaily:[{date,tps:Metric,itlJitterMs:Metric}],errors7d:{[outcome]:number}`；列表按日期升序。 |
| Capability | `key,protocol,status,checkedAt:string|null,note,evidenceIds:string[]`；status 为 `verified/partial/unsupported/unmeasured`，缓存另有 `miss` 表示未见命中。key 取 `openaiChat/openaiResponses/anthropicNative/geminiNative/promptCaching/toolCalling/structuredOutput/extendedThinking/streamingSmoothness`。缓存可附 `confirmedCacheHits:number,cachedReadTokens:number|null,speedupPct:number|null,chargeVerified:boolean`。未知、不适用或未跑的 key 不作已证实不支持。 |
| Trace / ListedPrice | Trace 为 `id,pairId,scenario,step:number,source,leg,at,outcome,httpCode:number|null,ttftMs:number|null,usage,summary`；每行最多取最近 20 条已脱敏记录，复核记录显示来源。ListedPrice 为 `modelId:string|null,planLabel,currency,unit,inputAmount:string|null,outputAmount:string|null,requestAmount:string|null,sourceUrl,checkedAt`；十进制定点以字符串传输，不以此生成测量字段。 |

表中未标型的标量为 string 或表内的字符串枚举。计数为非负整数，率按 0–100 百分数，延迟毫秒，TPS 为可见 tokens/s。Observation.stationSlug 指中转站，official 对象为其配对基线；基线详情页按 modelId、stationSlug 分列这些官直观测。只有完成的线路出公开 Trace，未发步只计覆盖缺口。单次官直故障仅影响本次相对指标，保留窗内先前有效配对；所需窗口完全缺官直才用 baseline_missing，有配对但不足则用 insufficient_samples。能力未测不进通过率分母；明确不支持须有厂商规格或官直阳性下的重复验证，单次失败仅留观察。

**DTO 细则。** sourceKind 取 station/editor/official；Trace.usage 无计数时为 null，否则为上述 usage 对象，各子项均为 number|null。日点 date 和 ListedPrice.checkedAt 采用 YYYY-MM-DD。两侧 Metrics 各自维护 planned/sent；sampleCount 是该指标实际纳入的请求或有效配对数，零不等于未测。错误分布用首发的各 outcome 原始数量，页面计算失败率时排除 invalid_probe，另列其数量。当一个端点都无可用官直时，official 的指标壳仍存在，value 为 null，不伪造官直站样本。缓存证据只接收已有可归属明细的私有引用；若没有这种证据入口或材料，chargeVerified 固定为 false，不为此实现账单导入。

**聚合实现。** 按站、模型、配置与方法版本切窗。TTFT 从发出到首个非空可见答案；近 7 天成功短检从 MySQL 取非空 TTFT；聚合器按数值升序排列，对 p=0.50/0.95 取零基位置 r=(n−1)p，在 floor(r) 与 ceil(r) 两个位置的样本值间按小数部分线性插值。重复样本保留，n=0 留空、n=1 取自身，发榜仍受样本门槛约束。成功率 = 完整成功数 / 有效定时首发数 ×100，错误分类互斥；仅排除已确认探针错误及执行未知，披露 planned/sent。空分母为 unmeasured；不足整窗显示覆盖状态，不能用当天冒充 30 天。TPS 用首内容块后可见 token 数 / 首至末块秒数；ITL 为按新增可见 token 数归一的块间隔标准差，单块或无法计数留空。缓存仅比较同任务成功的冷暖请求。暖读量未上报的组不计入分母。可计量组均有新增读取才通过，部分命中或仅有暖请求正读量为部分核验。只有暖请求正读量的配对单列，不纳入命中数、分母、峰值或折扣估算。首字变化和折扣证据取峰值读取所在组，实扣折扣仅凭可归属账单核验。

## 已批准的发榜口径

1. **保真分。** 只计同题、同参数、已裁定有效的成对样本。代码、推理边界、多约束三族分别计算中转保留率 = 双方都通过的题数 ÷ 官直通过的题数。保真分 = 三族保留率等权平均 × 100，取整，同时展示每族分子/分母。另列 `fidelityDelta`，为三族「中转通过率 − 官直通过率」的等权平均，单位为百分点；两侧通过率的分母均为该族有效配对数。
2. **跨日发分。** 滚动 14 个自然日内，至少 7 个不同日期三族均有有效配对（合计 ≥21 对），且每族至少 6 道官直通过题。首次达标即锁定候选窗口，以下一个已排定时日批的 3 道新题独立复核，最早在第 8 个有效日发分。之后同样用下一日批复核前一窗口，分数标明该窗口截至日。复核必须有效；题目判为失败也如实计入包含该日的后续滚动分，不要求三题全过，不回填锁定窗口。
3. **疑似降级与恢复，按题族判定。** 比较当前 14 日窗口和紧邻、互不重叠的前一个 14 日窗口；两窗均满足第 2 项样本门槛且方法版本相同。某族保留率下降 ≥25 个百分点，且当前窗口该族在 ≥3 个不同日期出现「官直过、中转失败」，先作内部标记并锁定历史基线。仅当随后 3 个定时日批里该族 ≥2 天重现同样差距，才公开「疑似降级」。无合格历史基线只展示观察或已达标保真分。恢复沿用触发时锁定的历史基线：该族滚动保留率回到基线 10 个百分点以内，且随后 2 个不同日期该族新题双方都通过，才解除该族告警。
4. **延迟排名。** 近 7 天成功短检 TTFT 按既有插值规则计算 P50/P95。每站×型号以 168 个小时槽为分母，至少 126 槽有明确的中转定时首发结果（成功或失败），覆盖 ≥6 天。在此基础上，P50 排名需 ≥84 个成功 TTFT 样本，P95 排名需 ≥120 个。两项分别判断，一律展示 n 与同期成功率；覆盖或样本不足时只作带窗口和样本量的观察。

**发布与成本。** 已签发的方法版本按上述门槛分别发布保真分、告警与延迟排名；各项未达标时仅展示带日期、窗口和样本量的观察。日批仍为三族各一题，新题复核复用已排日批，延迟排名复用小时短检，新增付费探测为 0，稳态仍估算为 ¥17.29／站／日（五模型）。已发布历史快照不可变。不套用旧 48h/−5% 或联网补造规则；结论限于交付表现，不披露底层型号或量化信息。

**准备与交付。** 站长准备腾讯云 MySQL 8 `officialbench`、自动全量备份及覆盖恢复窗口的 binary log、部署侧主密钥、工作负载身份、域名/HTTPS、单地域服务器、普通付费账号、端点与预算。阶段验收见 [实施顺序](implement.md)。
