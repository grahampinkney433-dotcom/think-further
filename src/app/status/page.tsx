import type { Metadata } from "next";
import { PublicPage } from "@/components/public-page";
import { Badge, Card, Notice, Stack } from "@/components/ui";
import { ago, dateTime } from "@/lib/format";
import { engineHealth, jobHealth, type State, statusNote } from "@/services/health";

export const metadata: Metadata = { title: "Status" };
export const dynamic = "force-dynamic";
const TONE = { working: "good", slow: "warn", down: "bad" } as const;
const WORD = { working: "Working", slow: "Slow", down: "Not working" };

function Row({ name, state, detail }: { name: string; state: State; detail?: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <span>
        {name}
        {detail && <span className="block text-sm text-muted">{detail}</span>}
      </span>
      <Badge tone={TONE[state]}>{WORD[state]}</Badge>
    </li>
  );
}
export default async function Status() {
  const checked = await Promise.all([jobHealth(), engineHealth(), statusNote()]).catch(() => null);
  if (!checked)
    return (
      <PublicPage title="Status">
        <Notice tone="bad" title="We cannot reach our database">
          The app is not working. We are looking into it.
        </Notice>
      </PublicPage>
    );
  const [jobs, engines, note] = checked;
  const late = (...ids: string[]) => (jobs.some((j) => ids.includes(j.id) && j.late) ? "slow" : "working");
  const parts: { name: string; state: State }[] = [
    { name: "App and sign-in", state: "working" },
    { name: "Daily checks", state: late("schedule", "submit", "poll") },
    { name: "Reading answers", state: late("judge") },
    { name: "Reports and emails", state: late("reports") },
  ];
  const ok = [...parts, ...engines].every((x) => x.state === "working");
  return (
    <PublicPage title="Status" intro={`Checked ${dateTime(new Date())}`}>
      <Stack>
        {note && (
          <Notice tone="warn" title="Note from the team">
            {note}
          </Notice>
        )}
        {ok && !note && <Notice tone="good" title="Everything is working" />}
        <Card title="The service">
          <ul className="divide-y divide-line">
            {parts.map((x) => (
              <Row key={x.name} {...x} />
            ))}
          </ul>
        </Card>
        <Card title="AI assistants we track" note="From our own scheduled checks over the last 24 hours. An assistant can be slow here and fine for everyone else.">
          <ul className="divide-y divide-line">
            {engines.map((e) => (
              <Row key={e.engine} name={e.name} state={e.state} detail={e.lastAnswer ? `Last answer ${ago(e.lastAnswer)}` : "No checks in the last 24 hours"} />
            ))}
          </ul>
        </Card>
      </Stack>
    </PublicPage>
  );
}
