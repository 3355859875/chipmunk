import type { ApiErrorBody } from "@chipmunk/sdk";

export class ApiErr extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

/** Same-origin JSON call; the session cookie rides along. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method, headers: { accept: "application/json" } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.headers = { ...init.headers, "content-type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const res = await fetch("/api" + path, init);
  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    throw new ApiErr(res.status, "bad_response", `Server answered with something that is not JSON (HTTP ${res.status})`);
  }
  if (!res.ok) {
    const e = (data ?? {}) as ApiErrorBody;
    throw new ApiErr(res.status, e.error ?? "http_error", e.message ?? `HTTP ${res.status}`);
  }
  return data as T;
}

export const get = <T,>(path: string) => api<T>("GET", path);
export const post = <T,>(path: string, body?: unknown) => api<T>("POST", path, body ?? {});
