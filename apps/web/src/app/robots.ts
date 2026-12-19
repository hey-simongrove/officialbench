import type { MetadataRoute } from "next";
import { site } from "@/server/seo";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/stats/"] },
    sitemap: new URL("/sitemap.xml", site).href,
  };
}
