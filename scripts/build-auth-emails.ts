/** Writes the branded HTML that Supabase Auth sends. Paste each file into Supabase, or point a self-hosted server at it. */
import { writeFileSync } from "node:fs";
import { layout } from "../src/providers/email/layout";

process.env.APP_URL = "{{ .SiteURL }}";
const link = (type: string, next: string) => `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=${type}&next=${next}`;
const ignore = "If you did not ask for this, you can ignore this email.";
const files = {
  confirmation: {
    heading: "Confirm your email",
    intro: "One click and your account is ready. The link works for 24 hours.",
    button: { label: "Confirm my email", url: link("email", "/start") },
    footer: ignore,
  },
  recovery: {
    heading: "Choose a new password",
    intro: "Use this link to set a new password. It works for one hour.",
    button: { label: "Set a new password", url: link("recovery", "/account/password") },
    footer: ignore,
  },
  magic_link: { heading: "Your sign-in link", intro: "Use this link to sign in. It works once.", button: { label: "Sign in", url: link("magiclink", "/start") }, footer: ignore },
  email_change: {
    heading: "Confirm your new email",
    intro: "Confirm this address to finish changing the email on your account.",
    button: { label: "Confirm new email", url: link("email_change", "/start") },
    footer: ignore,
  },
};
for (const [name, content] of Object.entries(files)) writeFileSync(`brand/auth-emails/${name}.html`, layout(content).replaceAll("&amp;", "&"));
console.log(`Wrote ${Object.keys(files).length} auth emails to brand/auth-emails.`);
