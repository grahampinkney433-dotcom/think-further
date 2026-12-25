import { ButtonLink } from "@/components/ui";

export default function NotFound() {
  return (
    <main id="main" className="grid min-h-dvh place-items-center p-6 text-center">
      <div>
        <p className="eyebrow text-beam">404</p>
        <h1 className="mt-2 text-3xl">We could not find that page</h1>
        <p className="mt-2 text-muted">It may have moved, or you may not have access to it.</p>
        <div className="mt-6">
          <ButtonLink href="/start">Go to your home page</ButtonLink>
        </div>
      </div>
    </main>
  );
}
