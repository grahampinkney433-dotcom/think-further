import { type NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/env";
import { safeNext } from "@/lib/next";
import { authClient } from "@/lib/supabase";

/** Google and single sign-on come back here. */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  if (code) {
    const { error } = await (await authClient()).auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(appUrl(safeNext(request.nextUrl.searchParams.get("next"))));
  }
  return NextResponse.redirect(appUrl("/login?problem=link"));
}
