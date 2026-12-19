# OfficialBench

面向开发者的独立 LLM API 中转站客观基准实验室。

## C 端生产环境

[线上站点](https://officialbench.com) · [部署与回滚](plan/web-deployment.md) · [数据库配置](db/web-database.md) · [最小权限 SQL](db/web-grants.sql)

## 技术栈

- **Next.js 15 (App Router)** + **TypeScript**
- **Tailwind CSS v4** + **shadcn/ui (Geist 风格组件)**
- **Recharts** + 轻量原生 SVG（Sparkline、30d 可用性像素条）
- **cmdk** 全局 `⌘K` 命令搜索 + **next-themes** 冷灰白浅色 / 暗夜终端双主题

## 本地启动预览

本项目采用 pnpm workspace 大仓结构（`apps/web`、`apps/op`、`apps/worker` + `packages/{contracts,ui,core}`，详见 [workspace-split.md](plan/workspace-split.md)）。

```bash
pnpm install

# 按各端模板准备本地环境变量
cp apps/web/.env.example apps/web/.env.local
cp apps/op/.env.example apps/op/.env.local
cp apps/worker/.env.example apps/worker/.env.local

# 分别启动 C 端（:3000）、OP 管理台（:3010）、调度与探针
pnpm dev:web
pnpm dev:op
pnpm dev:control
pnpm dev:runner
```

浏览器打开 [http://localhost:3000](http://localhost:3000) 访问 C 端首页，[http://localhost:3010/op/login](http://localhost:3010/op/login) 访问 OP 管理台。

## 探针部署与数据源

用 [db/schema.sql](db/schema.sql) 初始化空 MySQL 8 库，再运行 `pnpm op:create-admin` 并在 OP 配置站点和模型。

- 目前运行一个控制进程和一个广州 Runner。控制进程默认只调度、发布 `cn-guangzhou`。广州 Runner 的 `RUNNER_AUTH_TOKEN` 与 OP 的同名变量一致。
- 纽约 Runner 上线后，给 OP 配置独立的 `RUNNER_AUTH_TOKEN_NEW_YORK`，纽约 Runner 将这个值配置为自己的 `RUNNER_AUTH_TOKEN`。在控制进程设置 `PROBE_REGIONS=cn-guangzhou,us-new-york`，继续共用目录、外部基线和数据库。
- 两地按同一时间槽各自发起探针。租约、手动复测、覆盖率、指标、日志和快照按采集地区归属。两地独立发布及保留历史。
- C 端本期默认读广州。公开接口和服务端页面读取均可指定地区。比如 `GET /api/public/snapshot?region=us-new-york`，地区尚未发布时返回 `snapshot: null`。历史 ID 可以直接访问，也可加地区约束。未来接入地区偏好时，让用户选择优先于自动默认，中文受众默认广州、美国受众默认纽约。

## 页面结构

- `/` — 带 Live Telemetry 实时遥测流式赛跑动画的首屏 + 多维目录筛选 + 高密度中转站榜单（含 24h Sparkline、可用性条、勾选对比浮栏）
- `/providers/[slug]` — 单站深度测评详情页（KPI、24h TTFT vs 官方基线曲线、6 节点多地域延迟、30 天 SLA 像素条与错误码分布、L2 特性验收、Usage 计费对账、可展开耗时瀑布探针日志）
- `/matrix` — 协议兼容性与高级特性实测矩阵（按必备绿灯特性一键筛选）
- `/compare` — 锚定 Official Direct 基线的多站横向对比器（含五维雷达图、月度真实账单估算器、逐项最优高亮）
- `/methodology` — Stripe 文档风格的 L1-L3 测评方法论与透明加权公式规范
- `/models` — 二期「模型能力测评」预告页（含帕累托前沿概念预览）
- `/submit` — 提交中转站收录 & 数据纠错 / 掺水异常举报（支持一键生成预填 GitHub Issue）
