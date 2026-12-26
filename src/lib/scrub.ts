/** Takes out share links, keys and email addresses that an error message may repeat, before the report leaves our servers. */
export function scrub<T>(event: T): T {
  const text = JSON.stringify(event)
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email]")
    .replace(/\b(sk|rk|pk|whsec|re|inv|alk|log|whk|s)_[\w-]{16,}/g, "[key]");
  return JSON.parse(text) as T;
}
