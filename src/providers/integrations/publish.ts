import { endpoint } from "@/lib/endpoints";
import { env } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { requestJson } from "@/lib/http";
import { googleOAuth, googleShared } from "./google";
import { shopify, shopifyToken, shopJson, shopOf } from "./shops";
import type { Account, Connector, Credentials } from "./types";

const site = (v: string): string => {
  try {
    const u = new URL(/^https?:\/\//i.test(v.trim()) ? v.trim() : `https://${v.trim()}`);
    if (u.protocol !== "https:") throw new Error();
    return `https://${u.host}${u.pathname.replace(/\/(wp-admin.*)?$/, "")}`;
  } catch {
    throw new UserError("Enter your site's address, starting with https://.");
  }
};
const basic = (c: Credentials) => ({ authorization: `Basic ${Buffer.from(`${c.user}:${c.password}`).toString("base64")}` });

export const wordpress: Connector = {
  id: "wordpress",
  name: "WordPress",
  group: "publish",
  reads: "Saves drafts to your posts. It cannot publish them, and we do not read anything else.",
  needs: [],
  fields: [
    { name: "site", label: "Your site's address", hint: "Such as https://example.com" },
    { name: "user", label: "WordPress user name", hint: "Use an account with the Author or Contributor role, not an administrator." },
    { name: "password", label: "Application password", hint: "In WordPress, go to Users, Profile, Application Passwords.", secret: true },
  ],
  withKeys: async (i) => {
    const creds: Credentials = { site: site(i.site ?? ""), user: (i.user ?? "").trim(), password: (i.password ?? "").replace(/\s/g, "") };
    if (!creds.user || !creds.password) throw new UserError("Enter the user name and the application password.");
    const { data } = await shopJson("WordPress", `${creds.site}/wp-json/wp/v2/users/me?context=edit`, { headers: basic(creds) });
    if (data?.capabilities && !data.capabilities.edit_posts) throw new UserError("That WordPress user is not allowed to write posts.");
    return { creds, account: { id: String(creds.site), name: String(creds.site).replace("https://", "") } };
  },
  publish: async ({ creds, draft }) => {
    const { data } = await shopJson("WordPress", `${creds.site}/wp-json/wp/v2/posts`, {
      headers: basic(creds),
      body: { title: draft.title, content: draft.html, excerpt: draft.summary, slug: draft.slug, status: "draft" },
    });
    return { id: String(data.id), url: `${creds.site}/wp-admin/post.php?post=${data.id}&action=edit` };
  },
};

export const shopifyBlog: Connector = {
  id: "shopify_blog",
  name: "Shopify blog",
  group: "publish",
  reads: "Saves hidden blog posts. This is separate from the connection that reads your orders, because it needs permission to write.",
  needs: [],
  fields: [
    { name: "shop", label: "Shop address", hint: "Such as your-shop.myshopify.com" },
    { name: "client_id", label: "Client ID", hint: "From an app you make in your Shopify Dev Dashboard with the read_content and write_content permissions." },
    { name: "client_secret", label: "Client secret", secret: true },
  ],
  withKeys: async (i) => {
    const shop = shopOf(i.shop ?? "");
    const creds = await shopifyToken(shop, { grant_type: "client_credentials", client_id: (i.client_id ?? "").trim(), client_secret: (i.client_secret ?? "").trim() });
    return { creds };
  },
  refresh: async (c) => shopifyToken(String(c.shop), { grant_type: "client_credentials", client_id: String(c.clientId), client_secret: String(c.clientSecret) }),
  accounts: async (c) => {
    const d = await shopify(c, "query { blogs(first: 50) { nodes { id title } } }");
    return d.blogs.nodes.map((b: { id: string; title: string }) => ({ id: b.id, name: b.title }));
  },
  publish: async ({ creds, accountId, draft }) => {
    const d = await shopify(creds, "mutation($article: ArticleCreateInput!) { articleCreate(article: $article) { article { id } userErrors { message } } }", {
      article: { blogId: accountId, title: draft.title, body: draft.html, summary: draft.summary, handle: draft.slug, author: { name: draft.author }, isPublished: false },
    });
    const error = d.articleCreate.userErrors[0]?.message;
    if (error) throw new UserError(`Shopify said: ${error}`);
    const id = String(d.articleCreate.article.id);
    return { id, url: `https://${creds.shop}/admin/articles/${id.split("/").pop()}` };
  },
};

const wf = (c: Credentials, path: string, body?: unknown) =>
  requestJson("Webflow", `${endpoint("webflow")}/v2${path}`, { headers: { authorization: `Bearer ${c.accessToken}` }, body, method: body ? "POST" : "GET" });
export const webflow: Connector = {
  id: "webflow",
  name: "Webflow",
  group: "publish",
  reads: "Saves drafts to one CMS collection you choose. It reads your list of sites and collections so you can pick.",
  needs: ["WEBFLOW_CLIENT_ID", "WEBFLOW_CLIENT_SECRET"],
  oauth: {
    scopes: ["sites:read", "cms:read", "cms:write"],
    authorize: ({ redirect, state }) =>
      `${endpoint("webflow_app")}/oauth/authorize?${new URLSearchParams({ client_id: env("WEBFLOW_CLIENT_ID"), response_type: "code", scope: "sites:read cms:read cms:write", redirect_uri: redirect, state })}`,
    exchange: async ({ code, redirect }) => {
      const r = await requestJson("Webflow", `${endpoint("webflow")}/oauth/access_token`, {
        body: { client_id: env("WEBFLOW_CLIENT_ID"), client_secret: env("WEBFLOW_CLIENT_SECRET"), code, grant_type: "authorization_code", redirect_uri: redirect },
      });
      return { accessToken: r.access_token };
    },
  },
  accounts: async (c) => {
    const out: Account[] = [];
    for (const s of (await wf(c, "/sites")).sites.slice(0, 10)) {
      for (const col of (await wf(c, `/sites/${s.id}/collections`)).collections.slice(0, 30)) out.push({ id: col.id, name: `${s.displayName}: ${col.displayName}` });
    }
    return out;
  },
  publish: async ({ creds, accountId, draft }) => {
    const { fields, slug } = await wf(creds, `/collections/${accountId}`);
    const rich = fields.find((f: { type: string; isEditable?: boolean }) => f.type === "RichText" && f.isEditable !== false);
    if (!rich) throw new UserError("That Webflow collection has no rich text field for the main text. Choose another collection.");
    const plain = fields.find((f: { type: string; slug: string }) => f.type === "PlainText" && /summary|excerpt|description/.test(f.slug));
    const needed = fields.filter((f: { isRequired?: boolean; slug: string }) => f.isRequired && !["name", "slug", rich.slug, plain?.slug].includes(f.slug));
    if (needed.length)
      throw new UserError(
        `That Webflow collection needs ${needed.map((f: { displayName: string }) => f.displayName).join(", ")}, which we cannot fill in. Make them optional, or choose another collection.`,
      );
    const r = await wf(creds, `/collections/${accountId}/items`, {
      isDraft: true,
      isArchived: false,
      fieldData: { name: draft.title, slug: draft.slug, [rich.slug]: draft.html, ...(plain ? { [plain.slug]: draft.summary } : {}) },
    });
    return { id: r.id, url: `https://webflow.com/dashboard?collection=${encodeURIComponent(slug)}` };
  },
};

const DRIVE = "https://www.googleapis.com/auth/drive.file";
export const googleDocs: Connector = {
  id: "google_docs",
  name: "Google Docs",
  group: "publish",
  reads: "Makes new documents in your Google Drive. It can only see files it made itself.",
  ...googleShared,
  oauth: googleOAuth(DRIVE),
  publish: async ({ creds, draft }) => {
    const mark = `part-${Buffer.from(draft.slug).toString("hex").slice(0, 20)}-${Date.now()}`;
    const body = [
      `--${mark}`,
      "Content-Type: application/json; charset=UTF-8",
      "",
      JSON.stringify({ name: draft.title, mimeType: "application/vnd.google-apps.document" }),
      `--${mark}`,
      "Content-Type: text/html; charset=UTF-8",
      "",
      `<html><body><h1>${draft.title.replace(/[<&]/g, (c) => (c === "<" ? "&lt;" : "&amp;"))}</h1>${draft.html}</body></html>`,
      `--${mark}--`,
      "",
    ].join("\r\n");
    const r = await requestJson("Google Docs", `${endpoint("google_drive")}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink`, {
      method: "POST",
      headers: { authorization: `Bearer ${creds.accessToken}`, "content-type": `multipart/related; boundary=${mark}` },
      raw: body,
    });
    return { id: r.id, url: r.webViewLink ?? `https://docs.google.com/document/d/${r.id}/edit` };
  },
};

const trelloAuth = (c: Credentials) => ({ authorization: `OAuth oauth_consumer_key="${c.key}", oauth_token="${c.token}"` });
export const trello: Connector = {
  id: "trello",
  name: "Trello",
  group: "tasks",
  reads: "Adds cards to one list you choose. It reads your boards and lists so you can pick.",
  needs: [],
  fields: [
    { name: "key", label: "Trello API key", hint: "Make a Power-Up at trello.com/power-ups/admin, then open its API key page." },
    { name: "token", label: "Trello token", hint: "Follow the Token link on the same page.", secret: true },
  ],
  withKeys: async (i) => {
    const creds = { key: (i.key ?? "").trim(), token: (i.token ?? "").trim() };
    if (!/^[\w-]{16,200}$/.test(creds.key) || !/^[\w-]{16,300}$/.test(creds.token)) throw new UserError("Copy the whole key and the whole token.");
    await requestJson("Trello", `${endpoint("trello")}/1/members/me?fields=id`, { headers: trelloAuth(creds) });
    return { creds };
  },
  accounts: async (c) => {
    const boards = await requestJson<{ name: string; lists: { id: string; name: string }[] }[]>("Trello", `${endpoint("trello")}/1/members/me/boards?filter=open&fields=name&lists=open`, {
      headers: trelloAuth(c),
    });
    return boards.flatMap((b) => b.lists.map((l) => ({ id: l.id, name: `${b.name}: ${l.name}` })));
  },
  addTask: async ({ creds, accountId, task }) => {
    const r = await requestJson("Trello", `${endpoint("trello")}/1/cards`, {
      headers: trelloAuth(creds),
      body: { idList: accountId, name: task.title, desc: task.detail, due: task.due ? `${task.due}T09:00:00.000Z` : null },
    });
    return { url: r.shortUrl ?? r.url };
  },
};
