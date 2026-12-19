import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@ob/contracts", "@ob/ui", "@ob/core"],
};

export default nextConfig;
