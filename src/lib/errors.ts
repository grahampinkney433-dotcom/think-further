/** An error whose message is safe and useful to show to the person using the app. */
export class UserError extends Error {
  constructor(
    message: string,
    readonly status = 400,
    readonly code = "bad_request",
  ) {
    super(message);
    this.name = "UserError";
  }
}
export const notFound = (what: string) => new UserError(`${what} was not found.`, 404, "not_found");
export const forbidden = (message = "You do not have permission to do that.") => new UserError(message, 403, "forbidden");
export const paymentRequired = (message: string) => new UserError(message, 402, "payment_required");
export const quotaReached = (message: string) => new UserError(message, 429, "quota_reached");
export const notConnected = (what: string) => new UserError(`${what} is not connected yet.`, 503, "not_connected");
export const messageOf = (e: unknown): string => (e instanceof UserError ? e.message : "Something went wrong at our end. Please try again.");
