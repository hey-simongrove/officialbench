-- Existing deployments only. Substitute the existing ob_web host before execution.
ALTER TABLE officialbench.vendor_statuspage_snapshots ADD COLUMN api_scope JSON NULL, ALGORITHM=INSTANT;
GRANT SELECT (checked_at, api_scope) ON officialbench.vendor_statuspage_snapshots TO 'ob_web'@'VPS_EGRESS_IP';
