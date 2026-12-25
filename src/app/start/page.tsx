import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { SearchParams } from "@/lib/next";
import { requireUser, workspacesOf } from "@/services/auth";

/** Sends people to the right first page: their project, or setup if they have none. */
export default async function Start({ searchParams }: { searchParams: SearchParams }) {
  const user = await requireUser();
  const q = Object.entries(await searchParams).filter((e): e is [string, string] => typeof e[1] === "string");
  const after = (await cookies()).get("after_signup")?.value;
  if (after && after !== "/start" && !q.length) redirect(after.startsWith("/start?") ? `/onboarding?${after.slice(7)}` : after);
  const spaces = await workspacesOf(user.id);
  const mine = spaces.filter((w) => !w.is_demo);
  const agency = user.homeRole === "agency" && mine.find((w) => w.projects.length > 1);
  if (agency) redirect(`/o/${agency.id}/overview`);
  const project = mine.flatMap((w) => w.projects)[0];
  redirect(project ? `/p/${project.id}` : `/onboarding${q.length ? `?${new URLSearchParams(q)}` : ""}`);
}
