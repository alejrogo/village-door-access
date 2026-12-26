import { createHash } from "node:crypto";

import {
  AGENT_DISCOVERY_LINK_HEADER,
  appendVaryHeader,
  buildAgentSkillsIndex,
  prefersMarkdown,
  renderAgentSkillDoc,
  renderLlmsTxt,
  renderMarkdownDocument,
  renderRobotsTxt,
  renderSitemapXml,
} from "@/lib/agent-readiness";

const INTERNAL_PREFIXES = [
  "/_serverFn",
  "/assets/",
  "/@",
  "/node_modules/",
  "/src/",
];

const isInternalAssetPath = (pathname: string): boolean =>
  INTERNAL_PREFIXES.some((prefix) => pathname.startsWith(prefix));

const textResponse = (
  body: string,
  opts: {
    cacheControl?: string;
    contentType: string;
    headOnly: boolean;
    includeDiscoveryLink?: boolean;
    status?: number;
    varyAccept?: boolean;
  }
): Response => {
  const headers = new Headers({
    "Content-Type": opts.contentType,
  });
  if (opts.cacheControl) {
    headers.set("Cache-Control", opts.cacheControl);
  }
  if (opts.varyAccept) {
    headers.set("Vary", "Accept");
  }
  if (opts.includeDiscoveryLink) {
    headers.set("Link", AGENT_DISCOVERY_LINK_HEADER);
  }
  return new Response(opts.headOnly ? null : body, {
    headers,
    status: opts.status ?? 200,
  });
};

export const handleAgentReadinessRequest = (
  request: Request
): Response | null => {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return null;
  }
  const url = new URL(request.url);
  const { origin, pathname } = url;
  if (isInternalAssetPath(pathname)) {
    return null;
  }
  const headOnly = method === "HEAD";

  if (pathname === "/robots.txt") {
    return textResponse(renderRobotsTxt(origin), {
      cacheControl: "public, max-age=3600",
      contentType: "text/plain; charset=utf-8",
      headOnly,
    });
  }

  if (pathname === "/sitemap.xml") {
    return textResponse(renderSitemapXml(origin), {
      cacheControl: "public, max-age=3600",
      contentType: "application/xml; charset=utf-8",
      headOnly,
    });
  }

  if (pathname === "/llms.txt") {
    return textResponse(renderLlmsTxt(origin), {
      cacheControl: "public, max-age=3600",
      contentType: "text/markdown; charset=utf-8",
      headOnly,
      includeDiscoveryLink: true,
    });
  }

  if (pathname === "/.well-known/agent-skills/village-door-access.md") {
    return textResponse(renderAgentSkillDoc(origin), {
      cacheControl: "public, max-age=3600",
      contentType: "text/markdown; charset=utf-8",
      headOnly,
    });
  }

  if (pathname === "/.well-known/agent-skills/index.json") {
    const skillBody = renderAgentSkillDoc(origin);
    const digest = createHash("sha256").update(skillBody).digest("hex");
    return textResponse(
      `${JSON.stringify(buildAgentSkillsIndex(origin, digest), null, 2)}\n`,
      {
        cacheControl: "public, max-age=3600",
        contentType: "application/json; charset=utf-8",
        headOnly,
      }
    );
  }

  if (
    pathname === "/index.md" ||
    (pathname === "/" && url.searchParams.get("mode") === "agent")
  ) {
    const doc = renderMarkdownDocument("/", origin);
    return textResponse(doc.body, {
      cacheControl: "public, max-age=300",
      contentType: "text/markdown; charset=utf-8",
      headOnly,
      includeDiscoveryLink: true,
      status: doc.status,
      varyAccept: true,
    });
  }

  if (prefersMarkdown(request.headers.get("accept"))) {
    const doc = renderMarkdownDocument(pathname, origin);
    return textResponse(doc.body, {
      cacheControl:
        doc.status === 200 ? "public, max-age=300" : "private, no-store",
      contentType: "text/markdown; charset=utf-8",
      headOnly,
      includeDiscoveryLink: true,
      status: doc.status,
      varyAccept: true,
    });
  }

  return null;
};

export const decorateAgentReadinessHeaders = (
  headers: Headers,
  pathname: string
): void => {
  const contentType = headers.get("content-type") ?? "";
  if (
    contentType.includes("text/html") ||
    contentType.includes("text/markdown")
  ) {
    headers.set("Vary", appendVaryHeader(headers.get("vary"), "Accept"));
    if (pathname === "/" || pathname === "/index.md") {
      headers.set("Link", AGENT_DISCOVERY_LINK_HEADER);
    }
  }
};
