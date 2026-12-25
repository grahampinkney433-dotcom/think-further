import type { Metadata } from "next";
import { setDailyCap, setKillSwitch } from "@/app/actions/admin";
import { ActionForm, Submit } from "@/components/form";
import { Simple } from "@/components/shell";
import { Badge, Card, Field, Grid, Input, Notice, PageHeader, Stack, Stat, Table, Td } from "@/components/ui";
import { ago, dateTime, money, number, percent } from "@/lib/format";
import { costByEngine, failures, funnel, platformState, tenants } from "@/services/admin";
import { requirePlatformAdmin } from "@/services/auth";

export const metadata: Metadata = { title: "Platform admin" };
const usd = (v: number, digits = 2) => `$${v.toFixed(digits)}`;
export default async function Admin() {
  await requirePlatformAdmin();
  const [rows, costs, fails, f, state] = await Promise.all([tenants(), costByEngine(), failures(), funnel(), platformState()]);
  const revenue = rows.reduce((s, r) => s + r.revenue, 0);
  const spend = rows.reduce((s, r) => s + r.cost + r.fee, 0);
  return (
    <Simple wide>
      <PageHeader eyebrow="Alugence staff only" title="Platform admin" intro="Costs are from the ledger, last 30 days. Revenue is plan list price in dollars, before tax." />
      <Stack>
        {state.kill && (
          <Notice tone="bad" title="The kill switch is on">
            No outside calls are being made. Tracking is stopped for everyone.
          </Notice>
        )}
        <Grid cols={4}>
          <Stat label="Monthly revenue" value={money(revenue, "usd")} detail={`${f.paying} paying, ${f.trials} on trial`} />
          <Stat label="Gross margin" value={revenue ? percent((revenue - spend) / revenue) : "No revenue"} detail="After provider costs and assumed card fees" />
          <Stat label="Spent today" value={usd(Number(f.spent_today))} detail={`Daily cap ${usd(state.cap, 0)}`} />
          <Stat
            label="Trial conversion"
            value={Number(f.ever_trialled) ? percent(Number(f.converted) / Number(f.ever_trialled)) : "No trials"}
            detail={`${f.churned} cancelled in 30 days, ${f.signups} sign-ups, ${f.snapshots} snapshots`}
          />
        </Grid>
        <Grid>
          <Card title="Kill switch" note="Stops every paid outside call at once.">
            <ActionForm action={setKillSwitch}>
              <input type="hidden" name="on" value={state.kill ? "0" : "1"} />
              <Submit variant={state.kill ? "primary" : "danger"} confirm={state.kill ? undefined : "Stop all tracking and paid calls for every customer?"}>
                {state.kill ? "Turn spending back on" : "Stop all spending"}
              </Submit>
            </ActionForm>
          </Card>
          <Card title="Daily spend cap">
            <ActionForm action={setDailyCap} className="flex items-end gap-3">
              <Field label="Dollars a day" name="cap">
                <Input name="cap" type="number" step="1" min={0} defaultValue={state.cap} />
              </Field>
              <Submit variant="secondary">Save</Submit>
            </ActionForm>
          </Card>
        </Grid>
        {state.alerts.length > 0 && (
          <Card title="Alerts">
            <ul className="space-y-2">
              {state.alerts.map((a) => (
                <li key={a.id}>
                  <span className="text-sm text-muted">{dateTime(a.created_at)}</span> {a.message}
                </li>
              ))}
            </ul>
          </Card>
        )}
        <Card title="Margin by workspace">
          <Table caption="Margin by workspace" head={["Workspace", "Plan", "Revenue", "Cost", "Cap", "Margin", "Answers", "Failed"]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <Td>{r.name}</Td>
                <Td>
                  {r.plan} <span className="text-muted">({r.status})</span>
                </Td>
                <Td>{usd(r.revenue, 0)}</Td>
                <Td>{usd(r.cost)}</Td>
                <Td>{r.cost > r.cap * 0.8 ? <Badge tone={r.cost > r.cap ? "bad" : "warn"}>{usd(r.cap, 0)}</Badge> : usd(r.cap, 0)}</Td>
                <Td>{r.margin === null ? "No revenue" : percent(r.margin)}</Td>
                <Td>{number(r.answers)}</Td>
                <Td>{number(r.failed)}</Td>
              </tr>
            ))}
          </Table>
        </Card>
        <Grid>
          <Card title="Cost by engine and feature">
            <Table caption="Cost by engine and feature" head={["What", "Provider", "Type", "Calls", "Cost", "Each"]}>
              {costs.map((c, i) => (
                <tr key={i}>
                  <Td>{c.what}</Td>
                  <Td>{c.provider}</Td>
                  <Td>{c.kind}</Td>
                  <Td>{number(Number(c.calls))}</Td>
                  <Td>{usd(Number(c.cost))}</Td>
                  <Td>{usd(Number(c.each), 5)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          <Card title="Failures, last 7 days">
            <Table caption="Failures by engine" head={["Engine", "Failed", "Rate", "Latest reason"]}>
              {fails.map((x) => (
                <tr key={x.engine}>
                  <Td>{x.engine}</Td>
                  <Td>{number(Number(x.failed))}</Td>
                  <Td>{Number(x.finished) ? percent(Number(x.failed) / Number(x.finished), 1) : "None yet"}</Td>
                  <Td className="max-w-xs truncate">{x.last_error}</Td>
                </tr>
              ))}
            </Table>
          </Card>
        </Grid>
        <Card title="Background jobs" note={`${f.waiting} answers waiting`}>
          <Table caption="Background jobs" head={["Job", "Last run", "Result"]}>
            {state.jobs.map((j) => (
              <tr key={j.name}>
                <Td>{j.name}</Td>
                <Td>{ago(j.started_at)}</Td>
                <Td>{j.ok === null ? "Running" : j.ok ? <Badge tone="good">Finished</Badge> : <Badge tone="bad">Failed</Badge>}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      </Stack>
    </Simple>
  );
}
