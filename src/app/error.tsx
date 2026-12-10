"use client";
// What a player sees when a page throws. The message and the stack stay in the server log: the
// player gets a plain sentence, a "Try again" button, a way home, and a reference to quote. The
// reference is Next's digest, which src/instrumentation.ts logs with the stack (design doc 78).
import Link from "next/link";
import { useEffect } from "react";
import { sendBrowserError } from "@/app/_components/report-browser-error";
import { Button, buttonClass } from "@/ui/button";
import { PageMessage } from "@/ui/page-message";

export default function RouteError(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  const { error, retry } = props;
  useEffect(() => {
    // Errors with a digest were already captured on the server by src/instrumentation.ts.
    if (error.digest === undefined) sendBrowserError(error);
  }, [error]);
  return (
    <PageMessage
      title="Something went wrong"
      actions={
        <>
          <Button onClick={() => retry()}>Try again</Button>
          <Link href="/" className={buttonClass({ variant: "secondary" })}>
            Go home
          </Link>
        </>
      }
    >
      This page could not be shown. Trying again often works; if it does not, come back a little
      later.
      {error.digest !== undefined && (
        <span className="mt-3 block">
          If you tell the admin, quote reference <span className="font-mono">{error.digest}</span>.
        </span>
      )}
    </PageMessage>
  );
}
