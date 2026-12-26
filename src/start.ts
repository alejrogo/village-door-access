import {
  createCsrfMiddleware,
  createMiddleware,
  createStart,
} from "@tanstack/react-start";

import {
  decorateAgentReadinessHeaders,
  handleAgentReadinessRequest,
} from "@/lib/agent-readiness.server";

/**
 * createStart replaces TanStack Start's default request middleware.
 * Keep CSRF on server functions or those RPCs become cross-site reachable.
 */
const csrfMiddleware = createCsrfMiddleware({
  filter: (ctx) => ctx.handlerType === "serverFn",
});

const applySecurityHeaders = (
  headers: Headers,
  handlerType: string,
  preservePublicCache: boolean
) => {
  const contentType = headers.get("content-type") ?? "";
  if (
    !preservePublicCache &&
    (handlerType === "router" ||
      handlerType === "serverFn" ||
      contentType.includes("text/html"))
  ) {
    headers.set("Cache-Control", "private, no-store");
    headers.set("Pragma", "no-cache");
  }
  headers.set("Content-Security-Policy", "frame-ancestors 'none'");
  headers.set("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("X-Frame-Options", "DENY");
};

const securityAndAgentMiddleware = createMiddleware({ type: "request" }).server(
  async ({ handlerType, next: continueRequest, pathname, request }) => {
    const direct = handleAgentReadinessRequest(request);
    if (direct) {
      applySecurityHeaders(
        direct.headers,
        handlerType,
        direct.headers.has("Cache-Control")
      );
      decorateAgentReadinessHeaders(direct.headers, pathname);
      return direct;
    }

    const result = await continueRequest();
    applySecurityHeaders(result.response.headers, handlerType, false);
    decorateAgentReadinessHeaders(result.response.headers, pathname);
    return result;
  }
);

export const startInstance = createStart(() => ({
  requestMiddleware: [securityAndAgentMiddleware, csrfMiddleware],
}));
