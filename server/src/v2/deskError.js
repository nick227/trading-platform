// One error shape for the v2 desk API. A DeskError carries { statusCode, code, details }; the routes turn it into
// { error: { code, message, ...details } } with errorResponse(), so a new error kind needs no change to the routes.
// The desk's error classes (SymbolError, EventError, SettingsError, …) extend it and keep their own fields.

export class DeskError extends Error {
  constructor(message, code, statusCode = 400, details = null) {
    super(message)
    this.code = code
    this.statusCode = statusCode
    this.details = details
  }
}

/** The HTTP reply for an error, or null when the caller should rethrow it (a 500). */
export function errorResponse(err) {
  if (err instanceof DeskError) return { statusCode: err.statusCode, body: { error: { code: err.code, message: err.message, ...(err.details ?? {}) } } }
  if (err?.statusCode === 400) return { statusCode: 400, body: { error: { code: 'BAD_REQUEST', message: err.message } } }
  return null
}
