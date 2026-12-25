const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const PHONE = /(?<![\p{L}\p{N}.£$€])(?:\+\d{1,3}[\s().-]*|\(?0)\d(?:[\s().-]*\d){7,12}(?![\p{L}\p{N}])/gu;
const CARD = /(?<!\d)(?:\d[ -]?){13,19}(?!\d)/g;
const NI = /\b[A-CEGHJ-PR-TW-Z]{2}\s?\d{2}\s?\d{2}\s?\d{2}\s?[A-D]\b/gi;
const IBAN = /\b[A-Z]{2}\d{2}(?:\s?[A-Z0-9]{4}){3,7}\b/g;
const ADDRESS = /\b\d{1,4}[a-z]?\s+(?:\p{Lu}[\p{L}'-]+\s+){1,3}(?:Street|St|Road|Rd|Avenue|Ave|Lane|Ln|Close|Drive|Dr|Way|Crescent|Terrace|Court|Gardens|Place|Boulevard|Blvd)\b/gu;
const SELF = /\b(?:my name is|i am called|i'm called)\s+\p{L}+/iu;

const luhn = (v: string): boolean => {
  const d = v.replace(/\D/g, "");
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) n = n > 4 ? n * 2 - 9 : n * 2;
    sum += n;
  }
  return d.length >= 13 && sum % 10 === 0;
};
const RULES: { name: string; label: string; re: RegExp; ok?: (m: string) => boolean }[] = [
  { name: "an email address", label: "[email]", re: EMAIL },
  { name: "a bank card number", label: "[card]", re: CARD, ok: luhn },
  { name: "a bank account number", label: "[account]", re: IBAN },
  { name: "a phone number", label: "[phone]", re: PHONE },
  { name: "a National Insurance number", label: "[id]", re: NI },
  { name: "a street address", label: "[address]", re: ADDRESS },
];
/** What kind of personal data a prompt seems to hold, or null. Used to refuse it. */
export function findPersonalData(text: string): string | null {
  for (const r of RULES) for (const m of text.matchAll(r.re)) if (!r.ok || r.ok(m[0])) return r.name;
  return SELF.test(text) ? "someone's name" : null;
}
/** Runs on everything sent to a language model. */
export function redact(text: string): string {
  let out = text;
  for (const r of RULES) out = out.replace(r.re, (m) => (!r.ok || r.ok(m) ? r.label : m));
  return out;
}
