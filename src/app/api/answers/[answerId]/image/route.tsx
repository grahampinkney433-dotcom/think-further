import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ImageResponse } from "next/og";
import { brand, markSvg } from "@/../brand/tokens";
import { engineName, location } from "@/lib/config";
import { date } from "@/lib/format";
import { clip } from "@/lib/text";
import { getAnswer } from "@/services/answers";
import { requireProject } from "@/services/auth";

const font = (f: string) => readFileSync(join(process.cwd(), "brand/fonts", f));
const UUID = /^[0-9a-f-]{36}$/;
/** A picture of the stored answer for slides and reports. It is labelled as a render, because it is not a screenshot. */
export async function GET(req: Request, { params }: { params: Promise<{ answerId: string }> }) {
  const { answerId } = await params;
  const projectId = new URL(req.url).searchParams.get("project") ?? "";
  if (!UUID.test(answerId) || !UUID.test(projectId)) return new Response("Not found", { status: 404 });
  const { ctx } = await requireProject(projectId);
  const a = await getAnswer(ctx, answerId);
  if (!a) return new Response("Not found", { status: 404 });
  const own = new Set(a.brands.filter((b) => b.kind !== "competitor").map((b) => b.id));
  const spans = a.found.mentions.flatMap((m) => m.spans.map((s) => ({ ...s, own: own.has(m.brandId) }))).sort((x, y) => x.start - y.start);
  const text = clip(a.found.text, 2600);
  const lines: { t: string; k: "" | "own" | "other" }[][] = [];
  let at = 0;
  for (const line of text.split("\n")) {
    const parts: { t: string; k: "" | "own" | "other" }[] = [];
    let p = at;
    for (const s of spans) {
      if (s.start < p || s.end > at + line.length) continue;
      parts.push({ t: text.slice(p, s.start), k: "" }, { t: text.slice(s.start, s.end), k: s.own ? "own" : "other" });
      p = s.end;
    }
    parts.push({ t: text.slice(p, at + line.length), k: "" });
    if (line.trim()) lines.push(parts);
    at += line.length + 1;
  }
  // Each word is its own box, so highlighted names wrap like normal text.
  const rows = lines.map((l) =>
    l.flatMap((x) =>
      x.t
        .split(/(?<=\s)/)
        .filter(Boolean)
        .map((t) => ({ t: t.replace(/\s+$/, "\u00a0"), k: x.k })),
    ),
  );
  const height = Math.min(2400, 330 + rows.reduce((n, l) => n + Math.ceil(l.reduce((c, w) => c + w.t.length, 0) / 88) * 34 + 12, 0));
  const c = brand;
  return new ImageResponse(
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: c.paper, color: c.ink, padding: 56, fontFamily: "Plex", fontSize: 22 }}>
      <div style={{ display: "flex", justifyContent: "space-between", color: c.muted, fontSize: 18 }}>
        <span>{`${engineName(a.answer.engine)}, ${location(a.answer.country).name}, ${date(a.answer.day)}`}</span>
        <span>Render of stored answer, not a screenshot</span>
      </div>
      <div style={{ display: "flex", fontFamily: "Grotesk", fontSize: 38, margin: "20px 0 24px", lineHeight: 1.15 }}>{a.prompt.text}</div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, background: c.white, borderRadius: 16, border: `1px solid ${c.mist}`, padding: 28, overflow: "hidden" }}>
        {rows.map((l, i) => (
          <div key={i} style={{ display: "flex", flexWrap: "wrap", marginBottom: 12, lineHeight: 1.5 }}>
            {l.map((w, j) => (
              <span key={j} style={w.k === "own" ? { color: c.beam, textDecoration: "underline", fontWeight: 600 } : w.k === "other" ? { background: c.mist } : {}}>
                {w.t}
              </span>
            ))}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 24, fontSize: 18, color: c.muted }}>
        <img alt="" width={28} height={28} src={`data:image/svg+xml;base64,${Buffer.from(markSvg).toString("base64")}`} style={{ marginRight: 12 }} />
        Alugence AI Visibility
      </div>
    </div>,
    {
      width: 1200,
      height,
      fonts: [
        { name: "Grotesk", data: font("space-grotesk-latin-600-normal.woff"), weight: 600 },
        { name: "Plex", data: font("ibm-plex-sans-latin-400-normal.woff"), weight: 400 },
        { name: "Plex", data: font("ibm-plex-sans-latin-600-normal.woff"), weight: 600 },
      ],
      headers: { "content-disposition": `attachment; filename="answer-${a.answer.engine}-${a.answer.day}.png"`, "cache-control": "private, no-store" },
    },
  );
}
