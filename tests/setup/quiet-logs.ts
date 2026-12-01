// Loaded by the unit and integration test projects (vitest.config.ts). Code under test logs as
// it would in production (design doc 78); the lines would only bury the test report. A test that
// checks logging configures its own destination, or passes a `recordingLogger()`.
import { configureLogging } from "@/shared/logger";

configureLogging({ level: "silent", output: "json" });
