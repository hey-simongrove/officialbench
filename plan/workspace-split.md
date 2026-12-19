# OfficialBench pnpm Workspace 大仓拆分方案

本文档定义将当前单应用 Next.js 仓库拆分为 **pnpm workspace 大仓（3 Apps + 3 Packages）** 的架构、文件映射、环境变量模板与迁移步骤，目标是在保持工程精简的前提下，实现 **C 端展示（`apps/web`）、OP 控制面（`apps/op`）、后台调度与探针（`apps/worker`）** 的物理隔离与分机部署。

---

## 1. 设计原则与边界划分

1. **保持精简**：使用原生 `pnpm-workspace.yaml`，不引入 Turborepo 等额外编排框架；共享包采用源码直连（JIT Package），不增加额外的中间构建步骤。
2. **「测评中转站」只拆执行面，不拆控制面**：
   - 执行面（`runner`：协议适配、用例构造、HTTP/SSE 探针）无数据库依赖、无主密钥，经由 `/api/runner/*` 与控制面通信。
   - 控制面（`control`：排期、租约回收、官直基线同步、快照发布）与 OP 共享同一套数据表，留在 `apps/worker` 的 `control` 入口中。
   - 代码层面合并为单个 `apps/worker` 包，但运行时保持 **`start:control`（单实例）** 与 **`start:runner`（可水平扩并发/跨机迁移）** 两个独立进程入口。
3. **C 端严格只读与最小依赖**：
   - 核对全仓引用，C 端所有页面与 `/api/public/snapshot` 对服务端代码的唯一依赖是 `readPublishedSnapshot`，且只查询 `snapshots` 和 `snapshot_head` 两张表。
   - `@ob/core` 拆分 `@ob/core/public-read` 与 `@ob/core/control` 两个子入口，`apps/web` 仅引入前者，构建产物彻底不含 `secrets.ts`、`auth.ts`、`tasks.ts`、`catalog.ts`。
4. **`@ob/core` 零 Next.js 依赖**：
   - 原 `src/server/` 仅 `auth.ts`、`op-guard.ts`、`validation.ts` 引用了 `next/*`。
   - 将依赖 `next/headers` / `next/server` 的 Cookie 与请求守卫留在 `apps/op/src/server/`；`validation.ts` 改为返回标准 Web `Response.json` 或纯错误结构。由此 `@ob/core` 成为纯 Node/TS 包，`apps/worker` 与 `scripts/` 无需依赖 Next.js。

---

## 2. 目标目录结构与文件映射

```text
officialbench/
├── pnpm-workspace.yaml               # packages: ["apps/*", "packages/*"]
├── package.json                      # 根脚本（dev / build / typecheck / db 运维入口）
├── tsconfig.base.json                # 公共 TS 编译选项
├── db/schema.sql                     # MySQL 8 空库结构
├── tests/fixtures/                   # 测试夹具（保持根目录不动）
├── scripts/                          # 运维与测试脚本（migrate、create-admin、e2e-verify 等）
│
├── packages/
│   ├── contracts/                    # @ob/contracts（纯 TS 类型与格式化工具，零环境依赖）
│   │   ├── package.json
│   │   └── src/
│   │       ├── public.ts             ← 原 src/lib/contracts/public.ts
│   │       ├── op.ts                 ← 原 src/lib/contracts/op.ts
│   │       ├── runner.ts             ← 原 src/lib/contracts/runner.ts
│   │       ├── format-metric.ts      ← 原 src/lib/format-metric.ts
│   │       └── utils.ts              ← 原 src/lib/utils.ts
│   │
│   ├── ui/                           # @ob/ui（C 端与 OP 共享基础 UI 组件）
│   │   ├── package.json
│   │   └── src/
│   │       ├── components/           ← 原 src/components/ui/* + theme-provider.tsx
│   │       └── index.ts
│   │
│   └── core/                         # @ob/core（纯 Node/MySQL 核心层，零 Next.js 依赖）
│       ├── package.json              # exports: "./public-read", "./control", "./db", "./validation", ...
│       └── src/
│           ├── db.ts                 ← 原 src/server/db.ts
│           ├── public-snapshot.ts    ← 从 snapshot.ts 抽出的 readPublishedSnapshot（纯只读）
│           ├── validation.ts         ← 原 src/server/validation.ts（去 NextResponse 依赖）
│           ├── auth.ts               ← 原 src/server/auth.ts 的纯 DB/Crypto 部分
│           ├── secrets.ts            ← 原 src/server/secrets.ts
│           ├── catalog.ts            ← 原 src/server/catalog.ts
│           ├── tasks.ts              ← 原 src/server/tasks.ts
│           ├── scoring.ts            ← 原 src/server/scoring.ts
│           ├── snapshot.ts           ← 原 src/server/snapshot.ts（构建/预览/发布/列表）
│           └── external-baseline/    ← 原 src/server/external-baseline/*
│
└── apps/
    ├── web/                          # @ob/web（C 端公开站，Next.js，默认端口 3000）
    │   ├── .env.example              # C 端独立环境变量模板（仅只读 DB）
    │   ├── package.json
    │   ├── next.config.ts            # transpilePackages: ["@ob/contracts", "@ob/ui", "@ob/core"]
    │   ├── postcss.config.mjs
    │   ├── tsconfig.json
    │   ├── public/                   ← 原 public/*（仅 C 端使用）
    │   └── src/
    │       ├── app/
    │       │   ├── layout.tsx        ← 合并原根 layout + (public)/layout.tsx
    │       │   ├── globals.css       ← 移除 .op-theme 段，增加 @source 扫描 packages/ui
    │       │   ├── icon.svg
    │       │   ├── page.tsx, compare/, matrix/, methodology/, models/, providers/, submit/
    │       │   └── api/public/snapshot/route.ts
    │       ├── components/           ← 原 src/components/{home,layout,brand,charts,compare,matrix,official,provider,submit,capability-status,snapshot-provider}
    │       └── data/                 ← 原 src/data/*
    │
    ├── op/                           # @ob/op（OP 管理台 + /api/runner/* 控制面，Next.js，默认端口 3010）
    │   ├── .env.example              # OP 端独立环境变量模板
    │   ├── package.json
    │   ├── next.config.ts            # transpilePackages: ["@ob/contracts", "@ob/ui", "@ob/core"]
    │   ├── postcss.config.mjs
    │   ├── tsconfig.json
    │   └── src/
    │       ├── server/
    │       │   ├── op-auth.ts        ← 原 auth.ts 中依赖 next/headers、next/server 的封装
    │       │   └── op-guard.ts       ← 原 src/server/op-guard.ts
    │       ├── app/
    │       │   ├── layout.tsx        ← OP 独立根布局（.op-theme + robots noindex）
    │       │   ├── globals.css       ← 基础变量 + .op-theme + @source 扫描 packages/ui
    │       │   ├── page.tsx          ← redirect("/op")
    │       │   ├── op/               ← 原 src/app/op/*（保留 /op/login、/op/stations 等原路径）
    │       │   └── api/
    │       │       ├── op/           ← 原 src/app/api/op/*
    │       │       └── runner/       ← 原 src/app/api/runner/*
    │       └── components/op/        ← 原 src/components/op/*
    │
    └── worker/                       # @ob/worker（后台调度 + 探针执行，纯 Node/TS，无 Next.js）
        ├── .env.example              # Worker 独立环境变量模板（分 control / runner 两段）
        ├── package.json              # scripts: start:control, start:runner, start:external-sync, typecheck
        ├── tsconfig.json
        └── src/
            ├── control.ts            ← 原 scripts/control.ts
            ├── external-sync.ts      ← 原 scripts/external-sync.ts
            └── runner/
                ├── index.ts          ← 原 scripts/runner.ts
                ├── execute.ts        ← 原 src/runner/execute.ts
                ├── adapters.ts       ← 原 src/runner/adapters.ts
                └── cases.ts          ← 原 src/runner/cases.ts
```

### 包依赖关系

```text
apps/web    ──▶ @ob/contracts, @ob/ui, @ob/core/public-read
apps/op     ──▶ @ob/contracts, @ob/ui, @ob/core/control
apps/worker ──▶ @ob/contracts,         @ob/core/control  （runner 入口仅使用 @ob/contracts）
```

---

## 3. 拆分关键配置与代码微调

1. **`pnpm-workspace.yaml`**：
   ```yaml
   packages:
     - "apps/*"
     - "packages/*"
   allowBuilds:
     esbuild: true
   ```
2. **Tailwind CSS v4 跨包扫描**：
   `apps/web/src/app/globals.css` 与 `apps/op/src/app/globals.css` 均需添加：
   ```css
   @source "../../../packages/ui/src";
   ```
3. **OP 返回 C 端链接配置化**：
   将原 `src/components/op/op-shell.tsx` 与 `src/app/op/login/page.tsx` 中硬编码的 `href="/"`（「返回公开评测站」）改为读取 `process.env.NEXT_PUBLIC_WEB_URL || "/"`，外部域名时用 `<a>` 跳转。
4. **保留 `/op/*` 路由结构**：
   `apps/op` 内部继续沿用 `/op/login`、`/op/stations` 等路径，根路径 `/` 直接 `redirect("/op")`，避免破坏既有操作习惯与验收脚本。
5. **根目录 `package.json` 常用脚本**：
   ```json
   {
     "scripts": {
       "dev:web": "pnpm --filter @ob/web dev",
       "dev:op": "pnpm --filter @ob/op dev",
       "dev:control": "pnpm --filter @ob/worker start:control",
       "dev:runner": "pnpm --filter @ob/worker start:runner",
       "build:web": "pnpm --filter @ob/web build",
       "build:op": "pnpm --filter @ob/op build",
       "typecheck": "pnpm -r typecheck",
       "op:create-admin": "tsx scripts/create-admin.ts"
     }
   }
   ```

---

## 4. 各 App 独立 `.env.example` 模板

拆分时在对应 App 目录下创建独立模板文件（仅包含该端运行所需的最小环境变量集合，禁止跨端泄漏密钥）：

### 4.1 `apps/web/.env.example`（C 端公开站）

```dotenv
# OfficialBench C 端公开站（apps/web）
# 生产环境请使用仅具备 SELECT 权限（限定 snapshots、snapshot_head 两张表）的只读 MySQL 账号。
# 严禁在此端配置 SECRET_MASTER_KEY 或 RUNNER_AUTH_TOKEN。
DATABASE_URL=mysql://ob_public_ro:change-me@127.0.0.1:3306/officialbench
```

### 4.2 `apps/op/.env.example`（OP 管理台 + Runner 控制面 API）

```dotenv
# OfficialBench OP 管理台与控制面（apps/op）
# MySQL 8 读写账号（仅部署在受保护的机器 B）
DATABASE_URL=mysql://ob_op_rw:change-me@127.0.0.1:3306/officialbench

# 密钥加密存储（生产与本地测试统一使用 mysql）
SECRET_BACKEND=mysql
# Base64 编码的 32 字节 AES-256-GCM 主密钥（切勿提交真实值或写入数据库）
SECRET_MASTER_KEY=<base64-encoded-32-byte-aes-256-gcm-key>
SECRET_MASTER_KEY_VERSION=v1
# 密钥轮换期间临时配置旧版本密钥，轮换完成后移除
# SECRET_MASTER_KEY_PREVIOUS=
# SECRET_MASTER_KEY_PREVIOUS_VERSION=

# Runner 调用 /api/runner/* 所需的 Bearer 鉴权令牌（需与 apps/worker 的 runner 保持一致）
RUNNER_AUTH_TOKEN=local-dev-runner-token

# 当前测点地域标识（供 OP 手动复测与快照预览/发布使用）

# C 端公开站地址（用于 OP 顶部栏与登录页「返回公开评测站」链接）
NEXT_PUBLIC_WEB_URL=http://localhost:3000

# 仅本地非 HTTPS 调试登录 Cookie 时设为 1；生产环境必须保持关闭或删除
# OP_COOKIE_INSECURE=0
```

### 4.3 `apps/worker/.env.example`（调度控制 + 探针执行）

```dotenv
# OfficialBench 后台 Worker（apps/worker）
# 起步 2 台机器部署时，control 与 runner 同在机器 B 运行，共用此配置；
# 未来将 runner 独立迁到机器 C 时，机器 C 仅需配置下方 [Runner] 段，无需 DATABASE_URL。

# ==================== [Control 进程: start:control / start:external-sync] ====================
DATABASE_URL=mysql://ob_op_rw:change-me@127.0.0.1:3306/officialbench
# 开启外部官直基线自动同步（1 开启 / 0 关闭）
EXTERNAL_SYNC_ENABLED=1
# 可选：官直外部数据源抓取超时（毫秒，默认 15000）
# EXTERNAL_SYNC_HTTP_TIMEOUT_MS=15000
# 可选：逗号分隔，仅调度指定场景（留空调度全部场景）
# CONTROL_SCENARIOS=

# ==================== [Runner 进程: start:runner] ====================
# 指向 apps/op 地址；同机跑用 127.0.0.1，跨机（机器 C）务必走 HTTPS 或 Tailscale/VPC 内网
CONTROL_BASE_URL=http://127.0.0.1:3010
RUNNER_AUTH_TOKEN=local-dev-runner-token
RUNNER_ID=runner-1
RUNNER_POLL_MS=5000

# 可选调试项（生产勿开）
# CACHE_WARM_DELAY_MS=
# ALLOW_MOCK_UPSTREAM=0
```

---

## 5. 部署架构（2 台机起步 → 平滑演进 3 台机）

### 5.1 起步：2 台机器

- **机器 A（公网展示机）**：
  - 仅部署 `apps/web`（Next.js + Nginx/CDN 对外暴露 80/443）。
  - 通过 VPC 内网或 Tailscale 连机器 B 的 MySQL 只读账号（仅授 `snapshots`、`snapshot_head` 的 `SELECT` 权限）。
- **机器 B（控制 + 数据库 + 起步探针）**：
  - 运行 `MySQL 8`、`apps/op`（`:3010`）、`apps/worker` 的 `start:control` 进程、`apps/worker` 的 `start:runner` 进程。
  - 探针走 `CONTROL_BASE_URL=http://127.0.0.1:3010` 调本机控制面，不对外暴露 `/api/runner/*`。
  - 公网入站端口全部关闭或严格限制，管理台访问与跨机连接优先通过 **VPC 内网 / Tailscale**（避免家庭宽带动态 IP 频繁改白名单）。

### 5.2 未来演进：探针迁至独立机器 C（零代码改动）

1. 停掉机器 B 上的 `start:runner` 进程（`start:control` 保留在机器 B）。
2. 打通机器 C → 机器 B 的加密内网（VPC / Tailscale）或给机器 B 的 `/api/runner/*` 配 HTTPS + IP 白名单。
3. 在机器 C 部署 `apps/worker`，仅配置 `[Runner]` 段环境变量并启动 `start:runner`（零 DB 凭证、零主密钥）。
4. 扩展到纽约时，按 [探针部署说明](../README.md#探针部署与数据源) 配置独立令牌，并在控制进程启用纽约队列。

---

## 6. 迁移执行与验收清单

1. **搭建 Workspace 骨架**：配置 `pnpm-workspace.yaml`、根 `package.json`、`tsconfig.base.json`，建立 `packages/{contracts,ui,core}` 并分离 `@ob/core/public-read` 与 `@ob/core/control`。
2. **迁出 `apps/web`**：迁入 C 端路由、组件、`public/`、`/api/public/snapshot` 与 `apps/web/.env.example`，验证 `pnpm --filter @ob/web typecheck && pnpm --filter @ob/web build`。
3. **迁出 `apps/op`**：迁入 OP 路由、组件、`/api/op/*`、`/api/runner/*`、`NEXT_PUBLIC_WEB_URL` 适配与 `apps/op/.env.example`，验证 `pnpm --filter @ob/op typecheck && pnpm --filter @ob/op build`。
4. **迁出 `apps/worker` 并更新 `scripts/*`**：迁入 `control.ts`、`external-sync.ts`、`runner/*` 与 `apps/worker/.env.example`，更新 `scripts/` 与 `tests/` 引用，验证 `pnpm -r typecheck`。
5. **联调与清理**：同时启动 `apps/web` 与 `apps/op`，验证首页 `/`、`/api/public/snapshot`、`/op/login`、`/api/runner/lease` 及 `control --once` 正常，移除旧 `src/` 目录。
