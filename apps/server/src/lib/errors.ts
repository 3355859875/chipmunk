import type { ContentfulStatusCode } from "hono/utils/http-status";

/** An error the API reports as `{ error, message }` with its status. */
export class ApiError extends Error {
  constructor(public status: ContentfulStatusCode, public code: string, message?: string) {
    super(message ?? code);
  }
}

export const badRequest = (code: string, message?: string) => new ApiError(400, code, message);
export const unauthorized = (message = "Sign in, or send an API key") => new ApiError(401, "unauthorized", message);
export const forbidden = (message = "You may not do this") => new ApiError(403, "forbidden", message);
export const notFound = (what = "Not found") => new ApiError(404, "not_found", what);
export const conflict = (code: string, message?: string) => new ApiError(409, code, message);
