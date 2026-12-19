# OfficialBench C 端部署与回滚

生产域名 [officialbench.com](https://officialbench.com) 使用 Cloudflare 代理，HTTPS 回源到 Hostinger VPS 2248396 的 Nginx，动态请求进入本机两套 Next.js Standalone 实例中的一个。只部署 `apps/web` 及必要的共享依赖。OP、Worker、Runner 和 MySQL 独立运行。日常发版不修改 DNS 和数据库结构。

## 快速发布

[GitHub Actions → Web production](https://github.com/hey-simongrove/officialbench/actions/workflows/web-production.yml) 中选择 Run workflow、main 和 deploy。回滚选择 rollback，使用 VPS 上一成功版本，首次发布尚无上一版。也可在仓库根目录执行以下命令。

```sh
gh workflow run web-production.yml --ref main -f operation=deploy
gh workflow run web-production.yml --ref main -f operation=rollback
```

任选一条执行，查看运行记录并确认公网响应头 `X-OB-Release` 与目标版本一致。不要向生产环境直接上传工作目录。发布失败先查 GitHub 日志及对应槽的 journal，再用新 dispatch 重试。重跑单个失败 job 可能复用已解包的版本号。

## 首次配置

- Hostinger 面板和 Debian 核对为 Boston 2，4 vCPU、16 GB RAM、约 200 GB 磁盘。按 8 GB 预算配置，每槽一个 Node 进程，内存上限 2 GB。保留 SSH 管理通道。主机故障需要备用机和故障转移才能覆盖，蓝绿发布只解决应用切换期间的可用性。
- Debian 13 x86_64 安装 Nginx、Node.js 26.14.0、Python 3.13、sudo、curl 和 systemd。校验 Node 官方压缩包摘要，`/opt/ob-node` 链接到对应版本。创建无登录权限的应用用户 ob-web 和独立 SSH 用户 ob-deploy。系统不依赖 Codex、Docker、仓库访问令牌或生产机源码构建。
- 先按[数据库运维说明](../db/web-database.md)准备专用库、账号与 CA。首次初始化不覆盖测试库，不导入开发数据。新库只有两个空地区指针。由 OP 和 Worker 发布首份真实快照后才有榜单。广州指探针地区，数据库位置应单独确认。波士顿到数据库的延迟会影响动态请求，监控页按模型并发读取历史数据，压测时需重点观察。
- 在仓库外创建 `/etc/officialbench`，root 所有、0711。通过加密通道写入 web.env、mysql-ca.pem、origin.crt、origin.key、ca.crt、release.pub 和 Cloudflare 网段文件。env 与私钥仅 root 0600，实例 CA 允许服务账号读取。origin.key 在 VPS 本地生成，提交 CSR 获取覆盖根域和 www 的 Cloudflare Origin CA 证书。首份证书 2028-12-18 到期，提前续期，验证新证书后再重载。
- 从 [Cloudflare 网段列表](https://www.cloudflare.com/ips/) 同步 IPv4 和 IPv6，生成 cloudflare-realip.conf 每行 `set_real_ip_from CIDR;` 和 cloudflare-geo.conf 每行 `CIDR 1;`。网段变化时更新两份文件并执行 `nginx -t` 和 `systemctl reload nginx`。
- 将 [deploy/web](../deploy/web/) 内容传到 VPS 管理目录，由 root 运行 `bash install.sh`。该脚本安装两个 systemd 单元、受限发布入口和 Nginx 配置。适用于本项目专用主机。业务包发布不会自行更新这些特权文件，变更时需单独审核安装。首次无快照时才创建 `/etc/officialbench/awaiting-first-snapshot`。首份快照生效后删除该标记，发布脚本检测到有效快照也会自动删除。
- 源站本地验收后才启用下文 DNS。确认 Cloudflare 公网访问成功后创建 `/etc/officialbench/live`，后续发布额外检查公网。移除仅用于初始化的 SSH 公钥。

## 环境和权限

| 位置 | 内容 |
| --- | --- |
| GitHub 仓库公开变量 | NEXT_PUBLIC_TURNSTILE_SITE_KEY，对应 officialbench.com。默认中文、规范域名和 Umami 配置由代码提供。公开变量在构建时内联，变更需新构建。 |
| GitHub production 环境 | VPS_HOST、VPS_SSH_KEY、VPS_KNOWN_HOSTS。只允许 main，部署密钥独立于管理密钥。known_hosts 中用别名 ob-vps-2248396 固定主机密钥。 |
| VPS web.env | NODE_ENV=production、HOSTNAME=127.0.0.1、SITE_URL=https://officialbench.com、DATABASE_URL、DATABASE_CA_PATH、TURNSTILE_SECRET_KEY、稳定随机的 SUBMISSION_IP_HASH_SECRET、NEXT_TELEMETRY_DISABLED=1，SUBMISSION_DAILY_LIMIT 默认 5。blue.env 和 green.env 分别设置 PORT。 |

生产机不复用本地管理员连接。CI 无数据库生产凭证、Hostinger 或 Cloudflare 管理令牌。公开仓库的 PR 只在 GitHub 托管 runner 上执行，不接入生产环境。保护 main 及工作流的修改权限。独立发布用户的 authorized_keys 使用 [restrict 和强制命令](https://man.openbsd.org/sshd.8)，只允许固定发布入口解析版本号和摘要或执行回滚。发布密钥仍然能替换应用代码，必须按生产权限管理。

## MySQL 单账号部署

| `ob_web` 表 | 授权 |
| --- | --- |
| snapshots、snapshot_head、models、external_official_snapshots、external_benchmark_peers、vendor_statuspage_snapshots、model_drift_snapshots、model_degradation_events | SELECT 指定列 |
| station_submissions | SELECT 进度列、INSERT 申请列，不可读取 email 和 qq 或变更审核结果 |
| station_submission_rate_limits | SELECT、INSERT、UPDATE 日期和次数 |

[授权模板](web-grants.sql) 共 10 张表，无 DELETE。限额清理由 Worker control 每日运行，需另行部署 Worker 才生效。仅使用 DATABASE_URL，共享连接池上限每进程 10，蓝绿并存最多 20 个连接。与 OP、Worker、管理员分开授权。单个 Web 进程失陷时可访问该账号的全部列权限。当前实例使用固定自签 CA 校验证书链，未校验主机名。详见 [SQL 目录中的独立说明](../db/web-database.md)。

## Cloudflare 与源站

| 记录 | 设置 |
| --- | --- |
| A 根域 | 指向 VPS 当前公网 IPv4，Proxied，TTL Auto |
| CNAME www | 指向 officialbench.com，Proxied，TTL Auto |

启用 [橙云](https://developers.cloudflare.com/dns/proxy-status/)、[Full (strict)](https://developers.cloudflare.com/ssl/origin-configuration/ssl-modes/full-strict/) 和 Always Use HTTPS。www 在 Nginx 308 跳转到根域，保留路径和查询串。浏览器 TTL 尊重源站，缓存规则按顺序运行。

1. 两个域名默认 Bypass，HTML、RSC、API、统计转发和用户提交保持动态。语言和币种由路径、请求头及 Cookie 决定。
2. 放行根域 `/_next/static/` 缓存，按源站一年 immutable，保留查询串。源站按 dpl 选择版本，独立保留不带 dpl 的哈希字体与媒体。缺失静态文件返回 no-store。
3. 根域 `/brand/*`、`/manta-jade.webp`、`/share.png` 和 `/icon.svg` 设置边缘 2 小时、浏览器 5 分钟。同名更新需清理对应 URL。

Nginx 校验来源网段和主机名，仅接受本机与 Cloudflare 回源，覆盖应用收到的客户端 IP 头。两个 Node 端口只监听环回。Cloudflare 网段在多个用户间共享，可进一步启用账户专属回源认证。Cloudflare 无法代替动态回源性能优化。验收时连续两次请求相同 JS，看 CF-Cache-Status 从 MISS 到 HIT，首页及 API 应为 DYNAMIC 或 BYPASS。检查 HTTPS、www、提交页和币种 Cookie。

## 发布流程与故障处理

- [Web CI](../.github/workflows/web-ci.yml) 在 PR 和 main 推送时用 Linux runner、固定版本的 Node/pnpm、临时 MySQL 8.4 执行。安装锁定依赖、检查 Worker、仅构建 C 端、校验类型。保留 standalone 目录结构并补全 public 和 .next/static，拒绝 env 与私钥文件。独立解包启动，执行就绪、SEO 和权限测试。参见 [Standalone 说明](https://nextjs.org/docs/app/api-reference/config/next-config-js/output)。
- [Web production](../.github/workflows/web-production.yml) 由 main 手动触发，共用 CI，独立发布 job 校验 SHA 与摘要。版本号由 commit、run ID、attempt 组成。GitHub 并发组和 VPS 文件锁使发布和回滚串行。SSH 仅传递已测试的包。服务器以低权限用户解包并限制路径，应用用户只能写运行缓存。
- [发布入口](../deploy/web/release.py) 在蓝槽 3101 和绿槽 3102 之间切换，预热候选版本，验证首页、脚本、快照、监控、虚构凭证查询 404 业务码。内部就绪查询核实广州快照指针，Nginx 禁止公网访问该路径。数据库故障可能导致公开接口返回 200 和空快照，不能只检查状态码。
- 校验配置后 [平滑重载 Nginx](https://nginx.org/en/docs/control.html)，重试直到版本头一致，再验证本机 HTTPS 和公网。失败恢复旧配置。保留旧实例约 10 分钟，期间已知 x-deployment-id 的旧导航可回旧槽，提前再发布会复用该槽。停止前撤回旧路由。静态目录和发布目录至少保留最近三个以及 7 天内的版本，另外保护两个槽的版本。共享媒体按磁盘使用量定期检查。
- 仅回滚业务包和流量。数据库变更及环境变量需兼容两个版本。排障先查 Actions 日志、`journalctl -u ob-web@blue -u ob-web@green`、`nginx -t` 和当前 active.conf，勿打印 env、请求正文和查询凭证。正式流量增长后监测 5xx、延迟、连接池、磁盘、证书和快照年龄。跨版本测试需覆盖旧页面按需加载、币种和语言切换，超过兼容窗口可能需刷新。

## 需要人工介入的情况

日常发版只需选择 deploy 或 rollback。证书轮换、云服务授权撤销、账号二次验证或数据库白名单变更时，需由有权限的管理员处理。引入开发或测试数据前需要数据所有者确认发布范围。Turnstile 真实人机验证由实际使用者完成，自动验收不上报真实申请。

## 2026-12-19 首发记录

[首个成功包](https://github.com/hey-simongrove/officialbench/actions/runs/50507057263) 和 [蓝绿切换](https://github.com/hey-simongrove/officialbench/actions/runs/50507441053) 均已通过验收。首次跨版本测试中，Nginx 配置检查拒绝过长的版本映射，旧槽继续服务。已将 map_hash_bucket_size 设置为 128，并等待重载后新版本头生效。[回滚演练](https://github.com/hey-simongrove/officialbench/actions/runs/50507763993)验证了免构建切回。切换和回滚期间每轮请求首页、旧版 JS、快照及降级模型接口，共 48 轮。生产库初始无测评数据，空快照不代表有可用榜单。不要将测试库或本地开发库自动同步至生产环境。

SSH 建立连接前超时允许重试连接。若传输后失联，先检查版本头和活动槽，再决定是否重发。rollback 会在两版之间切换，不应盲目重试。
