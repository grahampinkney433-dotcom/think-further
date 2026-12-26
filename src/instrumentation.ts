import type { Instrumentation } from "next";
import { scrub } from "@/lib/scrub";

/** Error reports go to Sentry from the server only, and only when SENTRY_DSN is set. Nothing about people is collected. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/nextjs");
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.APP_ENV,
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, graphQL: { document: false, variables: false } },
    beforeBreadcrumb: () => null,
    beforeSend: (event) => scrub(event),
  });
  (globalThis as { reportError_?: unknown }).reportError_ = (event: string, detail: Record<string, unknown>) => Sentry.captureMessage(event, { level: "error", extra: detail });
}
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  (await import("@sentry/nextjs")).captureRequestError(...args);
};
