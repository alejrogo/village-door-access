import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import {
  decorateAgentReadinessHeaders,
  handleAgentReadinessRequest,
} from "../src/lib/agent-readiness.server.ts";
import {
  appendVaryHeader,
  buildHomeJsonLd,
  canonicalUrlFor,
  prefersMarkdown,
  renderLlmsTxt,
  renderMarkdownDocument,
  renderRobotsTxt,
  renderSitemapXml,
} from "../src/lib/agent-readiness.ts";

const ORIGIN = "https://acceso.example.com";

test("prefersMarkdown respects RFC 9110 q-values and defaults", () => {
  assert.equal(prefersMarkdown(null), false);
  assert.equal(prefersMarkdown(""), false);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml"), false);
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/html, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0.8, text/html;q=0.8"), true);
});

test("appendVaryHeader merges tokens without duplicates", () => {
  assert.equal(appendVaryHeader(null, "Accept"), "Accept");
  assert.equal(appendVaryHeader("Origin", "Accept"), "Origin, Accept");
  assert.equal(appendVaryHeader("Origin, accept", "Accept"), "Origin, accept");
});

test("canonicalUrlFor normalizes trailing slashes and origins", () => {
  assert.equal(canonicalUrlFor(ORIGIN, "/"), "https://acceso.example.com/");
  assert.equal(
    canonicalUrlFor(ORIGIN, "/privacy/"),
    "https://acceso.example.com/privacy"
  );
  assert.equal(
    canonicalUrlFor("invalid-origin", "/about"),
    "http://127.0.0.1:8080/about"
  );
});

test("buildHomeJsonLd emits WebApplication, Organization with address and contactPoint, and FAQPage", () => {
  const doc = buildHomeJsonLd(ORIGIN);
  assert.equal(doc["@context"], "https://schema.org");
  assert.equal(doc["@graph"].length, 3);
  const org = doc["@graph"].find((node) => node["@type"] === "Organization");
  assert.ok(org);
  assert.equal(org.address.addressCountry, "ES");
  assert.equal(org.contactPoint.url, `${ORIGIN}/contact`);
});

test("robots.txt, sitemap.xml, llms.txt, and markdown responses are well-formed and leak no Access Codes", async () => {
  assert.match(renderRobotsTxt(ORIGIN), /Disallow: \/admin/u);
  assert.match(
    renderRobotsTxt(ORIGIN),
    /Sitemap: https:\/\/acceso\.example\.com\/sitemap\.xml/u
  );

  const sitemap = renderSitemapXml(ORIGIN);
  assert.match(sitemap, /<loc>https:\/\/acceso\.example\.com\/<\/loc>/u);
  assert.match(sitemap, /<loc>https:\/\/acceso\.example\.com\/privacy<\/loc>/u);

  const llms = renderLlmsTxt(ORIGIN);
  assert.match(llms, /^# Acceso/u);
  assert.match(llms, /## When to use/u);

  const missing = renderMarkdownDocument("/does-not-exist", ORIGIN);
  assert.equal(missing.status, 404);
  assert.match(missing.body, /llms\.txt/u);

  const mdHome = handleAgentReadinessRequest(
    new Request(`${ORIGIN}/`, { headers: { accept: "text/markdown" } })
  );
  assert.ok(mdHome);
  assert.equal(mdHome.status, 200);
  assert.match(mdHome.headers.get("content-type") ?? "", /text\/markdown/u);
  assert.equal(mdHome.headers.get("vary"), "Accept");
  assert.doesNotMatch(await mdHome.text(), /\b\d{4}\b/u);

  const md404 = handleAgentReadinessRequest(
    new Request(`${ORIGIN}/nonexistent-door`, {
      headers: { accept: "text/markdown" },
    })
  );
  assert.ok(md404);
  assert.equal(md404.status, 404);
  assert.equal(md404.headers.get("vary"), "Accept");

  const indexRes = handleAgentReadinessRequest(
    new Request(`${ORIGIN}/.well-known/agent-skills/index.json`)
  );
  const skillRes = handleAgentReadinessRequest(
    new Request(`${ORIGIN}/.well-known/agent-skills/village-door-access.md`)
  );
  assert.ok(indexRes && skillRes);
  const indexJson = await indexRes.json();
  const skillText = await skillRes.text();
  const expectedDigest = createHash("sha256").update(skillText).digest("hex");
  assert.equal(
    indexJson.$schema,
    "https://schemas.agentskills.io/discovery/0.2.0/schema.json"
  );
  assert.equal(indexJson.skills[0].digest, `sha256:${expectedDigest}`);

  const htmlHeaders = new Headers({
    "Content-Type": "text/html; charset=utf-8",
  });
  decorateAgentReadinessHeaders(htmlHeaders, "/");
  assert.equal(htmlHeaders.get("vary"), "Accept");
  assert.match(htmlHeaders.get("link") ?? "", /\/llms\.txt/u);
});
