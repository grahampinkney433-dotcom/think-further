/** Stands in for every outside service during development and tests. Nothing here costs money or leaves the machine. */
import { readFileSync } from "node:fs";
import { createServer, request, type Server } from "node:http";
import { handleBrightData } from "./brightdata";
import { dfs, handleDataForSeo } from "./dataforseo";
import { handleIntegrations } from "./integrations";
import { handleLlm } from "./llm";
import { handlePerplexity } from "./perplexity";
import { handleSites, pages } from "./sites";
import { inbox, startSmtp } from "./smtp";
import { allSubscriptions, handleStripe, moveSubscription, sendWebhook } from "./stripe";

export const sent: { to: string[]; subject: string; html: string; from: string; attachments?: { filename: string; content: string }[] }[] = [];
export const hooks: { path: string; body: string; headers: Record<string, unknown> }[] = [];

export async function startMocks(port = 4010, smtpPort = 2525): Promise<{ url: string; close: () => void }> {
  const self = `http://localhost:${port}`;
  const smtp = await startSmtp(smtpPort).catch(() => null);
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks);
      const body = raw.toString("utf8");
      const url = new URL(req.url ?? "/", self);
      const send = (status: number, o: unknown, type = "application/json") => void res.writeHead(status, { "content-type": type }).end(typeof o === "string" ? o : JSON.stringify(o));
      try {
        if (url.pathname.startsWith("/auth/v1/")) {
          const to = request({ host: "127.0.0.1", port: 9999, path: (req.url as string).replace("/auth/v1", ""), method: req.method, headers: { ...req.headers, host: "127.0.0.1:9999" } }, (r) => {
            res.writeHead(r.statusCode ?? 502, r.headers);
            r.pipe(res);
          });
          to.on("error", () => send(502, { error: "Auth server is not running" }));
          return void to.end(raw);
        }
        if (url.pathname.startsWith("/auth-templates/")) return send(200, readFileSync(`brand/auth-emails/${url.pathname.split("/").pop()}`, "utf8"), "text/html");
        if (url.pathname === "/emails" && req.method === "POST") {
          const mail = JSON.parse(body);
          sent.push({ ...mail, to: [mail.to].flat() });
          return send(200, { id: `mail-${sent.length}` });
        }
        if (/^\/(site\/)?hooks[./]/.test(url.pathname)) {
          hooks.push({ path: url.pathname, body, headers: req.headers });
          return send(url.pathname.includes("fail") ? 500 : 200, "ok", "text/plain");
        }
        if (/^\/v(9|10)\/projects\/[^/]+\/domains/.test(url.pathname)) return send(200, { name: "reports.example", verified: true });
        if (url.pathname === "/_mail") return send(200, [...inbox.map((m) => ({ to: [m.to], subject: m.subject, html: m.html })), ...sent]);
        if (url.pathname === "/_hooks") return send(200, hooks);
        if (url.pathname === "/_page") {
          const { at, ...page } = JSON.parse(body);
          pages.set(at, page);
          return send(200, {});
        }
        if (url.pathname === "/_dfs") {
          Object.assign(dfs, JSON.parse(body));
          return send(200, {});
        }
        if (url.pathname === "/_stripe/subs") return send(200, allSubscriptions());
        if (url.pathname === "/_stripe/move") {
          const { id, to } = JSON.parse(body);
          return send(200, await moveSubscription(id, to));
        }
        if (url.pathname === "/_stripe/event") {
          const { type, object, ...rest } = JSON.parse(body);
          return send(200, { status: (await sendWebhook(type, object, rest)).status });
        }
        // Free look-ups made by the launch check.
        if (url.pathname === "/v3/appendix/user_data") return send(200, { status_code: 20000, tasks: [{ result: [{ money: { balance: 42.5 } }] }] });
        if (url.pathname === "/domains") return send(200, { data: [{ name: "alugence.ai", status: "verified" }] });
        if (url.pathname.startsWith("/v1/models/")) return send(url.pathname.includes("wrong") ? 404 : 200, { id: "mock", type: "model" });
        if (url.pathname === "/v1/webhook_endpoints")
          return send(200, { object: "list", has_more: false, data: [{ url: "https://app.test/api/webhooks/stripe", status: "enabled", enabled_events: ["invoice.paid"] }] });
        if (url.pathname === "/turnstile/v0/siteverify") return send(200, { success: new URLSearchParams(body).get("response") !== "bad" && !body.includes('"bad"') });
        if (handleDataForSeo(req, res, url, body)) return;
        if (handleBrightData(req, res, url, body)) return;
        if (handlePerplexity(req, res, url, body)) return;
        if (handleLlm(req, res, url, body)) return;
        if (handleIntegrations(req, res, url, body, self)) return;
        if (handleSites(req, res, url)) return;
        if (await handleStripe(req, res, url, body, self)) return;
        send(404, { error: `No mock for ${req.method} ${url.pathname}` });
      } catch (e) {
        send(500, { error: String(e) });
      }
    });
  });
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, () => resolve()));
  return {
    url: self,
    close: () => {
      server.closeAllConnections();
      server.close();
      smtp?.close();
    },
  };
}
if (process.argv[1]?.endsWith("server.ts")) {
  await startMocks();
  console.log("Mock services on http://localhost:4010 (emails at /_mail)");
}
