import type { EmailOtpType } from "@supabase/supabase-js";
import { type NextRequest, NextResponse } from "next/server";
import { appUrl } from "@/lib/env";
import { safeNext } from "@/lib/next";
import { authClient } from "@/lib/supabase";

export async function GET(request: NextRequest) {
  const q = request.nextUrl.searchParams;
  const token_hash = q.get("token_hash");
  const type = q.get("type") as EmailOtpType | null;
  if (token_hash && type) {
    const { error } = await (await authClient()).auth.verifyOtp({ token_hash, type });
    if (!error) return NextResponse.redirect(appUrl(safeNext(q.get("next"))));
  }
  return NextResponse.redirect(appUrl("/login?problem=link"));
}
