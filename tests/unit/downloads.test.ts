import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { GET } from "@/app/api/downloads/[file]/route";

const get = (file: string) => GET(new Request("http://x"), { params: Promise.resolve({ file }) });
it("gives customers working copies of the plugin and snippets, pointed at this app", async () => {
  const dir = mkdtempSync(join(tmpdir(), "alugence-"));
  const file = join(dir, "plugin.zip");
  writeFileSync(file, Buffer.from(await (await get("alugence-ai-visibility.zip")).arrayBuffer()));
  execFileSync("unzip", ["-tq", file]);
  execFileSync("unzip", ["-q", file, "-d", dir]);
  expect(readFileSync(join(dir, "alugence-ai-visibility/alugence-ai-visibility.php"), "utf8")).toContain("Plugin Name:");
  expect(await (await get("alugence-worker.js")).text()).toContain("AI_AGENTS");
  expect(await (await get("alugence.liquid")).text()).toContain("data-key");
});
it("offers nothing else", async () => {
  for (const f of ["../../.env.local", "constructor", "README.md"]) expect((await get(f)).status).toBe(404);
});
