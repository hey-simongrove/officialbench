// Only run against the disposable CI MySQL service.
import { getDegradationModelsOverview } from "@ob/core/degradation";
import assert from "node:assert/strict";
import { closePool, getPool } from "@ob/core/db";
import { insertSubmission, lookupSubmission, parseSubmission } from "@ob/core/submission-db";
import { loadBenchmarkPeersFromDb, loadLatestModelProfilesFromDb } from "@ob/core/external-baseline/query";

async function main() {
  assert.equal(process.env.DATABASE_URL, "mysql://ob_web@127.0.0.1:3306/officialbench");
  await loadLatestModelProfilesFromDb(["demo"]);
  await loadBenchmarkPeersFromDb();
  await getDegradationModelsOverview();
  const input = parseSubmission({
    siteName: "demo", websiteUrl: "https://example.org", apiTypes: ["Gemini"],
    email: "demo@example.org", turnstileToken: "ci"
  });
  for (let i = 0; i < 6; i++) {
    const result = await insertSubmission(input, "a".repeat(64));
    assert.equal(result.limited, i === 5);
    if (!result.limited) assert.equal((await lookupSubmission(result.credential)).status, "pending");
  }
  for (const sql of [
    "SELECT email FROM station_submissions",
    "SELECT qq FROM station_submissions",
    "UPDATE station_submissions SET status='approved' WHERE 0",
    "DELETE FROM station_submission_rate_limits WHERE 0",
    "DELETE FROM station_submissions WHERE 0",
    "SELECT * FROM encrypted_credentials",
    "UPDATE snapshots SET state='preview' WHERE 0",
  ]) await assert.rejects(getPool().query(sql), (err: { errno: number }) => [1142, 1143].includes(err.errno));
}
main().finally(closePool);
