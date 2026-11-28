import type { Context } from "hono";
import type { KeyScope } from "@chipmunk/sdk";
import type { Config } from "./config";
import type { DB } from "./db";
import type { Logger } from "./lib/log";
import type { RateLimiter } from "./lib/ratelimit";
import type { UserRow } from "./store/users";

export interface Principal {
  user: UserRow;
  via: "session" | "key";
  /** Set when authenticated by an API key. */
  scope: KeyScope | null;
  keyId: string | null;
  /** The key may only reach the knowledge bases listed for it (api_key_kbs). */
  kbLimited: boolean;
  sessionHash: string | null;
}

export interface Deps {
  db: DB;
  config: Config;
  /** One-time code that lets the first visitor create the admin; null once someone has. */
  setup: { token: string | null };
  loginLimiter: RateLimiter;
  log: Logger;
  startedAt: Date;
  wemmBusy: boolean;
}

export type AppEnv = { Variables: { deps: Deps; principal: Principal | null; requestId: string } };
export type Ctx = Context<AppEnv>;
