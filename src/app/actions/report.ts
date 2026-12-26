"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { FormState } from "@/components/form";
import { act, clientIp, lines, num, str, strs } from "@/lib/action";
import { isProduction } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { markRead, saveRule } from "@/services/alerts";
import { requireProject } from "@/services/auth";
import { saveBranding, setReportDomain, verifyReportDomain } from "@/services/branding";
import { hideChecklist } from "@/services/checklist";
import { assertCanWrite } from "@/services/context";
import { createDashboard, removeDashboard, saveDashboard, saveView } from "@/services/dashboards";
import { stopMarketing } from "@/services/leads";
import { pitchTo } from "@/services/organisations";
import { buildRun, lastPeriod, removeReport, report, saveBrief, saveReport, sendNow, stopReport } from "@/services/reports";
import { createShare, revokeShare, unlockShare } from "@/services/shares";

const ctxOf = async (projectId: string) => (await requireProject(projectId)).ctx;
const at = (projectId: string, path = "") => `/p/${projectId}/reports${path}`;

// ---------- dashboards ----------
export async function newDashboard(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    redirect(at(projectId, `/${await createDashboard(await ctxOf(projectId), str(f, "name"), str(f, "template"))}`));
  });
}
export async function keepDashboard(projectId: string, id: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    let config: unknown;
    try {
      config = JSON.parse(str(f, "config"));
    } catch {
      throw new UserError("Something in that layout was not right. Reload the page and try again.");
    }
    await saveDashboard(await ctxOf(projectId), id, str(f, "name"), config);
    revalidatePath(at(projectId), "layout");
    redirect(at(projectId, `/${id}`));
  });
}
export async function dropDashboard(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await removeDashboard(await ctxOf(projectId), id);
    revalidatePath(at(projectId), "layout");
    redirect(at(projectId));
  });
}
export async function keepView(projectId: string, page: string, query: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await saveView(await ctxOf(projectId), str(f, "name"), page, query);
    revalidatePath(`/p/${projectId}/${page}`);
  }, "View saved.");
}
export async function dropView(projectId: string, page: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await removeDashboard(await ctxOf(projectId), id);
    revalidatePath(`/p/${projectId}/${page}`);
  }, "View removed.");
}

// ---------- shared links ----------
export async function shareIt(projectId: string, dashboardId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const secret = await createShare(await ctxOf(projectId), dashboardId, {
      name: str(f, "name"),
      days: str(f, "days") ? num(f, "days") : null,
      password: str(f, "password"),
      showRevenue: str(f, "revenue") === "1",
    });
    revalidatePath(at(projectId), "layout");
    return { ok: "Link made. Anyone who has it can see this dashboard.", secret };
  });
}
export async function unshare(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await revokeShare(await ctxOf(projectId), id);
    revalidatePath(at(projectId), "layout");
  }, "That link no longer works.");
}
export async function unlock(secret: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const pass = await unlockShare(secret, str(f, "password"), await clientIp());
    (await cookies()).set("share_pass", pass, { httpOnly: true, sameSite: "lax", secure: isProduction(), path: `/s/${secret}`, maxAge: 86_400 });
    redirect(`/s/${secret}`);
  });
}

// ---------- reports ----------
export async function keepReport(projectId: string, id: string | null, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const saved = await saveReport(
      await ctxOf(projectId),
      {
        name: str(f, "name"),
        sections: strs(f, "sections"),
        cadence: str(f, "cadence"),
        recipients: lines(str(f, "recipients")),
        intro: str(f, "intro"),
        includeRevenue: str(f, "revenue") === "1",
        attachPdf: str(f, "pdf") === "1",
        enabled: str(f, "enabled") === "1",
        filter: Object.fromEntries(["topic", "tag", "country", "branded"].flatMap((k) => (str(f, k) ? [[k, str(f, k)]] : []))),
      },
      id ?? undefined,
    );
    revalidatePath(at(projectId), "layout");
    if (!id) redirect(at(projectId, `?view=reports&open=${saved}#r-${saved}`));
  });
}
export async function dropReport(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await removeReport(await ctxOf(projectId), id);
    revalidatePath(at(projectId), "layout");
  }, "Report removed.");
}
export async function sendReportNow(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const ok = await sendNow(await ctxOf(projectId), id);
    revalidatePath(at(projectId));
    return { ok };
  });
}
export async function makePdf(projectId: string, id: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    assertCanWrite(ctx);
    const r = await report(ctx, id);
    const run = await buildRun(ctx, r, lastPeriod(r.cadence), true);
    redirect(`/api/reports/${run.id}?project=${projectId}`);
  });
}
export async function keepBrief(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await saveBrief(await ctxOf(projectId), lines(str(f, "recipients")), str(f, "enabled") === "1");
    revalidatePath(at(projectId));
  });
}
export async function stopEmails(t: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    if (await stopMarketing(t)) return { ok: "Done. We will not send you tips or offers again." };
    const name = await stopReport(t);
    if (!name) throw new UserError("That link has expired. Reply to the email and we will take you off the list.");
    return { ok: `Done. You will not get “${name}” again.` };
  });
}

// ---------- alerts ----------
export async function keepRule(projectId: string, kind: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    await saveRule(await ctxOf(projectId), kind, { enabled: str(f, "enabled") === "1", channels: strs(f, "channels"), emails: lines(str(f, "emails")), threshold: num(f, "threshold") });
    revalidatePath(at(projectId));
  });
}
export async function readAlerts(projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await markRead(await ctxOf(projectId));
    revalidatePath(`/p/${projectId}`, "layout");
  }, "All marked as read.");
}

// ---------- your brand on reports ----------
export async function keepBranding(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const file = f.get("logo");
    await saveBranding(await ctxOf(projectId), {
      primary: str(f, "primary"),
      accent: str(f, "accent"),
      headingFont: str(f, "headingFont"),
      bodyFont: str(f, "bodyFont"),
      cover: str(f, "cover"),
      sender: str(f, "sender"),
      replyTo: str(f, "replyTo"),
      hidePoweredBy: str(f, "hidePoweredBy") === "1",
      logo: str(f, "removeLogo") === "1" ? null : file instanceof File && file.size ? new Uint8Array(await file.arrayBuffer()) : undefined,
    });
    revalidatePath(`/p/${projectId}/settings/branding`);
  });
}
export async function keepDomain(projectId: string, _: FormState, f: FormData): Promise<FormState> {
  return act(async () => {
    const ctx = await ctxOf(projectId);
    if (str(f, "do") === "verify") {
      const ok = await verifyReportDomain(ctx);
      revalidatePath(`/p/${projectId}/settings/branding`);
      return { ok };
    }
    await setReportDomain(ctx, str(f, "do") === "remove" ? "" : str(f, "domain"));
    revalidatePath(`/p/${projectId}/settings/branding`);
  });
}
export async function movePitch(projectId: string, to: "client" | "extend", _: FormState, __: FormData): Promise<FormState> {
  return act(
    async () => {
      await pitchTo(await ctxOf(projectId), to);
      revalidatePath(`/p/${projectId}`, "layout");
    },
    to === "client" ? "This is now a client project, and daily checks carry on." : "Tracking will run for another two weeks.",
  );
}
export async function putAwayChecklist(projectId: string, _: FormState, __: FormData): Promise<FormState> {
  return act(async () => {
    await hideChecklist(await ctxOf(projectId));
    revalidatePath(`/p/${projectId}`);
  });
}
