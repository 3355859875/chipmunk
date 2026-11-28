import { lookup } from "node:dns/promises";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";

/* Resolve and validate every hop once, then pin the connection to those
 * addresses. Keeping the original URL for the request preserves Host, TLS
 * SNI and certificate verification. Never reuse a connection across hops. */
export class FetchRefused extends Error {}
export class FetchFailed extends Error {}

type Address = { address: string; family: 4 | 6 };
type Resolve = (host: string) => Promise<Address[]>;
const resolveHost: Resolve = async (host) => (await lookup(host, { all: true })).map((a) => ({ address: a.address, family: a.family as 4 | 6 }));

function resolveWithTimeout(host: string, resolve: Resolve, signal: AbortSignal): Promise<Address[]> {
  return new Promise((done, fail) => {
    const abort = () => fail(new Error("Timed out"));
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    resolve(host).then(done, fail).finally(() => signal.removeEventListener("abort", abort));
  });
}

function v4Private(ip: string): boolean {
  const [a, b, c] = ip.split(".").map(Number) as [number, number, number];
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    || (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    || (a === 203 && b === 0 && c === 113);
}

/** Conservative public-unicast allowlist; rejects invalid and transition addresses too. */
export function isPrivateAddress(ip: string): boolean {
  const host = ip.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  if (family === 4) return v4Private(host);
  if (family !== 6) return true;
  // URL canonicalization expands an IPv4 tail to hex and compresses zeroes.
  const canonical = new URL(`http://[${host}]/`).hostname.slice(1, -1);
  const words = canonical.split(":");
  const first = parseInt(words[0] || "0", 16);
  const second = parseInt(words[1] || "0", 16);
  // Only global unicast (2000::/3), excluding protocol assignments,
  // documentation and 6to4 tunnels which may embed a private IPv4 address.
  return (first & 0xe000) !== 0x2000
    || (first === 0x2001 && (second < 0x200 || second === 0xdb8))
    || first === 0x2002 || (first === 0x3fff && second < 0x1000);
}

async function resolveUrl(url: URL, allowPrivate: boolean, signal: AbortSignal, resolve: Resolve): Promise<Address[]> {
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new FetchRefused("Only http and https addresses can be imported");
  if (url.username || url.password) throw new FetchRefused("Addresses with a user name or password are not accepted");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const family = isIP(host);
  let addrs: Address[];
  try {
    addrs = family ? [{ address: host, family: family as 4 | 6 }] : await resolveWithTimeout(host, resolve, signal);
  } catch {
    throw new FetchFailed(`Cannot resolve ${host} or resolution timed out`);
  }
  if (!addrs.length || addrs.some((a) => isIP(a.address) !== a.family)) throw new FetchFailed(`Cannot resolve ${host}`);
  if (!allowPrivate && addrs.some((a) => isPrivateAddress(a.address))) {
    throw new FetchRefused(`${host} is a private, local or reserved address; the server does not import from those (CHIPMUNK_IMPORT_PRIVATE_URLS)`);
  }
  return addrs;
}

function connect(url: URL, addresses: Address[], signal: AbortSignal, accept: string): Promise<IncomingMessage> {
  // Node can request either a single address or all addresses, depending on
  // its family auto-selection. Both forms return only the validated answers.
  const pinned: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  };
  return new Promise((resolve, reject) => {
    const request = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = request(url, {
      agent: false, lookup: pinned, signal,
      headers: { "user-agent": "Chipmunk-Import/0.1 (+self-hosted knowledge base)", accept, "accept-encoding": "gzip, deflate, br" },
    }, resolve);
    req.on("error", reject);
    req.end();
  });
}

export interface Fetched {
  url: string;
  contentType: string;
  bytes: Uint8Array;
}

/** The resolver argument is injectable so tests can exercise DNS changes without external services. */
export async function safeFetch(raw: string, opts: { allowPrivate: boolean; maxBytes: number; timeoutMs?: number; accept?: string }, resolve: Resolve = resolveHost, open: typeof connect = connect): Promise<Fetched> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new FetchRefused("Not a valid URL");
  }
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 20_000);
  for (let hop = 0; hop <= 5; hop++) {
    const addresses = await resolveUrl(url, opts.allowPrivate, signal, resolve);
    let res: IncomingMessage;
    try {
      res = await open(url, addresses, signal, opts.accept ?? "*/*");
    } catch (e) {
      throw new FetchFailed(`Could not fetch ${url.host}: ${(e as Error).message}`);
    }
    const status = res.statusCode ?? 0;
    const location = res.headers.location;
    if (status >= 300 && status < 400 && location) {
      res.destroy();
      try { url = new URL(location, url); } catch { throw new FetchFailed("Invalid redirect address"); }
      continue;
    }
    if (status < 200 || status >= 300) {
      res.destroy();
      throw new FetchFailed(`${url.host} answered HTTP ${status}`);
    }
    const declared = Number(res.headers["content-length"] ?? 0);
    if (declared > opts.maxBytes) {
      res.destroy();
      throw new FetchFailed(`The file at ${url.host} is larger than the limit`);
    }
    const encoding = (res.headers["content-encoding"] ?? "identity").toLowerCase().trim();
    const decoder = encoding === "gzip" ? createGunzip() : encoding === "deflate" ? createInflate() : encoding === "br" ? createBrotliDecompress() : null;
    if (!decoder && encoding !== "identity") {
      res.destroy();
      throw new FetchFailed(`Unsupported content encoding from ${url.host}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
      // Count decompressed bytes too; a small compressed body can expand greatly.
      if (decoder) res.on("error", (error) => decoder.destroy(error));
      const stream = decoder ? res.pipe(decoder) : res;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > opts.maxBytes) throw new FetchFailed(`The file at ${url.host} is larger than the limit`);
        chunks.push(chunk);
      }
    } catch (e) {
      if (e instanceof FetchFailed) throw e;
      throw new FetchFailed(`Could not read ${url.host}: ${(e as Error).message}`);
    } finally {
      res.destroy();
      decoder?.destroy();
    }
    return { url: url.toString(), contentType: res.headers["content-type"] ?? "", bytes: Buffer.concat(chunks) };
  }
  throw new FetchFailed("Too many redirects");
}
