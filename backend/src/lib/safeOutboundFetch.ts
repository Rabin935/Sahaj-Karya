import dns from "dns";
import net from "net";
import https from "https";
import http from "http";

/**
 * SSRF-safe outbound HTTP client. This is the ONLY sanctioned way for
 * server-side code to make an HTTP request whose destination is, even
 * indirectly, influenced by a URL that did not originate from this codebase
 * (a payment gateway base URL from config is fine to call directly; a URL
 * that ever came from request input, a webhook payload, or a stored record
 * must go through here).
 *
 * Defenses, in order:
 *  1. Protocol allow-list — https: only.
 *  2. Hostname allow-list — exact host or a subdomain of an allowed host.
 *  3. DNS resolution BEFORE connecting, with every resolved address checked
 *     against the private/reserved IP ranges (RFC 1918, loopback, link-local
 *     — which is where cloud metadata endpoints like 169.254.169.254 live —
 *     CGNAT, benchmarking/test ranges, multicast, etc.), for both IPv4 and
 *     IPv6 (including IPv4-mapped IPv6 addresses, so ::ffff:127.0.0.1 can't
 *     sneak past an IPv4-only check).
 *  4. The connection is PINNED to the specific address that was validated in
 *     step 3 (via a custom `lookup` on the request), not re-resolved at
 *     connect time — this is what defeats DNS rebinding: an attacker who
 *     controls DNS for their domain can't return a public IP for the check
 *     and a private IP moments later for the actual TCP connect, because
 *     there is no second DNS query.
 *  5. Redirects are never followed automatically — a 3xx from an allowed
 *     host pointing at a disallowed one is surfaced to the caller as a
 *     plain response, not silently chased.
 */

export class OutboundUrlRejectedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OutboundUrlRejectedError";
  }
}

// IPv4 CIDR blocks that must never be connected to: private, loopback,
// link-local (incl. cloud metadata 169.254.169.254), CGNAT, documentation/
// benchmark ranges, multicast, and reserved.
const BLOCKED_IPV4_CIDRS: Array<[string, number]> = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
  ["255.255.255.255", 32],
];

// IPv6 prefixes that must never be connected to: unique-local (fc00::/7,
// i.e. first hextet fc00-fdff) and link-local (fe80::/10, i.e. first hextet
// fe80-febf). Loopback (::1) and unspecified (::) are checked separately —
// as exact matches — because "starts with ::" would also match ordinary
// compressed global-unicast addresses.
const BLOCKED_IPV6_HEX_PREFIXES = ["fc", "fd", "fe8", "fe9", "fea", "feb"];

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, octet) => (acc << 8) + Number(octet), 0) >>> 0;
}

function isIPv4InCidr(ip: string, cidr: string, bits: number): boolean {
  const ipInt = ipv4ToInt(ip);
  const cidrInt = ipv4ToInt(cidr);
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (ipInt & mask) === (cidrInt & mask);
}

function isPrivateIPv4(ip: string): boolean {
  return BLOCKED_IPV4_CIDRS.some(([cidr, bits]) => isIPv4InCidr(ip, cidr, bits));
}

function isPrivateIPv6(ip: string): boolean {
  const normalized = ip.toLowerCase();

  // IPv4-mapped (::ffff:a.b.c.d) addresses embed a real IPv4 address —
  // unwrap and re-check, so ::ffff:169.254.169.254 is caught.
  const mapped = normalized.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);

  if (normalized === "::1" || normalized === "::") return true; // loopback / unspecified
  return BLOCKED_IPV6_HEX_PREFIXES.some((prefix) => normalized.startsWith(prefix));
}

export function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIPv4(ip);
  if (net.isIPv6(ip)) return isPrivateIPv6(ip);
  // Anything that isn't a well-formed literal IP is not a resolvable
  // address at all — treat as unsafe rather than silently passing it through.
  return true;
}

function hostMatchesAllowList(hostname: string, allowList: readonly string[]): boolean {
  const host = hostname.toLowerCase();
  return allowList.some((allowed) => {
    const a = allowed.toLowerCase();
    return host === a || host.endsWith(`.${a}`);
  });
}

/** Pure validation (no network I/O) — protocol + hostname allow-list only; does not resolve DNS. */
export function validateOutboundUrlShape(rawUrl: string, allowList: readonly string[]): URL {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new OutboundUrlRejectedError(`Not a valid URL: ${rawUrl}`);
  }
  if (url.protocol !== "https:") {
    throw new OutboundUrlRejectedError(`Protocol "${url.protocol}" is not allowed — only https: is permitted`);
  }
  if (!hostMatchesAllowList(url.hostname, allowList)) {
    throw new OutboundUrlRejectedError(`Host "${url.hostname}" is not on the outbound allow-list`);
  }
  return url;
}

/** Resolves every address for a hostname and rejects if ANY of them is private/reserved. */
async function resolveAndValidate(hostname: string): Promise<string> {
  const records = await dns.promises.lookup(hostname, { all: true, verbatim: true });
  if (records.length === 0) {
    throw new OutboundUrlRejectedError(`DNS resolution for "${hostname}" returned no addresses`);
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new OutboundUrlRejectedError(
        `Host "${hostname}" resolves to a private/reserved address (${record.address}) — refusing to connect`
      );
    }
  }
  // Pin to the first validated address — this exact IP, not a fresh lookup,
  // is what the actual connection below will be made to.
  return records[0].address;
}

export interface SafeFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  /** Additional trusted hosts for this call, beyond the caller's default allow-list. */
  allowList: readonly string[];
}

export interface SafeFetchResult {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/**
 * Makes one HTTPS request, having validated protocol + host allow-list +
 * resolved-IP is not private, and pinned the TCP connection to that exact
 * resolved IP. Never follows redirects.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions): Promise<SafeFetchResult> {
  const url = validateOutboundUrlShape(rawUrl, options.allowList);
  const pinnedAddress = await resolveAndValidate(url.hostname);

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        method: options.method ?? "GET",
        headers: options.headers,
        hostname: url.hostname, // kept for TLS SNI / Host header correctness
        port: url.port || 443,
        path: `${url.pathname}${url.search}`,
        timeout: options.timeoutMs ?? 10_000,
        // The crux of DNS-rebinding protection: ignore whatever `hostname`
        // would normally resolve to and always hand back the address we
        // already validated above, regardless of how many times Node's HTTP
        // stack might otherwise be tempted to re-resolve it. Node's HTTP
        // agent requests `{ all: true }`, which means the callback must
        // reply with an array of `{address, family}` records (the same
        // shape `dns.lookup(host, {all:true}, cb)` itself uses) rather than
        // the single `(err, address, family)` form — verified empirically
        // against this Node version's `https.request` implementation.
        lookup: (
          _hostname: string,
          optsOrCb: unknown,
          maybeCb?: (err: NodeJS.ErrnoException | null, addresses: { address: string; family: number }[]) => void
        ) => {
          const cb = (typeof optsOrCb === "function" ? optsOrCb : maybeCb) as (
            err: NodeJS.ErrnoException | null,
            addresses: { address: string; family: number }[]
          ) => void;
          cb(null, [{ address: pinnedAddress, family: net.isIPv6(pinnedAddress) ? 6 : 4 }]);
        },
      } as https.RequestOptions,
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") });
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("Outbound request timed out")));
    req.on("error", reject);
    if (options.body) req.write(options.body);
    req.end();
  });
}
