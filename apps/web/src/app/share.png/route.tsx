import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";

export const dynamic = "force-static";

export async function GET() {
  const icon = await readFile("src/app/icon.svg", "base64");
  return new ImageResponse(
    <div style={{
      display: "flex", flexDirection: "column", justifyContent: "center",
      alignItems: "center", width: "100%", height: "100%", color: "#f3f0e4",
      background: "linear-gradient(120deg, #070c0d, #102e3a)",
    }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 110, letterSpacing: -5 }}>
        <img width="136" height="136" src={`data:image/svg+xml;base64,${icon}`} alt="" />
        <span style={{ marginLeft: 24 }}>OfficialBench</span>
      </div>
      <div style={{ marginTop: 36, fontSize: 40, color: "#99dfd6" }}>
        AI API Relay Rankings &amp; LLM Benchmarks
      </div>
    </div>,
    { width: 1200, height: 630 }
  );
}
