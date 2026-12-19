import path from "node:path";
import type { NextConfig } from "next";
import { DEFAULT_LOCALE } from "./src/i18n/config";

const UMAMI_SCRIPT_URL =
  process.env.UMAMI_SCRIPT_URL || "https://cloud.umami.is/script.js";
const UMAMI_SEND_URL =
  process.env.UMAMI_SEND_URL || "https://gateway.umami.is/api/send";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  deploymentId: process.env.RELEASE_ID,
  // Keep titles, canonical links and hreflang in the initial HTML head.
  htmlLimitedBots: /.*/,
  transpilePackages: ["@ob/contracts", "@ob/ui", "@ob/core"],
  async redirects() {
    return [
      { source: `/${DEFAULT_LOCALE}`, destination: "/", permanent: true },
      { source: `/${DEFAULT_LOCALE}/:path+`, destination: "/:path+", permanent: true },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/stats/script.js",
        destination: UMAMI_SCRIPT_URL,
      },
      {
        source: "/stats/api/send",
        destination: UMAMI_SEND_URL,
      },
      // Keep the default locale rewrite internal, independent of proxy/loopback host.
      {
        source: "/:path*",
        has: [{ type: "header", key: "x-ob-locale", value: DEFAULT_LOCALE }],
        destination: `/${DEFAULT_LOCALE}/:path*`,
      },
    ];
  },
};

export default nextConfig;
