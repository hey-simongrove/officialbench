# C 端 MySQL 运维说明

C 端只使用一个专用账号 `ob_web` 和一个 [mysql2 连接池](../packages/core/src/db.ts)。[列级授权 SQL](web-grants.sql) 与 [项目方案副本](../plan/web-grants.sql) 内容相同。生产库名为 `officialbench`。全新实例使用 [schema.sql](schema.sql) 建表，已有数据库只执行经过审核的增量迁移。

## 权限清单

| 表 | 权限 | 用途 |
| --- | --- | --- |
| snapshots、snapshot_head | SELECT | [当前与历史快照](../packages/core/src/public-snapshot.ts) |
| models、external_official_snapshots、external_benchmark_peers | SELECT | [模型资料及对比](../packages/core/src/external-baseline/query.ts) |
| vendor_statuspage_snapshots、model_drift_snapshots、model_degradation_events | SELECT | [降级监控、历史和事件](../packages/core/src/degradation/service.ts) |
| station_submissions | 按列 SELECT、INSERT | [入驻和进度查询](../packages/core/src/submission-db.ts)，联系方式只写，审核状态只读 |
| station_submission_rate_limits | 按列 SELECT、INSERT、UPDATE | 记录上海自然日每 IP 成功次数，默认 5 次，限额内使用行锁和事务 |

无 DELETE、DDL、转授权、OP 管理、凭证和探针明细权限。一个 Web 进程最多 10 个连接，蓝绿同时运行最多 20 个，另计 OP 和 Worker。共用账号意味着查询漏洞也可能影响提交数据，数据库账号无法隔离同一进程中的模块。列授权不限制行，快照表含预览记录，应用只公开 published。严格隔离预览数据时需要数据库视图和配套查询变更。

## 首次配置与轮换

1. 管理员核实目标实例、库名、VPS 实际出口地址。保留 OP 和 Worker 的必要访问，限制数据库网络来源。不要向 VPS 分发管理账号。先创建仅允许指定出口、要求 `REQUIRE SSL` 的全新账号，密码由密码管理工具生成。GRANT 是增量操作，不能用来收回已有账号的高权限。
2. 将 SQL 里的 `VPS_EGRESS_IP` 换成实际来源，核实库名再执行。示例使用已安全配置的管理员登录路径。执行前验证 IP，输出不要入库。

   ```sh
   sed "s/VPS_EGRESS_IP/${VPS_EGRESS_IP:?}/g" db/web-grants.sql | mysql --login-path=ob-admin
   cmp db/web-grants.sql plan/web-grants.sql
   ```

3. 仅在 VPS 的 `/etc/officialbench/web.env` 配置运行期 `DATABASE_URL` 和 `DATABASE_CA_PATH=/etc/officialbench/mysql-ca.pem`。密码按 URL 规则编码。env 归 root，模式 0600，CA 公共证书供应用读取。避免把连接串传给 CI、日志、命令行参数或仓库。无需 `SUBMISSION_DATABASE_URL`。
4. 当前腾讯云实例证书由实例自签 CA 签发，主机名不匹配。首发从两个网络核对同一 CA 指纹后固定 CA，启用证书链校验，未启用主机名验证。更换证书时先从可信管理通道核实新 CA，禁止跳过验证。具备匹配域名的证书后可启用 mysql2 的 verifyIdentity。检查 `SHOW SESSION STATUS LIKE 'Ssl_cipher'`，确保会话已加密。
5. 切换账号先让候选槽使用新凭证，验证后再排空旧槽，确认无依赖后收回旧账号。回滚仅选择已迁移到单连接池且不在 Web 执行清理的版本。禁止通过临时开放管理员权限修复旧版本。

## 清理和验收

[Worker control](../apps/worker/src/control.ts) 在每日维护时清理上海日期早于 30 天前的限额记录。Worker 账号单独需要该表的 DELETE 和 quota_date 的 SELECT。只部署 Web 不会运行清理任务。申请审核由 OP 负责，Runner 不持有数据库连接。

CI 在临时 MySQL 8.4 上执行 [授权测试](../scripts/test-web-grants.ts)，验证前五次成功、第六次受限、进度查询及七项越权拒绝。只在测试库运行写入测试。生产先核对 SHOW GRANTS，再用快照和监控读接口、随机无效查询凭证验证。新库的 snapshot_head 允许为空，详见[首发流程](../plan/web-deployment.md)。

参考 [MySQL 列权限](https://dev.mysql.com/doc/refman/8.4/en/grant.html) 和 [腾讯云 MySQL SSL](https://cloud.tencent.cn/document/product/236/76511)。

## API 公告范围升级

已有实例先执行 [增量迁移](migrate-api-scope.sql)，将模板来源替换为已有 Web 账号的来源。新库使用 schema.sql 和完整列授权。Web 仅增加读取厂商状态表的 checked_at 与 api_scope，后者保存脱敏的组件公告和匹配模型 ID。旧行没有范围信息，读取时跳过。先升级读取端再发布 Sync，回退应用时保留新增可空列。
