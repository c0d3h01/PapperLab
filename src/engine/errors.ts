/** Errors a person can act on. `code` is stable; `message` is shown as-is. */
export class ToolError extends Error {
  constructor(
    readonly code: ToolErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ToolError";
  }
}

export type ToolErrorCode =
  | "password_required"
  | "password_wrong"
  | "invalid_input"
  | "unsupported"
  | "not_pdf"
  | "damaged"
  | "empty"
  | "network"
  | "rate_limited"
  | "cancelled"
  | "too_large";

export const needPassword = (wrong: boolean) =>
  new ToolError(
    wrong ? "password_wrong" : "password_required",
    wrong ? "That password did not open the file. Check it and try again." : "This PDF is password-protected. Enter its password to continue.",
  );

export const invalid = (message: string) => new ToolError("invalid_input", message);

export function throwIfAborted(signal: AbortSignal) {
  if (signal.aborted) throw new ToolError("cancelled", "Cancelled.");
}

/** Serialisable shape for crossing the worker boundary. */
export interface SerializedError {
  name: string;
  code?: string;
  message: string;
}

export function serializeError(error: unknown): SerializedError {
  if (error instanceof ToolError) return { name: error.name, code: error.code, message: error.message };
  if (error instanceof Error) return { name: error.name, message: error.message };
  return { name: "Error", message: String(error) };
}

export function deserializeError(e: SerializedError): Error {
  if (e.code) return new ToolError(e.code as ToolErrorCode, e.message);
  const err = new Error(e.message);
  err.name = e.name;
  return err;
}
