import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { readBackendStatus } from "./lib/backend-status.server";
import { handleOpenRouterRequest } from "./lib/openrouter.server";
import { handleOffersWrite } from "./lib/offers-write.server";
import { handleOfferPdf } from "./lib/offer-pdf.server";
import { handleProjectDelete } from "@/lib/project-delete.server";
import { handleUnitsImport } from "@/lib/units-import.server";
import { handleStorageOrphans } from "@/lib/storage-orphans.server";
import { handleTeamRequest } from "./lib/team.server";
import { handleWorkspaceWrite } from "./lib/workspace-write.server";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

// Hosting compresses every response at the edge. Never compress a body (gzip, brotli,
// CompressionStream) or set content-encoding here or in a server route: the body gets encoded
// twice and renders garbled.
export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname.startsWith("/api/openrouter/")) {
        return await handleOpenRouterRequest(request);
      }
      if (url.pathname.startsWith("/api/workspace/")) {
        return await handleWorkspaceWrite(request);
      }
      if (url.pathname === "/api/build-info") {
        // Which build is live, as a fact rather than an inference from behaviour.
        return new Response(
          JSON.stringify({
            commit: process.env["VERCEL_GIT_COMMIT_SHA"] ?? "unknown",
            ref: process.env["VERCEL_GIT_COMMIT_REF"] ?? "unknown",
            builtAt: __BUILD_TIME__,
          }),
          {
            headers: { "content-type": "application/json", "cache-control": "no-store" },
          },
        );
      }
      if (url.pathname === "/api/units/import") {
        return await handleUnitsImport(request);
      }
      if (url.pathname === "/api/storage/orphans") {
        return await handleStorageOrphans(request);
      }
      if (url.pathname === "/api/projects/delete") {
        return await handleProjectDelete(request);
      }
      if (url.pathname === "/api/offers/pdf") {
        return await handleOfferPdf(request);
      }
      if (url.pathname === "/api/offers" || url.pathname === "/api/offers/approve") {
        return await handleOffersWrite(request);
      }
      if (url.pathname.startsWith("/api/team/") || url.pathname === "/api/provision/first-admin") {
        return await handleTeamRequest(request);
      }
      if (url.pathname === "/api/backend-status") {
        const status = await readBackendStatus();
        return new Response(JSON.stringify(status), {
          headers: { "content-type": "application/json", "cache-control": "no-store" },
        });
      }
      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      return new Response(renderErrorPage(), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
