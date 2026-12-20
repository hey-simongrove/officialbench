-- OfficialBench C 端 MySQL 8 列级授权模板。与 db/web-database.md 配套。
-- 仅在提交改用共享连接池、过期限额清理迁至 Worker 后启用。
-- DBA 先创建全新、无额外角色、REQUIRE SSL 的 ob_web 账号。
-- VPS_EGRESS_IP 替换为 MySQL 看到的实际来源，按需替换库名。
-- GRANT 只增加权限。此模板不创建用户、不保存密码、不回收既有权限。
GRANT SELECT (id, region, state, published_at, payload)
  ON officialbench.snapshots TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (region, snapshot_id)
  ON officialbench.snapshot_head TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (id, display_name, short_name, vendor, home_visible, display_order,
              probe_enabled, external_source_keys)
  ON officialbench.models TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (id, subject_key, model_id, source, upstream_model_key, upstream_provider,
              collected_at, source_at, window_label, metrics, raw_payload)
  ON officialbench.external_official_snapshots TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (upstream_model_key, lab, display_name, input_usd_per_1m, output_usd_per_1m,
              blended_usd_per_1m, artificial_analysis, collected_at, source)
  ON officialbench.external_benchmark_peers TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (vendor, indicator, unresolved_count, summary, updated_at, checked_at, api_scope)
  ON officialbench.vendor_statuspage_snapshots TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (id, model_id, drift_score, bench_avg_score, bench_rank, drift_status,
              flipped_answers, refusals, run_date, as_of, collected_at)
  ON officialbench.model_drift_snapshots TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (id, event_key, event_type, model_id, vendor, title, summary, source_url,
              drift_score, baseline_score, drop_points, drop_pct, statuspage_indicator,
              statuspage_summary, detected_at)
  ON officialbench.model_degradation_events TO 'ob_web'@'VPS_EGRESS_IP';

GRANT SELECT (credential, site_name, status, admin_note, created_at, updated_at, expires_at),
      INSERT (credential, site_name, website_url, api_types, groups_json, description,
              payment_methods, refund_policy, invoice_policy, payment_note, email, qq,
              extra_info, created_at, updated_at, expires_at)
  ON officialbench.station_submissions TO 'ob_web'@'VPS_EGRESS_IP';
GRANT SELECT (ip_hash, quota_date, attempts), INSERT (ip_hash, quota_date, attempts),
      UPDATE (quota_date, attempts)
  ON officialbench.station_submission_rate_limits TO 'ob_web'@'VPS_EGRESS_IP';

SHOW GRANTS FOR 'ob_web'@'VPS_EGRESS_IP';
