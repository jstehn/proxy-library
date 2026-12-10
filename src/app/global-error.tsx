"use client";

import { useEffect } from "react";
import { sendBrowserError } from "@/app/_components/report-browser-error";

export default function GlobalError(props: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const { error, reset } = props;
  useEffect(() => {
    if (error.digest === undefined) sendBrowserError(error);
  }, [error]);

  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-sm opacity-80">
          The page could not be shown. Trying again often works.
          {error.digest !== undefined && (
            <span className="mt-2 block font-mono text-xs">Reference: {error.digest}</span>
          )}
        </p>
        <button
          type="button"
          onClick={() => reset()}
          className="rounded border px-4 py-2 text-sm font-medium"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
