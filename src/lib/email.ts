import { UserError } from "./errors";

/** One spelling of an address, or a plain message. */
export function cleanEmail(v: string): string {
  const email = v.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(email)) throw new UserError("Enter a valid email address.");
  return email;
}
