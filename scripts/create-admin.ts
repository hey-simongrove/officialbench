import readline from "node:readline";
import { upsertOpAdmin } from "@ob/core/auth";
import { closePool } from "@ob/core/db";

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  const prefix = `${flag}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : undefined;
}

function promptLine(question: string, hidden = false): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!hidden || !process.stdin.isTTY) {
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      rl.question(question, (ans) => {
        rl.close();
        resolve(ans);
      });
      return;
    }

    process.stdout.write(question);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");

    let value = "";
    const onData = (ch: string) => {
      if (ch === "\u0003") {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        reject(new Error("Aborted"));
        return;
      }
      if (ch === "\r" || ch === "\n") {
        stdin.setRawMode(Boolean(wasRaw));
        stdin.pause();
        stdin.removeListener("data", onData);
        process.stdout.write("\n");
        resolve(value);
        return;
      }
      if (ch === "\u007f" || ch === "\b") {
        value = value.slice(0, -1);
        return;
      }
      value += ch;
    };
    stdin.on("data", onData);
  });
}

function readNonTtyLines(): Promise<string[]> {
  return new Promise((resolve) => {
    const chunks: string[] = [];
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => chunks.push(String(chunk)));
    process.stdin.on("end", () => {
      resolve(
        chunks
          .join("")
          .split(/\r?\n/)
          .map((l) => l.trim())
      );
    });
  });
}

async function main() {
  let username = getArgValue("--username")?.trim();
  let password = getArgValue("--password");
  const disabled = process.argv.includes("--disabled");

  if ((!username || !password) && !process.stdin.isTTY) {
    const lines = await readNonTtyLines();
    let idx = 0;
    if (!username) username = lines[idx++] ?? "";
    if (!password) password = lines[idx++] ?? "";
  } else {
    if (!username) {
      username = (await promptLine("OP 管理员用户名: ")).trim();
    }
    if (!password) {
      password = await promptLine("OP 管理员密码（至少 8 位，不回显）: ", true);
    }
  }

  const res = await upsertOpAdmin({ username, password, disabled });
  console.log(
    `${res.created ? "Created" : "Updated"} OP admin: ${res.username} (id=${res.id})`
  );
}

main()
  .then(async () => {
    await closePool();
  })
  .catch(async (err) => {
    console.error("create-admin failed:", err instanceof Error ? err.message : err);
    await closePool();
    process.exit(1);
  });
