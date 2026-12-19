// Run against a running web build: pnpm tsx scripts/test-web-seo.ts http://localhost:3000
import assert from "node:assert/strict";
import { DEFAULT_LOCALE, LOCALES, LOCALE_META } from "../apps/web/src/i18n/config";

const base = process.argv[2] || "http://localhost:3000";
const origin = new URL(process.env.SITE_URL || "https://officialbench.com").origin;

async function read(path: string, status = 200) {
  const response = await fetch(new URL(path, base), {
    redirect: "manual",
    headers: { "User-Agent": "OAI-SearchBot" },
  });
  assert.equal(response.status, status, path);
  return response;
}

async function main() {
  const robots = await (await read("/robots.txt")).text();
  assert.ok(robots.includes(`Sitemap: ${origin}/sitemap.xml`));
  const sitemap = await (await read("/sitemap.xml")).text();
  const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const listed = new Set(urls);
  assert.equal(listed.size, urls.length);
  for (const locale of LOCALES) {
    const prefix = locale === DEFAULT_LOCALE ? "" : `/${locale}`;
    assert.ok(listed.has(origin + (prefix || "/")));
    const status = await (await read(`${prefix}/submit/status`)).text();
    assert.match(status, /name="robots" content="noindex/);
  }
  const redirect = await read(`/${DEFAULT_LOCALE}`, 308);
  assert.equal(redirect.headers.get("location"), "/");

  for (const url of urls) {
    const { pathname, search } = new URL(url);
    assert.equal(search, "");
    assert.ok(!pathname.endsWith("/submit/status"));
    const html = await (await read(pathname)).text();
    const head = html.split("</head>")[0];
    assert.match(head, /<title>[^<]*OfficialBench[^<]*<\/title>/, url);
    assert.match(head, /name="description" content="[^"{}]+"/, url);
    assert.doesNotMatch(head, /noindex/, url);
    const canonical = head.match(/rel="canonical" href="([^"]+)"/)?.[1];
    assert.equal(canonical && new URL(canonical).href, url);
    const alternates = new Map([...head.matchAll(/hrefLang="([^"]+)" href="([^"]+)"/gi)]
      .map((m) => [m[1], new URL(m[2]).href]));
    for (const code of LOCALES) {
      assert.ok(listed.has(alternates.get(LOCALE_META[code].htmlLang)!), url);
    }
    assert.equal(alternates.get("x-default"), alternates.get(LOCALE_META[DEFAULT_LOCALE].htmlLang));
    assert.equal(alternates.get(html.match(/<html[^>]*lang="([^"]+)"/)![1]), url);
  }
  console.log(`Verified ${urls.length} canonical URLs across ${LOCALES.length} languages.`);
}

void main();
