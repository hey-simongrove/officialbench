# OP 与 Worker 生产发布手册

更新于 2026-12-20。管理台、中转站探测、官方基线与厂商状态同步运行在同一台广州 Debian 13 主机上。公众站点仍走独立的 [Web 发布流程](web-deployment.md)。本文不记录主机登录信息、私网域名、凭证或真实环境文件内容。

## 日常使用

授权 Mac 桌面的 OfficialBench 文件夹提供四个快捷操作。

| 双击文件 | 效果 |
| --- | --- |
| 打开管理台.command | 连接 Tailscale，验证私网 HTTPS 后用默认浏览器打开 OP |
| 断开私网.command | 断开本机所有 Tailscale 连接。若需退出登录，先在管理台注销。服务器继续运行 |
| 暂停中转站探测.command | 等待已领取任务结束，停止两个 Runner 和 Control，不再领取付费任务。保留队列，暂停自动发布。管理台与 Sync 继续运行 |
| 恢复中转站探测.command | 启动 Control 和两个 Runner，继续处理原队列及当前时间槽，恢复自动发布 |

探测开关会接通本机私网，仅允许该设备的专用 SSH 密钥执行 [状态、暂停和恢复](../deploy/ops/probes.sh)。操作与发布共用互斥锁，发布中可能需要等待。暂停状态由服务器上的启用标记持久保存，重启或发布不会重新开启已暂停的任务。

## 访问与数据安全

- [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve) 持有私网 HTTPS 证书。未开启 Funnel。独立 nftables 规则只允许指定 Mac 的 Tailscale IPv4、IPv6 访问该节点 443。换设备时先复核设备身份并更新防火墙和探测控制密钥的来源限制。证书域名可出现在公开证书透明度日志。
- [Nginx](../deploy/ops/nginx.conf) 的 3210 管理入口、3213 Runner 入口和 OP 蓝绿槽 3211、3212 仅监听环回地址。管理入口拒绝内部健康检查和 Runner 路由，覆盖 Host 和代理头，登录限速，动态响应禁止缓存。浏览器写操作要求精确匹配 OP_ORIGIN。
- 管理员由独立初始化通道使用 [create-admin](../scripts/create-admin.ts) 创建。密码仅保存带盐 scrypt 哈希。Cookie 使用 Secure、HttpOnly、SameSite=Strict，12 小时过期。当前为单管理员设计，更新管理员后清理现有会话。密钥字段只返回掩码，保留掩码表示不修改，完整替换则更新，清空表示移除单独配置。模型移除后可能继承厂商或站点主密钥。
- 系统级 systemd 从 /etc/officialbench 加载四份 0600 环境文件，按服务用户隔离。MySQL 运行账号要求 SSL、限定来源，并校验实例 CA。授权见 [表级 SQL](../db/op-worker-grants.sql)。不把本地 DBA 连接交给服务、GitHub 或构建任务。主密钥及版本必须与生产密文一致。服务器管理员可读取这些文件，进程隔离无法消除整机失陷的风险。
- SSH 只接受公钥，禁用口令、键盘交互和转发。用 AllowUsers 限制 root 来源为管理 Mac 的 Tailscale IPv4 和 IPv6。管理、探测开关、发布和价格配送分别使用独立密钥，后三者只能执行指定命令。确认控制台救援可用后轮换曾分享的口令。

| 进程 | 运行配置与权限 |
| --- | --- |
| OP | op.env 中配置 OP_ORIGIN、DATABASE_URL、DATABASE_CA_PATH、SECRET_BACKEND、SECRET_MASTER_KEY 与版本、RUNNER_AUTH_TOKEN。禁用不安全 Cookie。负责会话、配置、审核、租约、结果和手动发布 |
| Control | control.env 设置广州 PROBE_REGIONS、独立数据库连接与 CA、EXTERNAL_SYNC_ENABLED=0。管理排期、过期租约、快照与保留期，不允许读密文表 |
| Sync | sync.env 设置独立数据库连接与 CA、EXTERNAL_SYNC_ENABLED=1、PUBLIC_FEED_DIR、外部下载超时、OPENROUTER_API_KEY（仅 Sync 读取，匿名请求可能返回 200 但没有端点性能数据）。仅维护公开数据及分析结果 |
| 两个 Runner | runner.env 只有运行环境、环回 CONTROL_BASE_URL、令牌与轮询参数，实例 ID 分开。无数据库连接和主密钥。领取任务时获取所需凭证，代码场景在限时限内存的独立 QuickJS/Wasm 进程执行 |

## 发布和回滚

1. 合并到 main。检查 [OP Worker CI](../.github/workflows/ops-ci.yml)，包含类型检查、Linux 构建、锁定依赖、临时 MySQL 与模拟上游、跨进程登录态、空队列和代码沙箱测试。CI 不发起生产探测。
2. GitHub Actions → **OP Worker production** → **Run workflow** → 选择 main 和 deploy。也可在项目根目录运行 `gh workflow run ops-production.yml --ref main -f operation=deploy`。仅 main 可用 op-production 环境，发布前复核分支头。构建时设置 NEXT_PUBLIC_WEB_URL 和 RELEASE_ID。该工作流不会发布 C 端或执行数据库迁移。
3. [发布作业](../.github/workflows/ops-production.yml) 通过受限 SSH 取上一次归档的 rdiff 签名，传输压缩差异。服务器以非特权用户恢复完整包并核对 SHA-256，再解包到新目录。首次安装可先通过同一受限入口传完整包并预置对应未压缩归档，避免跨境重复传输依赖。
4. [切换脚本](../deploy/ops/release.py) 启动空闲槽，验证登录页、静态文件、无权限返回 401、管理员和已有密文可用，再平滑重载 Nginx 并复查。旧槽通常保留 10 分钟，最近三版和七天内资源保留。Worker 收到停止信号后等待当前任务或循环完成，超时上限 240 秒。交接可短暂停止领单，管理台继续可用。健康检查失败时尝试回到原槽。
5. 回滚时在相同工作流选 rollback，或执行 `gh workflow run ops-production.yml --ref main -f operation=rollback`。切回上一槽，已发出的探测、费用与数据库写入不会撤回。数据库变更应先单独上线兼容前后两版的迁移。单机蓝绿发布不覆盖主机、网络或数据库故障。

主机初始化须提前安装 Nginx、Node 26、Python 3.13、rdiff、Tailscale 和 systemd，准备受限服务用户、数据库 CA、环境文件、主机指纹和独立密钥。主机配置脚本见 [install.sh](../deploy/ops/install.sh)。系统服务、强制命令或代理配置变更由管理通道单独安装，不由应用 CI 覆盖。部署和公开同步分别使用独立的受限 SSH 密钥，均不授予交互式 shell。

## SSH 防火墙与发布链路迁移

1. 先验证私网管理密钥，保留原连接并设置限时自动撤回。用 `sshd -t`、`sshd -T` 和 `nft -c -f` 核对配置，加载本项目独立规则并重载 SSH。新开管理连接，确认探测控制和私网 HTTPS 正常。移除公网 HTTP 和 Ping 放行，保留必要的网络错误反馈。两条 GitHub 工作流迁移完成前保留 TCP 22。
2. 给 [Tailscale 临时执行器](https://tailscale.com/docs/integrations/github/github-action) 配置专用 `tag:ob-ci`，仅允许访问目标节点 TCP 22。核对已有通配授权，测试执行器无法访问管理台或其他设备。建立仅有 Auth Keys Write 的联合身份，准确匹配 GitHub 签发方和仓库的 op-production 环境主体。通过 GitHub OIDC 设置核实主体是否带数字 ID，生产环境只允许 main。
3. 在 op-production 设置 Secret `TS_AUDIENCE`，将 `VPS_HOST` 改为目标 Tailscale IPv4，最后设置变量 `TS_CLIENT_ID`。两条工作流都要求临时节点认证成功且目的路由经过 tailscale0。配置缺失或连接失败即停止，不回退公网。保留主机指纹和独立 SSH 密钥，禁止写入长期 Tailscale 管理令牌。
4. 执行 `gh workflow run ops-production.yml --ref main -f operation=verify` 读取发布签名，再执行 `gh workflow run ops-feeds.yml --ref main` 刷新价格文件。核对 SSH 来源、更新时刻，完成兼容版本的发布、回滚和切回，确认控制台救援可用。先在主机限制 TCP 22 仅允许私网，再移除云侧公网 22 放行，复测全部通道。保留 Tailscale 出站连接。

## 调度与验收

- 按上海时间每小时一次 heartbeat，每天九类常规场景（含同题低、高两档 thinking，接入后下次排期即执行）。按地区、站点、模型、场景和时段去重。首发 28 条有效关联，每天计划 924 个任务，其中思考档位 28 个任务、56 次请求。多步请求、前置步骤失败、复测及人工任务会影响实际调用与费用。
- 首次只设置 CONTROL_SCENARIOS=heartbeat、CONTROL_AUTO_PUBLISH=0。检查所有心跳已入库、无重复领单、无无效凭证或系统故障。验证预览后手动发布第一份广州快照，移除两项限制。后续 Control 检查是否有更新结果，每个 UTC 小时最多自动发布一次。可用 C 端 /api/public/snapshot?region=cn-guangzhou 核对 snapshotId、asOf 与 stats。
- 独立 Sync 串行执行。LLMStatus 当前状态约每 5 分钟，日报按 UTC 日期更新，OpenRouter 端点每 30 分钟，目录和 LiteLLM 价格约每天一次。每 5 分钟检查 OpenAI 与 Claude 推理组件，每 10 分钟检查 Gemini API，每 6 小时更新 BenchGecko。均使用公开数据，不调用原厂付费模型。
- [OP public feeds](../.github/workflows/ops-feeds.yml) 仅配送 LiteLLM 价格，UTC 02:12 和 02:42 计划执行，缓存 26 小时。失效后可直连或手动刷新。
- 推理状态由广州 Sync 直连 OpenAI、Claude 官方状态页和 TCPING.CN 的 Gemini API 页面。仅关联适用的组件和模型。超过 30 分钟或缺少范围数据时显示未知。厂商客户端公告与推理故障分开。
- Gemini 首次运行只在 Sync 的 StateDirectory 记录有效时段，48 小时后最近 288 个十分钟段中至少 274 个有效且本次校验通过才启用。查看 gemini-trial.json 与 Sync 日志。该来源不覆盖 Vertex AI。迁移顺序见 [数据库说明](../db/web-database.md)。
- 监控 systemd 重启次数、队列最老任务年龄、incomplete、重复租约、快照时间、外部同步错误及费用。单一上游返回 403 或 503 时先在 OP 核实密钥分组和供应商可用性，避免无目的重复发单。排障只记录状态、计数和脱敏错误，禁止记录密钥、认证头或租约正文。
