-- OfficialBench MySQL 8 Schema (InnoDB, utf8mb4, UTC DATETIME(6))

CREATE TABLE op_admins (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  username VARCHAR(128) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  disabled TINYINT(1) NOT NULL DEFAULT 0,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_op_admins_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE op_sessions (
  token_hash BINARY(32) PRIMARY KEY,
  expires_at DATETIME(6) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE stations (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  slug VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  name VARCHAR(255) NOT NULL,
  website_url VARCHAR(512) NULL,
  pricing_url VARCHAR(512) NULL,
  channel_type VARCHAR(32) NOT NULL,
  channel_label VARCHAR(128) NULL,
  summary TEXT NULL,
  highlights JSON NOT NULL,
  source_kind VARCHAR(16) NOT NULL,
  price_currency VARCHAR(8) NOT NULL DEFAULT 'USD',
  api_base_urls JSON NULL,
  api_routes JSON NULL,
  api_keys JSON NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  pin_order INT UNSIGNED NULL DEFAULT NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  UNIQUE KEY uq_stations_slug (slug),
  CONSTRAINT chk_stations_channel CHECK (channel_type IN ('pure-official', 'hybrid', 'reverse-pool')),
  CONSTRAINT chk_stations_source CHECK (source_kind IN ('station', 'editor', 'official')),
  CONSTRAINT chk_stations_price_currency CHECK (price_currency IN ('USD', 'CNY'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE models (
  id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  api_model VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  short_name VARCHAR(128) NOT NULL,
  vendor VARCHAR(64) NOT NULL,
  official_version VARCHAR(128) NULL,
  official_sources JSON NOT NULL,
  probe_enabled TINYINT(1) NOT NULL DEFAULT 0,
  home_visible TINYINT(1) NOT NULL DEFAULT 0,
  display_order INT UNSIGNED NOT NULL DEFAULT 100,
  external_source_keys JSON NULL,
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  KEY idx_models_probe_id (probe_enabled, id),
  KEY idx_models_home_order_id (home_visible, display_order, id),
  CONSTRAINT chk_models_probe_enabled CHECK (probe_enabled IN (0, 1)),
  CONSTRAINT chk_models_home_visible CHECK (home_visible IN (0, 1))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE station_models (
  station_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  protocols JSON NOT NULL,
  relay_secret_ref VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NULL,
  input_price DECIMAL(12,4) NULL,
  output_price DECIMAL(12,4) NULL,
  cache_input_price DECIMAL(12,4) NULL,
  enabled TINYINT(1) NOT NULL DEFAULT 0,
  config_version INT UNSIGNED NOT NULL DEFAULT 1,
  PRIMARY KEY (station_id, model_id),
  CONSTRAINT fk_sm_station FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE CASCADE,
  CONSTRAINT fk_sm_model FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE encrypted_credentials (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  station_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  ciphertext BLOB NOT NULL,
  nonce BINARY(12) NOT NULL,
  auth_tag BINARY(16) NOT NULL,
  key_version VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  created_at DATETIME(6) NOT NULL,
  KEY idx_ec_station_model (station_id, model_id),
  CONSTRAINT fk_ec_station FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE probe_tasks (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  slot_key VARCHAR(512) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  station_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  scenario VARCHAR(32) NOT NULL,
  source VARCHAR(16) NOT NULL,
  parent_task_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  due_at DATETIME(6) NOT NULL,
  region ENUM('cn-guangzhou', 'us-new-york') CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  method_version VARCHAR(64) NOT NULL,
  config_version INT UNSIGNED NOT NULL,
  config JSON NOT NULL,
  case_seed VARCHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL,
  lease_owner VARCHAR(128) NULL,
  lease_epoch INT UNSIGNED NOT NULL DEFAULT 0,
  lease_until DATETIME(6) NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_probe_tasks_slot_key (slot_key),
  KEY idx_probe_tasks_state_due_id (state, due_at, id),
  KEY idx_probe_tasks_region_state_due (region, state, due_at, id),
  KEY idx_probe_tasks_region_due (region, due_at),
  KEY idx_probe_tasks_station_model_due (station_id, model_id, due_at),
  CONSTRAINT fk_pt_station FOREIGN KEY (station_id) REFERENCES stations(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pt_model FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE RESTRICT,
  CONSTRAINT fk_pt_parent FOREIGN KEY (parent_task_id) REFERENCES probe_tasks(id) ON DELETE SET NULL,
  CONSTRAINT chk_pt_scenario CHECK (
    scenario IN (
      'heartbeat',
      'stream',
      'code',
      'reasoning',
      'instructions',
      'native',
      'tools',
      'structured',
      'cache',
      'thinking'
    )
  ),
  CONSTRAINT chk_pt_source CHECK (source IN ('scheduled', 'manual')),
  CONSTRAINT chk_pt_state CHECK (state IN ('queued', 'leased', 'running', 'done', 'incomplete'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE probe_runs (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  task_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  step INT UNSIGNED NOT NULL,
  state VARCHAR(16) NOT NULL,
  started_at DATETIME(6) NULL,
  finished_at DATETIME(6) NULL,
  outcome VARCHAR(32) NULL,
  http_code SMALLINT UNSIGNED NULL,
  timings JSON NULL,
  `usage` JSON NULL,
  checks JSON NULL,
  evidence JSON NULL,
  UNIQUE KEY uq_probe_runs_task_step (task_id, step),
  CONSTRAINT fk_pr_task FOREIGN KEY (task_id) REFERENCES probe_tasks(id) ON DELETE CASCADE,
  CONSTRAINT chk_pr_state CHECK (state IN ('started', 'finished', 'unknown', 'skipped')),
  CONSTRAINT chk_pr_outcome CHECK (
    outcome IS NULL OR outcome IN (
      'ok',
      'rate_limit',
      'upstream_error',
      'protocol_error',
      'truncated',
      'timeout',
      'network_error',
      'invalid_probe'
    )
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE reviews (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  original_task_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  retest_task_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  reason TEXT NOT NULL,
  state VARCHAR(16) NOT NULL DEFAULT 'open',
  note TEXT NULL,
  updated_at DATETIME(6) NOT NULL,
  KEY idx_reviews_original_task (original_task_id),
  CONSTRAINT fk_rev_orig FOREIGN KEY (original_task_id) REFERENCES probe_tasks(id) ON DELETE CASCADE,
  CONSTRAINT fk_rev_retest FOREIGN KEY (retest_task_id) REFERENCES probe_tasks(id) ON DELETE SET NULL,
  CONSTRAINT chk_rev_state CHECK (state IN ('open', 'confirmed', 'closed'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE snapshots (
  id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  region ENUM('cn-guangzhou', 'us-new-york') CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  cutoff_at DATETIME(6) NOT NULL,
  method_version VARCHAR(64) NOT NULL,
  state VARCHAR(16) NOT NULL,
  payload JSON NOT NULL,
  published_at DATETIME(6) NULL,
  UNIQUE KEY uq_snapshots_region_id (region, id),
  KEY idx_snapshots_state_pub (state, published_at),
  KEY idx_snapshots_state_cutoff (state, cutoff_at, id),
  KEY idx_snapshots_region_cutoff (region, cutoff_at),
  CONSTRAINT chk_snapshots_state CHECK (state IN ('preview', 'published'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE snapshot_head (
  region ENUM('cn-guangzhou', 'us-new-york') CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  snapshot_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  CONSTRAINT fk_snapshot_head_snap FOREIGN KEY (region, snapshot_id)
    REFERENCES snapshots(region, id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

INSERT INTO snapshot_head (region, snapshot_id) VALUES ('cn-guangzhou', NULL), ('us-new-york', NULL);

CREATE TABLE external_official_snapshots (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  subject_key VARCHAR(160) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT '',
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  upstream_model_key VARCHAR(255) NOT NULL,
  upstream_provider VARCHAR(128) NOT NULL,
  collected_at DATETIME(6) NOT NULL,
  source_at DATETIME(6) NULL,
  window_label VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  metrics JSON NOT NULL,
  raw_payload JSON NOT NULL,
  UNIQUE KEY uq_ext_snap_subject (subject_key, source, window_label, collected_at),
  KEY idx_ext_snap_model (model_id),
  KEY idx_ext_snap_collected (collected_at, id),
  CONSTRAINT fk_ext_snap_model FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE RESTRICT,
  CONSTRAINT chk_ext_snap_subject CHECK (
    (source = 'llmstatus' AND model_id IS NULL AND subject_key LIKE 'vendor:%')
    OR (source <> 'llmstatus' AND model_id IS NOT NULL AND subject_key LIKE 'model:%')
  )
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE external_official_pricing (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  upstream_model_key VARCHAR(255) NOT NULL,
  effective_date DATE NOT NULL,
  checked_at DATETIME(6) NOT NULL,
  input_usd_per_1m DECIMAL(18,8) NULL,
  output_usd_per_1m DECIMAL(18,8) NULL,
  cache_read_usd_per_1m DECIMAL(18,8) NULL,
  cache_write_usd_per_1m DECIMAL(18,8) NULL,
  context_window INT UNSIGNED NULL,
  max_output_tokens INT UNSIGNED NULL,
  UNIQUE KEY uq_ext_price_model_source_date (model_id, source, effective_date),
  KEY idx_ext_price_checked (checked_at, id),
  CONSTRAINT fk_ext_price_model FOREIGN KEY (model_id) REFERENCES models(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE external_sync_runs (
  id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  job_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  slot_start DATETIME(6) NOT NULL,
  status VARCHAR(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 1,
  last_attempt_at DATETIME(6) NOT NULL,
  last_success_at DATETIME(6) NULL,
  records_written INT UNSIGNED NOT NULL DEFAULT 0,
  warnings JSON NULL,
  error_message TEXT NULL,
  UNIQUE KEY uq_ext_sync_slot (source, job_type, slot_start),
  KEY idx_ext_sync_last_attempt (last_attempt_at, id),
  CONSTRAINT chk_ext_sync_status CHECK (status IN ('ok', 'partial', 'error'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- Store multi-lab benchmark & pricing peers synced from OpenRouter catalog
-- so web model detail & comparison pages read strictly from MySQL.

CREATE TABLE external_benchmark_peers (
  upstream_model_key VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  source VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'openrouter',
  lab VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  display_name VARCHAR(255) NOT NULL,
  input_usd_per_1m DECIMAL(18,8) NULL,
  output_usd_per_1m DECIMAL(18,8) NULL,
  blended_usd_per_1m DECIMAL(18,8) NULL,
  artificial_analysis JSON NOT NULL,
  collected_at DATETIME(6) NOT NULL,
  KEY idx_ext_peers_collected (collected_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
-- Model Degradation Monitor (BenchGecko + Official Statuspage)
-- Lean schema: only stores models with probe_enabled = 1 and essential fields.

CREATE TABLE model_drift_snapshots (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  drift_score DECIMAL(5,2) NULL,
  bench_avg_score DECIMAL(5,2) NULL,
  bench_rank INT NULL,
  drift_status VARCHAR(24) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'untracked',
  flipped_answers INT NULL,
  refusals INT NULL,
  run_date DATE NOT NULL,
  as_of DATE NOT NULL,
  content_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  collected_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_drift_model_hash (model_id, content_hash),
  KEY idx_drift_model_date (model_id, run_date DESC, id DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE model_degradation_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  event_key VARCHAR(191) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_type VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  model_id VARCHAR(128) CHARACTER SET ascii COLLATE ascii_bin NULL,
  vendor VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  title VARCHAR(255) NOT NULL,
  summary VARCHAR(512) NOT NULL,
  source_url VARCHAR(512) NULL,
  drift_score DECIMAL(5,2) NULL,
  baseline_score DECIMAL(5,2) NULL,
  drop_points DECIMAL(5,2) NULL,
  drop_pct DECIMAL(6,2) NULL,
  statuspage_indicator VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NULL,
  statuspage_summary VARCHAR(255) NULL,
  detected_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_degrad_event_key (event_key),
  KEY idx_degrad_detected (detected_at DESC),
  KEY idx_degrad_model (model_id, detected_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE vendor_statuspage_snapshots (
  vendor VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  indicator VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL DEFAULT 'none',
  unresolved_count INT NOT NULL DEFAULT 0,
  summary VARCHAR(255) NOT NULL DEFAULT '',
  updated_at DATETIME(6) NULL,
  checked_at DATETIME(6) NOT NULL,
  api_scope JSON NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
CREATE TABLE station_submissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  credential CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  site_name VARCHAR(160) NOT NULL,
  website_url VARCHAR(512) NOT NULL,
  api_types JSON NOT NULL,
  groups_json JSON NULL,
  description VARCHAR(500) NULL,
  payment_methods JSON NULL,
  refund_policy VARCHAR(32) NULL,
  invoice_policy VARCHAR(32) NULL,
  payment_note VARCHAR(300) NULL,
  email VARCHAR(254) NOT NULL,
  qq VARCHAR(32) NULL,
  extra_info VARCHAR(1000) NULL,
  status VARCHAR(32) NOT NULL DEFAULT 'pending',
  admin_note VARCHAR(1000) NULL,
  created_at DATETIME(6) NOT NULL,
  updated_at DATETIME(6) NOT NULL,
  expires_at DATETIME(6) NOT NULL,
  UNIQUE KEY uk_station_submission_credential (credential),
  KEY idx_station_submission_status_created (status, created_at DESC)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
CREATE TABLE station_submission_rate_limits (
  ip_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL PRIMARY KEY,
  quota_date DATE NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  KEY idx_submission_rate_date (quota_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
