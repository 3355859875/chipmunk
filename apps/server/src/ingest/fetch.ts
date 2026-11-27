import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/*
 * Fetching a URL someone gave us, without letting them reach what they
 * should not: only http(s), no private, loopback or link-local addresses
 * (cloud metadata lives at 169.254.169.254) unless the server allows it,
 * every redirect checked again, a time limit and a size limit.
 * The address is checked before connecting; DNS that changes its answer
 * between the check and the connection is not defended against.
 */

export class FetchRefused extends Error {}
export class FetchFailed extends Error {}

function v4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) return v4Private(ip);
  const x = ip.toLowerCase().replace(/^\[|\]$/g, "");
  const mapped = x.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return v4Private(mapped[1]!);
  return x === "::" || x === "::1" || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith("ff");
}

async function checkUrl(url: URL, allowPrivate: boolean) {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchRefused("Only http and https addresses can be imported");
  if (url.username || url.password) throw new FetchRefused("Addresses with a user name or password are not accepted");
  if (allowPrivate) return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => { throw new FetchFailed(`Cannot resolve ${host}`); })).map((a) => a.address);
  if (addrs.some(isPrivateAddress)) {
    throw new FetchRefused(`${host} is a private or local address; the server does not import from those (CHIPMUNK_IMPORT_PRIVATE_URLS)`);
  }
}

export interface Fetched {
  url: string;
  contentType: string;
  bytes: Uint8Array;
}

export async function safeFetch(raw: string, opts: { allowPrivate: boolean; maxBytes: number; timeoutMs?: number; accept?: string }): Promise<Fetched> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchRefused("Not a valid URL");
  }
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
  for (let hop = 0; hop <= 5; hop++) {
    await checkUrl(url, opts.allowPrivate);
    let res: Response;
    try {
      res = await fetch(url, {
        redirect: "manual", signal,
        headers: { "user-agent": "Chipmunk-Import/0.1 (+self-hosted knowledge base)", accept: opts.accept ?? "*/*" },
      });
    } catch (e) {
      throw new FetchFailed(`Could not fetch ${url.host}: ${(e as Error).message}`);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      url = new URL(res.headers.get("location")!, url);
      await res.body?.cancel();
      continue;
    }
    if (!res.ok) throw new FetchFailed(`${url.host} answered HTTP ${res.status}`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > opts.maxBytes) throw new FetchFailed(`The file at ${url.host} is larger than the limit`);
    // Read with a running limit: content-length may be missing or wrong.
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body ?? []) {
      size += chunk.length;
      if (size > opts.maxBytes) throw new FetchFailed(`The file at ${url.host} is larger than the limit`);
      chunks.push(chunk);
    }
    return { url: url.toString(), contentType: res.headers.get("content-type") ?? "", bytes: Buffer.concat(chunks) };
  }
  throw new FetchFailed("Too many redirects");
}
