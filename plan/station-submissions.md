# 站长入驻部署

[空库结构](../db/schema.sql) 会创建申请表 `station_submissions` 和限流表 `station_submission_rate_limits`。C 端默认按上海时区自然日，对每个 IP 限制 5 次成功提交，可用 `SUBMISSION_DAILY_LIMIT` 调整。系统只存带密钥的 IP 摘要，不保存原始 IP。

生产环境 C 端配置 Cloudflare Turnstile 的 `NEXT_PUBLIC_TURNSTILE_SITE_KEY` 与 `TURNSTILE_SECRET_KEY`。两个 key 需对应 C 端公开域名，生产环境拒绝使用 Cloudflare 测试 key。

C 端数据库连接需配置 `SUBMISSION_DATABASE_URL`。建议使用独立 MySQL 用户，只授予入驻表读取和插入权限：

```sql
GRANT SELECT, INSERT ON officialbench.station_submissions TO 'ob_submission'@'应用服务器地址';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.station_submission_rate_limits TO 'ob_submission'@'应用服务器地址';
```

将示例中的 schema、用户名和来源地址替换为部署配置。应用应只允许可信的 Cloudflare 代理访问，并由代理覆盖客户端 IP 请求头。OP 继续使用已有的写账号管理状态与审核说明。不要把 OP 数据库密码放入浏览器或 C 端公开环境变量。

部署前确认 `DATABASE_URL` 与 `SUBMISSION_DATABASE_URL` 使用相同 schema。
