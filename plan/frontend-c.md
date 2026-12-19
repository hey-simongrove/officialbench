# OfficialBench 一期 C 端开发方案

## 数据接线

**公开站点目录只取站长在 OP 配置并发布的 `snapshot.stations`。** 七页、全局搜索和详情链接不设内置站点名单；slug、名称、标价和特色均取该版快照，不从 seed 补项或限制新 slug。无快照显示「暂无已发布数据」；已发布但没有中转站显示「尚无启用站」，搜索返回空站点列表。停用站在下一版从目录与搜索移出，指定旧快照仍可读当时资料。

已按 `main@c4c29e6` 核对七个公开路由。Next.js 服务端入口读取[服务端方案](server.md)约定的已发布快照，把同版目录与测值传给现有交互组件。全局搜索、模型切换、URL 查询参数、官方基线行、详情链接也从该目录取值，取消固定模型、预选站点及种子告警。切换、筛选和页面访问只读数据。尚无快照时显示「暂无已发布数据」；有测值则附单测点、时间窗、样本量。空数组不取首项，可空数值不参与格式化或排序。

## 首页 `/`

| 区块 | 开发改动 |
|---|---|
| Hero | 冻结 jade manta、FRONT_MARKS、动效、轮播节奏、既定文案和布局，不恢复两大 CTA。把在测站数、模型数、近 24h 实际结束的定时首发线路数接快照；没有值就留空，不沿用 148K 或六节点示例。蝠鲼站点提示和详情入口按已发布目录核对，未匹配标记不冒充在测站。2026-12-06 已确认：轮播保持「看账单差多少」，不改为「看站方标价」；其余标题及间隔不变。本期不测账单，站点页和榜单可另列站方标价，但不改 Hero 这句。 |
| 同一模型，各站差多少 | 暂停实付价散点轴，复用现有对照表，显示保真、TTFT P50、30d 探针成功率和有证据的告警。官直缺测时仍显示中转首字，相对保真留空。 |
| 按模型找站 | 列表和能力筛选改读快照；显示达到发布门槛的保真分，以及有样本的首字、日点 TPS、成功率。移除实价、官直折扣、异常计费筛选和依赖缺测维度的综合分排序。可单列带币种、单位、来源、日期的「站方标价」。 |
| 性价比与延迟 | 建议改名「延迟与可用率」，复用现有图表呈现全时段近 7 天 P50/P95、日成功率及带日期的流式读数。去掉多地域延迟图、晚高峰标签、十并发、会话成本、实付价和计量对账卡。 |
| 功能支持程度 | 按可审计站点汇总原生协议、工具和缓存。缓存按冷暖读取量核验，未见命中和缺测分开统计，缺扣款证据时另标「实扣折扣未核验」。未测另列，不能算作不支持或三证命中。 |
| 评测方案、收录规则 | 三项示例取实际脱敏 Trace；计量卡改为协议与缓存证据，usage 如显示则注明「响应上报」。无记录就显示待测。去掉多节点复现、长文保真及固定站点异常文案，收录与纠错入口保留。 |

## 其他公开路由

| 路由 | 数据与页面边界 |
|---|---|
| `/providers/[slug]` | 取消种子 `generateStaticParams` 和站点查找，按已发布 slug 取同版详情。已发布但尚未测量显示资料与空态，不存在的 slug 返回 404。展示站方特色、来源明确的标价、单测点指标、能力及近期证据；删除六地面板、小时 TPS、实价对账、十并发和旧场景评分。 |
| `/matrix` | 按快照显示站级能力、适用模型/端点、验证日期和证据。隐藏视觉/PDF、计费诚实列及依赖它们的筛选、摘要、通过数分母。区分未测、部分核验和不支持。 |
| `/compare` | 用同一模型、同一快照并排展示站点和有样本的官直。保留保真、全时段 TTFT、日点 TPS/ITL、成功率和能力。去掉实价/折扣、月度成本模拟器、十并发、国内多节点分及依赖这些维度的雷达图。 |
| `/methodology` | 从快照读取生效的方法版本和测点，静态说明按该版发布。写清小时双路短检、每日一对长流与每族一题、协议/缓存节奏、缺测和新题复核规则。撤下六地、峰谷、3:1 对账、四套旧权重、48 小时自动定性告警及相关旧锚点。 |
| `/models` | 保留 Soon 和二期规划说明，建议撤下给真实型号配示意分数、TPS 和价格的预览图及提示框。一期型号列表、数量及找站链接接已发布目录；不发布 IQ 或能力榜。 |
| `/submit` | 保留提名/纠错及现有 GitHub Issue 草稿流程。型号与目标站选项接快照；纠错可引用快照版本和脱敏 Trace 编号。用户自行到 GitHub 提交；目录为空仍可提名，暂不提供站点定向纠错。提名不写 OP 目录、不创建探针目标；站长如决定收录，须在 OP 单独配置并启用。表单不收凭证。 |

## 文件职责和字段接线

`src/server/snapshot.ts` 在服务端从 MySQL 8 读取已发布 JSON 快照，按公开 DTO 输出字符串 ID、UTC 时间及可空指标。浏览器不引入数据库驱动或连接串。该模块提供只读 `readPublishedSnapshot(id?)`；公开 Route Handler 和 Next.js Server Components 调同一个读取函数，不在 SSR 内再 HTTP 调自己。根布局把一次读取的 `Snapshot|null` 传给小型客户端 SnapshotProvider，供导航搜索与各 client 组件读取；同一次服务端渲染用 React 请求内缓存复用版本。根布局按请求读取当前指针，发版后新导航/刷新可见；用户停留时可继续读已取的同版。页面如内链指定 snapshotId，服务端和布局须共同使用该版，缺失就提示版本不可用。更简单的一期默认只传 slug/model，进入新页面用新读取的完整版本。OP 页面不从公开 provider 取配置。

| 改动位置 | 查找键、数据与回退行为 |
|---|---|
| `src/data/types.ts`、`src/lib/contracts/public.ts`、`home/home-experience.tsx` | 生产页面用共享公开类型，不再要求固定 ModelId 联合或 `Record<ModelId,ModelMetric>` 全填数字。`?model=` 先匹配 snapshot.models.id；失效选第一个已发布型号，空目录显示空态。按 `(stationSlug,modelId)` 找 Observation。移除 seed 兜底及旧总分排序；默认目录按名称，只有明示可比的已测指标参与数值比较。 |
| `home/home-hero.tsx`、`home/manta-stage.tsx`、`layout/command-search.tsx` | Hero 用 stats、站点提示取对应 observation.relay.ttftP50Ms 和 fidelityScore；读取不到时标「暂无实测」且不按种子偏移着色。搜索用 stations/models；无效 slug 不生成详情链接。FRONT_MARKS 与轮播「看账单差多少」为冻结资产。 |
| `home/model-scatter-compare.tsx`、`home/leaderboard-workbench.tsx`、`compare/compare-client.tsx` | 按当前型号取各站 relay 与同站配对的 official，显示 fidelityScore/delta、ttftP50Ms/P95Ms、uptime7d/30d、最新 streamDaily、alert。compare 保留 `?providers=slug,slug&model=id`，剔除无效/重复 slug；不创建虚构统一官直均值。多站基线展示在各站对照列，只有站点目录时提示「暂无样本」。 |
| `home/scenario-charts.tsx`、`charts/uptime-bar.tsx`、`provider/provider-detail-client.tsx` | 日期从 uptimeDaily30d、streamDaily 对象读取；图表 null 处断开，悬浮显示 checked/window 日期、sampleCount、sent/planned。详情站方标价读 stations.prices；发布前无快照走全站空态，只有有效快照不含 slug 时 404。错误分布取 errors7d，分母只计有效定时首发。 |
| `home/home-content-zones.tsx`、`matrix/matrix-client.tsx`、`capability-status.tsx` | 能力按 observation.capabilities 的 key＋protocol 检索。相同站在声明适用的模型/协议中全 verified 才显示全通过，全 unsupported 才显示已核验不支持，有已核验项但仅部分通过显示 partial，无证据显示 unmeasured。列出适用范围、checkedAt、note。`?cap=` 仅允许公开能力键。评测示例按 scenario 选真实 recentTraces，不用硬编码站名。 |
| `app/methodology/page.tsx`、`app/models/page.tsx`、`submit/submit-client.tsx` | 方法说明按 methodVersion，证据显示 asOf/region；无快照仍可读规划说明。Soon 页只读型号目录链接，不用 PREVIEW_PARETO。提名/反馈保留 `?tab=feedback&provider=slug` 与 Issue 草稿，删除硬编码默认型号和直接取数组首项；未发布站点不可选为纠错对象。 |

**统一空态字典。** measured 按单位格式化，unmeasured「未测」，insufficient_samples「样本不足」，baseline_missing「官直缺测」，unsupported「已核验不支持」；能力 partial 展示原因。取不到模型映射与「该型号已证实不支持」不能互换。缺官直时中转侧 TTFT/成功率仍可有值，相对分、告警、差值显示空。说明标签从响应读截止时间，不用客户端时钟生成伪同步状态。

**公开发榜展示。** 首页、比较与详情统一读取快照按[已批准口径](server.md#已批准的发榜口径)分别判定的结果。保真分随三族分子/分母、窗口截至日和样本数展示，fidelityDelta 标「百分点」。告警只显示快照中已公开的「疑似降级」及对应题族；恢复后新快照撤下提示，历史快照保留原状。TTFT P50/P95 一律附 n、7 日窗口和同期成功率；分别按 latencyRankEligible.p50/p95 纳入排名。未达到对应门槛仅展示有日期、窗口和样本量的观察，不生成分数、告警或小样本名次。

**必须剥离的旧字段。** `regionLatencies/cnDirectOptimized/cnLatencyScore` 不能充当单测点证据；`concurrencySuccessAt10/visionAndPdf` 未测；`effectivePriceRmbPer1M/officialDiscountRatio/billingDeviationPct/billingHonesty/valueScore` 无一期实测值或评分；`tps24h` 不再消费；不因缺项重算旧 overallScore/codingScore。取消对应列、筛选、排序、徽章、场景预设、旧价格轴及成本计算器，清理导航与方法页旧链接。未核验折扣不可用协议报告的缓存读取比例冒充三证命中率。

**验收。** 用一份含有效测值的快照、一份官直缺测快照及无数据状态走通七页和全局搜索。核对跨页同版数据一致、合法 0 与 null 可区分、未测不进「已验证」计数。检查元描述、Hero 尾迹/无障碍文本、图例和导航。冻结美术动画与布局，正常浏览、筛选及刷新上游 API 调用数均为零。
