import { OpenAPIHono, z } from "@hono/zod-openapi";
import type { AppEnv } from "./context";
import { badRequest } from "./lib/errors";
import { ApiErrorBody } from "./schemas";

/*
 * Every route is declared with createRoute(): the same zod schemas validate
 * the request and describe it in /api/openapi.json, so the document cannot
 * drift from what the server accepts.
 */

type Issue = z.core.$ZodIssue;

const where = (i: Issue) => i.path.map(String).join(".") || "body";

function describeIssue(i: Issue): string {
  const at = where(i);
  switch (i.code) {
    case "invalid_type":
      return /received undefined/.test(i.message) ? `${at} is required` : `${at} must be ${i.expected === "int" ? "a whole number" : `a ${i.expected}`}`;
    case "too_small":
      return i.origin === "string" ? `${at} must be at least ${i.minimum} characters`
        : i.origin === "array" ? `${at} must have at least ${i.minimum} items` : `${at} must be at least ${i.minimum}`;
    case "too_big":
      return i.origin === "string" ? `${at} must be at most ${i.maximum} characters`
        : i.origin === "array" ? `${at} must have at most ${i.maximum} items` : `${at} must be at most ${i.maximum}`;
    case "invalid_format":
      return `${at} has an invalid format`;
    case "invalid_value":
      return `${at} must be one of ${i.values.map(String).join(", ")}`;
    default:
      return `${at}: ${i.message}`;
  }
}

/** Turns a failed request validation into the API's usual `{ error, message }`. */
export function validationError(error: z.ZodError) {
  const first = error.issues[0];
  if (!first) return badRequest("invalid_field", "Invalid request");
  if (first.path.length === 0 && first.code === "invalid_type") return badRequest("invalid_body", "Expected a JSON object");
  return badRequest("invalid_field", describeIssue(first));
}

export const newRouter = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result) => {
      if (!result.success) throw validationError(result.error);
    },
  });

// ---- pieces shared by route declarations ----

export const USERNAME_RE = /^[A-Za-z0-9_.-]{2,32}$/;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

/** Who may call: nobody in particular, a browser session, or a session or an API key. */
type Security = Record<string, string[]>[];
export const SECURITY: Record<"none" | "session" | "any", Security> = {
  none: [],
  session: [{ session: [] }],
  any: [{ session: [] }, { apiKey: [] }],
};

export const jsonBody = <T extends z.ZodType>(schema: T, description?: string) => ({
  required: true,
  description,
  content: { "application/json": { schema } },
});

export const jsonResponse = <T extends z.ZodType>(schema: T, description = "OK") => ({
  description,
  content: { "application/json": { schema } },
});

const ERROR_TEXT = {
  400: "Invalid request (invalid_field, invalid_body, …)",
  401: "Not signed in, or the API key is invalid, revoked or expired",
  403: "Signed in, but not allowed",
  404: "Not found, or not visible to the caller",
  409: "Conflicts with existing data",
  413: "Too large",
  429: "Too many attempts",
} as const;

/** The error responses a route may give, all `{ error, message }`. */
export function errors(...codes: (keyof typeof ERROR_TEXT)[]) {
  const out: Record<number, { description: string; content: { "application/json": { schema: typeof ApiErrorBody } } }> = {};
  for (const code of codes) out[code] = { description: ERROR_TEXT[code], content: { "application/json": { schema: ApiErrorBody } } };
  return out;
}

/** A path parameter, e.g. `pathParam("id")` for `/users/{id}`. */
export const pathParam = (description: string) => z.string().min(1).max(128).openapi({ description });

/** Optional text that may also be sent as null or "", read as "". */
export const optText = (max: number) => z.string().max(max).nullish();

export { z };

/** Serves the OpenAPI 3.1 document at /api/openapi.json, built from the routes registered on `api`. */
export function describeApi(api: ReturnType<typeof newRouter>, version: string) {
  api.openAPIRegistry.registerComponent("securitySchemes", "session", {
    type: "apiKey", in: "cookie", name: "chipmunk_session",
    description: "The web app's session cookie. Writes must come from the same origin.",
  });
  api.openAPIRegistry.registerComponent("securitySchemes", "apiKey", {
    type: "http", scheme: "bearer",
    description: "An API key, `Authorization: Bearer sk-chipmunk-…`. Get one with `chipmunk login` or on the Agent access page.",
  });
  api.doc31("/openapi.json", openApiInfo(version));
}

export const openApiInfo = (version: string) => ({
  openapi: "3.1.0",
  info: {
    title: "Chipmunk API",
    version,
    description: "The HTTP API of Chipmunk, a self-hosted knowledge base for AI agents. "
      + "Errors are `{ error, message }`; decide by `error` (see docs/errors.md), `message` is for people.",
    license: { name: "MIT", identifier: "MIT" },
  },
  servers: [{ url: "/api" }],
  tags: [
    { name: "System", description: "Health and first-run setup" },
    { name: "Accounts", description: "Signing in, your account, and admins managing accounts" },
    { name: "API keys", description: "Keys for agents and the CLI" },
    { name: "CLI login", description: "How `chipmunk login` gets a key: loopback + PKCE, or a device code" },
    { name: "Groups", description: "Departments and teams" },
    { name: "Knowledge bases", description: "Knowledge bases, their members, and adding documents" },
    { name: "Documents", description: "Reading, changing and finding documents" },
    { name: "Audit", description: "The append-only audit log" },
  ],
});
