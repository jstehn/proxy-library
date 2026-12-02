// The diagnostics module's public API (design doc 78): the only file other modules and the app
// may import.
export { makeErrorRecorder, type ErrorRecorder } from "./application/error-recorder";
export {
  makeManageErrors,
  type ManageErrors,
  type SetErrorStatusError,
} from "./application/manage-errors";
export type { ErrorContext } from "./application/ports";
export type { ErrorSource } from "./domain/captured-error";
export type { ErrorStatus, StatusChange } from "./domain/error-status";
export { Fingerprint } from "./domain/fingerprint";
export type { ErrorGroupFilter, ErrorOccurrenceRow } from "./queries/error-groups";
export * as diagnosticsQueries from "./queries";
