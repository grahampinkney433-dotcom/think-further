"use client";
import { Button } from "@/components/ui";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main id="main" className="grid min-h-[60dvh] place-items-center p-6 text-center">
      <div>
        <h1 className="text-3xl">Something went wrong at our end</h1>
        <p className="mt-2 text-muted">Your data is safe. Try again, and tell us if it keeps happening.</p>
        {error.digest && <p className="mt-2 font-mono text-sm text-muted">Reference {error.digest}</p>}
        <div className="mt-6">
          <Button type="button" onClick={reset}>
            Try again
          </Button>
        </div>
      </div>
    </main>
  );
}
