import {
  createHttpControlClient,
  executeLeasedTask,
} from "./execute";

async function main() {
  const once = process.argv.includes("--once");
  const controlUrl = process.env.CONTROL_BASE_URL || "http://127.0.0.1:3010";
  if (process.env.NODE_ENV === "production" && !process.env.RUNNER_AUTH_TOKEN) {
    throw new Error("RUNNER_AUTH_TOKEN is required");
  }
  const token = process.env.RUNNER_AUTH_TOKEN || "local-dev-runner-token";
  const runnerId = process.env.RUNNER_ID || `runner-${process.pid}`;
  const pollMs = Number(process.env.RUNNER_POLL_MS || "5000");

  const client = createHttpControlClient(controlUrl, token, runnerId);

  let running = true;
  process.on("SIGINT", () => {
    running = false;
  });
  process.on("SIGTERM", () => {
    running = false;
  });

  while (running) {
    try {
      const lease = await client.lease();
      if (!lease) {
        if (once) break;
        await new Promise((r) => setTimeout(r, pollMs));
        continue;
      }
      console.log(
        `[runner:${runnerId}] executing task=${lease.taskId} scenario=${lease.scenario} source=${lease.source}`
      );
      await executeLeasedTask(client, lease);
    } catch (err) {
      console.error(`[runner:${runnerId}] error:`, err instanceof Error ? err.message : "unknown");
      if (once) process.exit(1);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }
}

main();
