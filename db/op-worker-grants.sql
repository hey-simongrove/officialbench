-- 仅适用于新建、按来源限定且 REQUIRE SSL 的运行账号。先替换 VPS_EGRESS_IP。
-- 每组仅授权应用现有的查询和写入。初始化管理员另用 DBA 通道。

GRANT SELECT ON officialbench.op_admins TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.external_official_snapshots TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.external_official_pricing TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.external_sync_runs TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.external_benchmark_peers TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.model_drift_snapshots TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.model_degradation_events TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.vendor_statuspage_snapshots TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, DELETE ON officialbench.op_sessions TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.stations TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.models TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.station_models TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.encrypted_credentials TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.probe_tasks TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.probe_runs TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.reviews TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.snapshots TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, UPDATE ON officialbench.snapshot_head TO 'ob_op'@'VPS_EGRESS_IP';
GRANT SELECT, UPDATE ON officialbench.station_submissions TO 'ob_op'@'VPS_EGRESS_IP';

GRANT SELECT ON officialbench.stations TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.models TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.station_models TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.reviews TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.external_benchmark_peers TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.model_drift_snapshots TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.model_degradation_events TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.vendor_statuspage_snapshots TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.probe_tasks TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.probe_runs TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.snapshots TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, UPDATE ON officialbench.snapshot_head TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, DELETE ON officialbench.external_official_snapshots TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, DELETE ON officialbench.external_official_pricing TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, DELETE ON officialbench.external_sync_runs TO 'ob_control'@'VPS_EGRESS_IP';
GRANT SELECT, DELETE ON officialbench.station_submission_rate_limits TO 'ob_control'@'VPS_EGRESS_IP';

GRANT SELECT ON officialbench.models TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.probe_tasks TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT ON officialbench.probe_runs TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.external_official_snapshots TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.external_official_pricing TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.external_benchmark_peers TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE, DELETE ON officialbench.model_drift_snapshots TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.external_sync_runs TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT ON officialbench.model_degradation_events TO 'ob_sync'@'VPS_EGRESS_IP';
GRANT SELECT, INSERT, UPDATE ON officialbench.vendor_statuspage_snapshots TO 'ob_sync'@'VPS_EGRESS_IP';
