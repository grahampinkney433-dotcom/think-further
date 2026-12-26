import { readFileSync } from "node:fs";
import { join } from "node:path";
import { brand } from "@brand/tokens";
import { Document, Font, G, Image, Line, Page, Path, Polygon, renderToBuffer, StyleSheet, Svg, Text, View } from "@react-pdf/renderer";
import type { ReactNode } from "react";
import type { Tone } from "@/components/ui";
import { FONTS, type FontName } from "@/lib/fonts";
import { date, shortDate } from "@/lib/format";
import type { Block, Item } from "@/services/blocks";
import type { Branding } from "@/services/branding";

const seen = new Set<string>();
function loadFont(name: FontName) {
  if (seen.has(name)) return;
  const src = (w: number) => `data:font/woff;base64,${readFileSync(join(process.cwd(), "brand/fonts", `${FONTS[name]}-latin-${w}-normal.woff`)).toString("base64")}`;
  const has400 = name !== "Space Grotesk";
  Font.register({
    family: name,
    fonts: [
      { src: src(has400 ? 400 : 600), fontWeight: 400 },
      { src: src(600), fontWeight: 600 },
    ],
  });
  seen.add(name);
}
Font.registerHyphenationCallback((w) => [w]);

/** The fonts cover Western European letters. Anything else is written as its nearest plain letter, so no empty boxes appear. */
const KEEP = /[\u0020-\u00ff\u0131\u0152\u0153\u02c6\u02da\u02dc\u2013\u2014\u2018-\u201e\u2022\u2026\u2039\u203a\u20ac\u2122\u2212]/;
export const plain = (s: string): string =>
  [...s.replace(/\s+/g, " ")]
    .map((c) => (KEEP.test(c) ? c : c.normalize("NFKD").replace(/[^\u0020-\u007e]/g, "")))
    .join("")
    .trim();

const TONES: Record<Tone, string> = { neutral: brand.muted, good: brand.good, warn: brand.warn, bad: brand.bad, beam: brand.beam };
const W = 515;

export type ReportDoc = { title: string; subject: string; period: { from: string; to: string }; intro?: string | null; blocks: Block[]; look: Branding };

export async function renderReport(d: ReportDoc): Promise<Buffer> {
  const { look } = d;
  loadFont(look.headingFont);
  loadFont(look.bodyFont);
  const s = StyleSheet.create({
    page: { fontFamily: look.bodyFont, fontSize: 10, lineHeight: 1.45, color: brand.ink, paddingTop: 48, paddingBottom: 56, paddingHorizontal: 40 },
    h: { fontFamily: look.headingFont, fontWeight: 600, letterSpacing: -0.2, lineHeight: 1.2 },
    small: { fontSize: 8, color: brand.muted },
    cell: { paddingVertical: 4, paddingRight: 8 },
  });
  const period = `${date(d.period.from)} to ${date(d.period.to)}`;
  const footer = (
    <View fixed style={{ position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between" }}>
      <Text style={s.small}>{plain(`${look.name} · ${d.subject}${look.poweredBy ? " · Powered by Alugence" : ""}`)}</Text>
      <Text style={s.small} render={({ pageNumber, totalPages }) => `${pageNumber} of ${totalPages}`} />
    </View>
  );
  const evidence = d.blocks.some((b) => b.evidence || b.body.type === "stats");
  return renderToBuffer(
    <Document title={plain(d.title)} author={plain(look.name)} subject={plain(d.subject)} creator="Alugence AI Visibility" language="en-GB">
      <Page size="A4" style={{ fontFamily: look.bodyFont, backgroundColor: look.primary, color: look.onPrimary, padding: 48, justifyContent: "space-between" }}>
        <View style={{ minHeight: 60 }}>
          {look.logo ? (
            <View style={{ alignSelf: "flex-start", backgroundColor: brand.white, borderRadius: 6, padding: 12 }}>
              <Image src={look.logo} style={{ height: 40, maxWidth: 220, objectFit: "contain" }} />
            </View>
          ) : (
            <Text style={[s.h, { fontSize: 20 }]}>{plain(look.name)}</Text>
          )}
        </View>
        <View>
          <Text style={{ fontSize: 13, marginBottom: 12 }}>{plain(d.subject)}</Text>
          <Text style={[s.h, { fontSize: 38, lineHeight: 1.1, letterSpacing: -0.8 }]}>{plain(d.title)}</Text>
          <Text style={{ fontSize: 13, marginTop: 16 }}>{period}</Text>
        </View>
        <Text style={{ fontSize: 9 }}>{look.poweredBy ? "Powered by Alugence" : " "}</Text>
      </Page>
      <Page size="A4" style={s.page}>
        {d.intro ? <Text style={{ fontSize: 11, marginBottom: 18 }}>{plain(d.intro)}</Text> : null}
        {d.blocks.map((b, i) => (
          <View key={`${b.key}${i}`} style={{ marginBottom: 22 }} wrap={b.body.type === "table" || b.body.type === "list" || b.body.type === "text"}>
            <View minPresenceAhead={70} style={{ marginBottom: 6 }}>
              <Text style={[s.h, { fontSize: 15, color: look.ink }]}>{plain(b.title)}</Text>
              {b.note || b.evidence ? <Text style={[s.small, { marginTop: 2 }]}>{plain([b.evidence, b.note].filter(Boolean).join(". "))}</Text> : null}
            </View>
            {draw(b, look, s)}
          </View>
        ))}
        {evidence ? (
          <Text style={[s.small, { marginTop: 4 }]}>
            Observed means measured directly. Declared means a customer told you. Estimated means worked out from a model. The three are never added together.
          </Text>
        ) : null}
        {footer}
      </Page>
    </Document>,
  );
}

type Styles = Record<"h" | "small" | "cell", ReturnType<typeof StyleSheet.create>[string]>;
function draw(b: Block, look: Branding, s: Styles): ReactNode {
  const body = b.body;
  if (body.type === "text")
    return body.text.split(/\n{2,}/).map((t) => (
      <Text key={t} style={{ marginBottom: 6 }}>
        {plain(t)}
      </Text>
    ));
  if (body.type === "empty") return <Text style={{ color: brand.muted }}>{plain(body.text)}</Text>;
  if (body.type === "list")
    return body.items.map((x, i) => (
      <View key={`${x.text}${i}`} wrap={false} style={{ flexDirection: "row", paddingVertical: 5, borderTopWidth: i ? 0.5 : 0, borderColor: brand.mist }}>
        <Text style={{ width: body.ordered ? 18 : 84, fontWeight: 600, color: TONES[x.tone ?? "neutral"] }}>{body.ordered ? `${i + 1}.` : plain(x.label ?? "")}</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ fontWeight: body.ordered ? 600 : 400 }}>{plain(x.text)}</Text>
          {x.detail ? <Text style={{ color: brand.muted }}>{plain(x.detail)}</Text> : null}
        </View>
      </View>
    ));
  if (body.type === "stats")
    return (
      <View style={{ flexDirection: "row", gap: 10 }}>
        {body.items.map((x: Item) => (
          <View key={x.label} style={{ flex: 1, borderWidth: 0.75, borderColor: brand.mist, borderRadius: 6, padding: 10 }}>
            <Text style={{ fontSize: 9, color: brand.muted }}>{plain(x.label)}</Text>
            <Text style={[s.h, { fontSize: 20, marginVertical: 3 }]}>{plain(x.value)}</Text>
            {x.detail ? <Text style={{ fontSize: 8, color: TONES[x.tone ?? "neutral"] }}>{plain(x.detail)}</Text> : null}
            {x.evidence ? <Text style={s.small}>{x.evidence}</Text> : null}
          </View>
        ))}
      </View>
    );
  if (body.type === "table") {
    const width = (i: number) => ({ flex: i === 0 ? (body.head.length > 4 ? 2 : 2.4) : 1 });
    return (
      <View>
        <View fixed style={{ flexDirection: "row", borderBottomWidth: 1, borderColor: look.ink }}>
          {body.head.map((h, i) => (
            <Text key={h} style={[s.cell, width(i), { fontSize: 8, color: brand.muted }]}>
              {plain(h)}
            </Text>
          ))}
        </View>
        {body.rows.map((r, n) => (
          <View key={`${r[0]}${n}`} wrap={false} style={{ flexDirection: "row", borderBottomWidth: 0.5, borderColor: brand.mist, fontWeight: body.own?.includes(n) ? 600 : 400 }}>
            {r.map((c, i) => (
              <Text key={`${body.head[i]}${i}`} style={[s.cell, width(i)]}>
                {plain(c)}
              </Text>
            ))}
          </View>
        ))}
      </View>
    );
  }
  return <Chart body={body} look={look} />;
}

const DASH = ["", "5 3", "2 2", "7 3 2 3"];
function Chart({ body, look }: { body: Extract<Block["body"], { type: "line" }>; look: Branding }) {
  const H = 170,
    left = 30,
    bottom = 18,
    top = 8;
  const days = [...new Set(body.series.flatMap((x) => x.points.map((p) => p.day)))].sort();
  const all = body.series.flatMap((x) => x.points.flatMap((p) => (p.value === null ? [] : [p.value])));
  const most = Math.max(...all, 0),
    least = Math.min(...all, 0);
  const max = body.format === "score" ? 100 : body.format === "percent" ? (most > 0.6 ? 1 : most > 0.3 ? 0.6 : 0.3) : Math.max(1, Math.ceil(most));
  const min = least < 0 ? -1 : 0;
  const x = (d: string) => left + (days.indexOf(d) / Math.max(1, days.length - 1)) * (W - left - 4);
  const y = (v: number) => top + (1 - (v - min) / (max - min)) * (H - top - bottom);
  const show = (v: number) => (body.format === "percent" ? `${Math.round(v * 100)}%` : String(Math.round(v * 10) / 10));
  const lines = body.series.map((l, i) => ({ ...l, colour: l.own ? look.accent : brand.series[Math.min(i, brand.series.length - 1)], dash: l.own ? "" : DASH[(i - 1 + DASH.length) % DASH.length] }));
  const own = lines.find((l) => l.own);
  const band = own?.points.filter((p) => p.low !== undefined && p.high !== undefined && p.value !== null) ?? [];
  const path = (pts: { day: string; value: number | null }[]) => {
    let pen = "M";
    return pts
      .flatMap((p) => {
        if (p.value === null) {
          pen = "M";
          return [];
        }
        const step = `${pen}${x(p.day).toFixed(1)} ${y(p.value).toFixed(1)}`;
        pen = "L";
        return [step];
      })
      .join(" ");
  };
  return (
    <View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 6 }}>
        {lines.map((l) => (
          <View key={l.name} style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Svg width={18} height={6}>
              <Line x1={0} y1={3} x2={18} y2={3} stroke={l.colour} strokeWidth={l.own ? 2.4 : 1.4} strokeDasharray={l.dash || undefined} />
            </Svg>
            <Text style={{ fontSize: 9, fontWeight: l.own ? 600 : 400 }}>{plain(l.name)}</Text>
          </View>
        ))}
      </View>
      <Svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
        {[min, (min + max) / 2, max].map((v) => (
          <G key={v}>
            <Line x1={left} x2={W} y1={y(v)} y2={y(v)} stroke={brand.mist} strokeWidth={0.75} />
            <Text x={0} y={y(v) + 3} style={{ fontSize: 8, fill: brand.muted }}>
              {show(v)}
            </Text>
          </G>
        ))}
        {body.notes
          .filter((n) => days.includes(n.day))
          .map((n) => (
            <Line key={`${n.day}${n.text}`} x1={x(n.day)} x2={x(n.day)} y1={top} y2={H - bottom} stroke={brand.muted} strokeWidth={0.5} strokeDasharray="2 2" />
          ))}
        {band.length > 1 ? (
          <Polygon
            points={[...band.map((p) => `${x(p.day)},${y(p.high as number)}`), ...[...band].reverse().map((p) => `${x(p.day)},${y(p.low as number)}`)].join(" ")}
            fill={look.accent}
            fillOpacity={0.12}
          />
        ) : null}
        {[...lines].reverse().map((l) => (
          <Path key={l.name} d={path(l.points)} stroke={l.colour} strokeWidth={l.own ? 2.2 : 1.2} strokeDasharray={l.dash || undefined} fill="none" />
        ))}
        {days.length ? (
          <>
            <Text x={left} y={H - 4} style={{ fontSize: 8, fill: brand.muted }}>
              {shortDate(days[0])}
            </Text>
            <Text x={W - 2} y={H - 4} textAnchor="end" style={{ fontSize: 8, fill: brand.muted }}>
              {shortDate(days[days.length - 1])}
            </Text>
          </>
        ) : null}
      </Svg>
      {body.notes.length ? <Text style={{ fontSize: 8, color: brand.muted, marginTop: 2 }}>{plain(body.notes.map((n) => `${shortDate(n.day)}: ${n.text}`).join(". "))}</Text> : null}
    </View>
  );
}
