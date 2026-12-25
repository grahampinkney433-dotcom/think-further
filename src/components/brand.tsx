import { readFileSync } from "node:fs";
import { join } from "node:path";

const load = (name: string) => readFileSync(join(process.cwd(), "brand/logo", `${name}.svg`), "utf8");
const files = { dark: load("alugence-lockup-dark-bg"), light: load("alugence-lockup-light-bg"), mark: load("alugence-mark") };

/** The official lockup, inlined so it picks up the self-hosted Space Grotesk. The file itself is never changed. */
export function Lockup({ on = "auto", height = 32, product = false }: { on?: "dark" | "light" | "auto"; height?: number; product?: boolean }) {
  const svg = (name: keyof typeof files) => (
    <span aria-hidden="true" className="block [&>svg]:h-full [&>svg]:w-auto" style={{ height, marginRight: product ? -height * 1.65 : 0 }} dangerouslySetInnerHTML={{ __html: files[name] }} />
  );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="sr-only">Alugence</span>
      {on === "auto" ? (
        <>
          <span className="only-light">{svg("light")}</span>
          <span className="only-dark">{svg("dark")}</span>
        </>
      ) : (
        svg(on)
      )}
      {product && <span className="font-display text-base font-medium">AI Visibility</span>}
    </span>
  );
}
