// Client-side error capture (design doc 78, §5 step 4). Runs before hydration so uncaught
// browser errors and unhandled rejections reach Admin → Diagnostics.
import { sendBrowserError } from "@/app/_components/report-browser-error";

if (typeof window !== "undefined") {
  window.addEventListener("error", (event) => {
    try {
      sendBrowserError(event.error ?? event.message);
    } catch {
      // Never interfere with the page.
    }
  });

  window.addEventListener("unhandledrejection", (event) => {
    try {
      sendBrowserError(event.reason);
    } catch {
      // Never interfere with the page.
    }
  });
}
