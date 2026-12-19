import type { RowDataPacket } from "mysql2/promise";
import { closePool, connExec, connRows, withTransaction } from "@ob/core/db";

interface InitialModelSpec {
  id: string;
  displayName: string;
  shortName: string;
  vendor: string;
  displayOrder: number;
  externalSourceKeys: {
    openrouter: string;
    litellm: string;
    llmstatus: "anthropic" | "openai" | "gemini";
  };
}

const INITIAL_MODELS: readonly InitialModelSpec[] = [
  {
    id: "claude-opus-5-5",
    displayName: "Claude Opus 5.5",
    shortName: "Opus 5.5",
    vendor: "Anthropic",
    displayOrder: 10,
    externalSourceKeys: {
      openrouter: "anthropic/claude-opus-5.5",
      litellm: "claude-opus-5-5",
      llmstatus: "anthropic",
    },
  },
  {
    id: "claude-fable-5-2",
    displayName: "Claude Fable 5.2",
    shortName: "Fable 5.2",
    vendor: "Anthropic",
    displayOrder: 20,
    externalSourceKeys: {
      openrouter: "anthropic/claude-fable-5.2",
      litellm: "claude-fable-5-2",
      llmstatus: "anthropic",
    },
  },
  {
    id: "gpt-6-2-sol",
    displayName: "GPT-6.2 Sol",
    shortName: "GPT-6.2 Sol",
    vendor: "OpenAI",
    displayOrder: 30,
    externalSourceKeys: {
      openrouter: "openai/gpt-6.2-sol",
      litellm: "gpt-6.2-sol",
      llmstatus: "openai",
    },
  },
  {
    id: "gpt-6-2-astra",
    displayName: "GPT-6.2 Astra",
    shortName: "GPT-6.2 Astra",
    vendor: "OpenAI",
    displayOrder: 40,
    externalSourceKeys: {
      openrouter: "openai/gpt-6.2-astra",
      litellm: "gpt-6.2-astra",
      llmstatus: "openai",
    },
  },
  {
    id: "gemini-4-neon",
    displayName: "Gemini 4 Neon",
    shortName: "Gemini 4",
    vendor: "Google",
    displayOrder: 50,
    externalSourceKeys: {
      openrouter: "google/gemini-4-neon",
      litellm: "gemini/gemini-4-neon",
      llmstatus: "gemini",
    },
  },
];

async function main() {
  const activateInitial = process.argv.includes("--activate-initial");
  const fillKeys = process.argv.includes("--fill-keys") || activateInitial;

  const result = await withTransaction(async (conn) => {
    let inserted = 0;
    let keysFilled = 0;
    let activated = 0;

    for (const spec of INITIAL_MODELS) {
      const existing = await connRows<
        RowDataPacket & {
          id: string;
          probe_enabled: number;
          home_visible: number;
          display_order: number;
          external_source_keys: unknown;
        }
      >(
        conn,
        `SELECT id, probe_enabled, home_visible, display_order, external_source_keys
         FROM models WHERE id = ? FOR UPDATE`,
        [spec.id]
      );

      if (existing.length === 0) {
        await connExec(
          conn,
          `INSERT INTO models (
             id, api_model, display_name, short_name, vendor, official_sources,
             probe_enabled, home_visible, display_order, external_source_keys, revision
           ) VALUES (?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, 1)`,
          [
            spec.id,
            spec.id,
            spec.displayName,
            spec.shortName,
            spec.vendor,
            activateInitial ? 1 : 0,
            activateInitial ? 1 : 0,
            spec.displayOrder,
            JSON.stringify(spec.externalSourceKeys),
          ]
        );
        inserted++;
        if (activateInitial) activated++;
        continue;
      }

      const row = existing[0];
      const sets: string[] = [];
      const params: unknown[] = [];

      if (fillKeys && row.external_source_keys === null) {
        sets.push("external_source_keys = ?");
        params.push(JSON.stringify(spec.externalSourceKeys));
        keysFilled++;
      }

      if (row.display_order === 100 && spec.displayOrder !== 100) {
        sets.push("display_order = ?");
        params.push(spec.displayOrder);
      }

      if (activateInitial && (Number(row.probe_enabled) !== 1 || Number(row.home_visible) !== 1)) {
        sets.push("probe_enabled = 1", "home_visible = 1");
        activated++;
      }

      if (sets.length > 0) {
        sets.push("revision = revision + 1");
        params.push(spec.id);
        await connExec(
          conn,
          `UPDATE models SET ${sets.join(", ")} WHERE id = ?`,
          params
        );
      }
    }

    return { inserted, keysFilled, activated };
  });

  console.log(
    `[init-guanzhi-models] inserted=${result.inserted} keysFilled=${result.keysFilled} activated=${result.activated} (activateInitial=${activateInitial})`
  );
}

main()
  .then(async () => {
    await closePool();
  })
  .catch(async (err) => {
    console.error("[init-guanzhi-models] failed:", err);
    await closePool();
    process.exit(1);
  });
