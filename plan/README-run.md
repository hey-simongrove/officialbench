# OfficialBench 一期本地运行与验收指南（MySQL 8）

本文档说明使用本地 MySQL 8 加密存储（AES-256-GCM 密文落库、`SECRET_BACKEND=mysql`）与可控假上游的本地运行和验收配置，禁止接入真实付费 API 或在仓库写入真实密钥。

## 1. 环境准备

使用项目指定的 Node 26.13.1（`mise`）并准备本地 MySQL 8（InnoDB、utf8mb4、严格 SQL 模式，建议开启 `log_bin` 以支持时间点恢复）。参考各应用的 `.env.example` 配置 `.env.local` 或直接使用已有的 `.env.test`（两者均已 gitignore）：

```bash
cp .env.test .env.local
```

常用环境变量说明（示例占位值，切勿提交真实密钥）：

- `DATABASE_URL`：MySQL 8 连接串（`mysql://<user>:<pass>@127.0.0.1:3306/officialbench_test`）
- `SECRET_BACKEND=mysql`：本地、测试及生产均采用 MySQL 密文存储；生产使用腾讯云 MySQL 8 `officialbench`，验收使用独立测试库。
- `SECRET_MASTER_KEY`：部署侧注入的 Base64 编码 32 字节 AES-256-GCM 主密钥，切勿提交或写入数据库；测试使用独立测试密钥。
- `SECRET_MASTER_KEY_VERSION`：当前主密钥版本。轮换期间旧版本密钥由部署侧安全提供，按服务端方案重加密并校验后撤除。
- `PROBE_REGIONS`：控制进程启用的探针地区，默认 `cn-guangzhou`。
- `RUNNER_AUTH_TOKEN`：Runner 工作负载鉴权令牌（本地默认 `local-dev-runner-token`）
- `ALLOW_MOCK_UPSTREAM=1`：仅本地假上游验收时开启，允许 `http://127.0.0.1:<port>`；默认关闭，生产强制公网 HTTPS + 原厂域名白名单

> 说明：OP 管理员登录已改为查 MySQL 8 `op_admins` 表，原 `OP_OWNER_USERNAME`、`OP_BOOTSTRAP_PASSWORD`、`OP_OWNER_PASSWORD_HASH` 环境变量已移除。

## 2. 初始化数据库与创建管理员

```bash
mysql -u root -p -e "CREATE DATABASE officialbench_test"
mysql -u root -p officialbench_test < db/schema.sql
set -a && source .env.test && set +a

# 交互式创建或更新首个 OP 管理员（密码不回显，且绝不写入仓库文件）
mise x node@26.13.1 -- pnpm exec tsx scripts/create-admin.ts

# 或通过 CLI 参数指定（仅用于临时非交互脚本，注意避免写入 shell 历史或文件）
mise x node@26.13.1 -- pnpm exec tsx scripts/create-admin.ts --username owner --password '<your-password>'
```

初始化会创建 InnoDB / utf8mb4 表，并给广州、纽约各建一条空快照指针。站点和管理员在启动前按需配置。

## 3. 启动服务（开发 / 预览）

```bash
# 1. 启动 Next.js（使用未占用的端口，例如 3010）
mise x node@26.13.1 -- pnpm dev:op

# 2. 控制进程（排期 + 租约回收 + 发布快照）
set -a && source .env.test && set +a
mise x node@26.13.1 -- pnpm --filter @ob/worker start:control --once --publish

# 3. Runner 进程（通过 HTTP 领租约并执行双路探针）
CONTROL_BASE_URL=http://127.0.0.1:3010 \
RUNNER_AUTH_TOKEN=local-dev-runner-token \
mise x node@26.13.1 -- pnpm --filter @ob/worker start:runner --once
```

管理后台入口：`http://127.0.0.1:3010/op/login`
公开快照接口：`GET http://127.0.0.1:3000/api/public/snapshot`

## 4. 自动化 E2E 验收与构建检查

```bash
# 运行完整 MySQL 8 E2E 验收（含 op_admins 空表拒登/有效登录/禁用拒登、InnoDB/utf8mb4 emoji、并发 SKIP LOCKED 租约、并发发布指针、空库零调用、非 seed 新 slug、官直失败保留中转、复核幂等、十类用例 35/37 对计数、mysqldump 备份）
set -a && source .env.test && set +a
ALLOW_MOCK_UPSTREAM=1 mise x node@26.13.1 -- pnpm exec tsx scripts/e2e-verify.ts

# 类型检查与生产构建
mise x node@26.13.1 -- pnpm typecheck
mise x node@26.13.1 -- pnpm build
```

## 5. MySQL 8 全量备份与时间点恢复演练口径

生产与隔离演练采用 `mysqldump --single-transaction --source-data=2`（配合覆盖恢复窗口的 binary log），恢复至独立 MySQL 8 实例（关闭控制进程与 runner）后，核对 `probe_tasks`、`probe_runs`、`reviews`、`snapshot_head` 与 `snapshots` 一致性。
