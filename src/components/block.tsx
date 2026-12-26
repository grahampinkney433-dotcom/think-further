import type { Block } from "@/services/blocks";
import { LineChart } from "./chart";
import { Badge, Card, cx, EvidenceTag, Stat, Table, Td } from "./ui";

/** Draws one block on a web page. The PDF and the emails draw the same blocks their own way. */
export function BlockView({ block: b, id }: { block: Block; id?: string }) {
  const body = b.body;
  if (body.type === "stats")
    return (
      <section aria-label={b.title} id={id} className="break-inside-avoid">
        <h2 className="text-xl">{b.title}</h2>
        {b.note && <p className="mt-1 max-w-3xl text-muted">{b.note}</p>}
        <div className={cx("mt-3 grid gap-4 sm:grid-cols-2", body.items.length > 2 && "xl:grid-cols-4")}>
          {body.items.map((i) => (
            <Stat
              key={i.label}
              label={i.label}
              value={i.value}
              evidence={i.evidence}
              detail={i.detail && (i.tone === "good" || i.tone === "bad" ? <Badge tone={i.tone}>{i.detail}</Badge> : i.detail)}
            />
          ))}
        </div>
      </section>
    );
  return (
    <Card title={b.title} note={b.note} action={b.evidence && <EvidenceTag kind={b.evidence} />} id={id}>
      {body.type === "text" ? (
        body.text.split(/\n{2,}/).map((t) => (
          <p key={t} className="mb-3 max-w-3xl whitespace-pre-line last:mb-0">
            {t}
          </p>
        ))
      ) : body.type === "empty" ? (
        <p className="text-muted">{body.text}</p>
      ) : body.type === "line" ? (
        <LineChart title={b.title} series={body.series} format={body.format} notes={body.notes} />
      ) : body.type === "table" ? (
        <Table caption={b.title} head={body.head}>
          {body.rows.map((r, n) => (
            <tr key={`${r[0]}${n}`} className={cx(body.own?.includes(n) && "bg-beam-soft font-medium")}>
              {r.map((c, i) => (
                <Td key={body.head[i]} className={i === 0 ? "min-w-40 [overflow-wrap:anywhere]" : ""}>
                  {c}
                </Td>
              ))}
            </tr>
          ))}
        </Table>
      ) : (
        <ol className="divide-y divide-line">
          {body.items.map((i, n) => (
            <li key={`${i.text}${n}`} className="py-2.5">
              {i.label && <Badge tone={i.tone}>{i.label}</Badge>}{" "}
              <span className={body.ordered ? "font-medium" : ""}>
                {body.ordered && `${n + 1}. `}
                {i.text}
              </span>
              {i.detail && <span className="mt-1 block text-muted">{i.detail}</span>}
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}
export const Blocks = ({ blocks }: { blocks: Block[] }) => (
  <div className="grid gap-6 lg:grid-cols-2">
    {blocks.map((b, i) => (
      <div key={`${b.key}${i}`} className={cx("min-w-0", (b.wide || b.body.type === "stats" || (b.body.type === "table" && b.body.head.length > 3)) && "lg:col-span-2")}>
        <BlockView block={b} />
      </div>
    ))}
  </div>
);
