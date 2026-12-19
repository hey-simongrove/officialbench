# 站长入驻部署

[空库结构](../db/schema.sql) 会创建申请表 `station_submissions` 和限流表 `station_submission_rate_limits`。C 端默认按上海时区自然日，对每个 IP 限制 5 次成功提交，可用 `SUBMISSION_DAILY_LIMIT` 调整。系统只存带密钥的 IP 摘要，不保存原始 IP。

生产环境 C 端配置 Cloudflare Turnstile 的 `NEXT_PUBLIC_TURNSTILE_SITE_KEY` 与 `TURNSTILE_SECRET_KEY`。两个 key 需对应 C 端公开域名，生产环境拒绝使用 Cloudflare 测试 key。

C 端使用单一 `DATABASE_URL`，通过 `ob_web` 连接池提交和查询进度。[列级权限](../db/web-grants.sql) 禁止 Web 读取 email、qq、更新审核结果或删除记录。上海日期超过 30 天的限额记录由 Worker control 在每日维护时删除。详见[数据库说明](../db/web-database.md)。

公网访问只信任 Cloudflare 回源网段，由 Nginx 重写客户端 IP 请求头。OP 使用独立账号维护审核状态和说明，管理凭证不进入 Web 环境。
