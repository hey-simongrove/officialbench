import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  outputFileTracingRoot: path.resolve(__dirname, "../.."),
  deploymentId: process.env.RELEASE_ID,
  reactStrictMode: true,
  transpilePackages: ["@ob/contracts", "@ob/ui", "@ob/core"],
};

export default nextConfig;
