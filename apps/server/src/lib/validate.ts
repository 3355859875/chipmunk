import { badRequest } from "./errors";

export const USERNAME_RE = /^[A-Za-z0-9_.-]{2,32}$/;
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,47}$/;

type Obj = Record<string, unknown>;

export function asObject(v: unknown): Obj {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw badRequest("invalid_body", "Expected a JSON object");
  return v as Obj;
}

export function str(o: Obj, key: string, opts: { min?: number; max?: number; optional?: boolean; re?: RegExp } = {}): string {
  const v = o[key];
  if (v === undefined || v === null || v === "") {
    if (opts.optional) return "";
    throw badRequest("invalid_field", `${key} is required`);
  }
  if (typeof v !== "string") throw badRequest("invalid_field", `${key} must be a string`);
  if (opts.min !== undefined && [...v].length < opts.min) throw badRequest("invalid_field", `${key} must be at least ${opts.min} characters`);
  if (opts.max !== undefined && [...v].length > opts.max) throw badRequest("invalid_field", `${key} must be at most ${opts.max} characters`);
  if (opts.re && !opts.re.test(v)) throw badRequest("invalid_field", `${key} has an invalid format`);
  return v;
}

export function oneOf<T extends string>(o: Obj, key: string, values: readonly T[], fallback?: T): T {
  const v = o[key] ?? fallback;
  if (typeof v !== "string" || !values.includes(v as T)) throw badRequest("invalid_field", `${key} must be one of ${values.join(", ")}`);
  return v as T;
}

export async function jsonBody(req: Request): Promise<Obj> {
  try {
    return asObject(await req.json());
  } catch (e) {
    if (e instanceof Error && "code" in e) throw e;
    throw badRequest("invalid_body", "Expected a JSON object");
  }
}
