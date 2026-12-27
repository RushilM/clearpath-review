import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { sha256Hex } from './crypto';

// ============================================================================
// ClearPath Review — SSRF Guard, IP Blocklist, Safe Fetch & Mock Short-Circuit
// ============================================================================

export const SSRF_MAX_REDIRECTS = 3;
export const SSRF_FETCH_TIMEOUT_MS = 8_000;
export const SSRF_MAX_BODY_BYTES = 512 * 1024; // 512 KB hard cap

export const ALLOWED_FETCH_CONTENT_TYPES = [
  'text/html',
  'application/xhtml+xml',
  'text/plain',
] as const;

export type SsrfErrorCode =
  | 'INVALID_URL'
  | 'DISALLOWED_PROTOCOL'
  | 'DISALLOWED_PORT'
  | 'CREDENTIALS_FORBIDDEN'
  | 'RAW_IP_FORBIDDEN'
  | 'BLOCKED_HOSTNAME'
  | 'DNS_RESOLUTION_FAILED'
  | 'BLOCKED_IP'
  | 'TOO_MANY_REDIRECTS'
  | 'INVALID_REDIRECT'
  | 'UNSUPPORTED_CONTENT_TYPE'
  | 'RESPONSE_TOO_LARGE'
  | 'UPSTREAM_ERROR'
  | 'TIMEOUT';

export class SsrfError extends Error {
  readonly code: SsrfErrorCode;

  constructor(code: SsrfErrorCode, message: string) {
    super(message);
    this.name = 'SsrfError';
    this.code = code;
  }
}

export interface DnsLookupRecord {
  address: string;
  family: number;
}

export type DnsLookupFn = (hostname: string) => Promise<DnsLookupRecord[]>;

export interface ValidatedExternalUrl {
  url: URL;
  hostname: string;
  resolvedAddresses: DnsLookupRecord[];
}

export interface SafeFetchResult {
  finalUrl: string;
  contentType: string;
  body: string;
  contentSha256: string;
  bytesRead: number;
  status: number;
}

// ----------------------------------------------------------------------------
// 1. Strict IPv4 & IPv6 Blocklist (Fail-Closed)
// ----------------------------------------------------------------------------

function parseIpv4Octets(ip: string): [number, number, number, number] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) {
    return null;
  }
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) {
      return null;
    }
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) {
      return null;
    }
    octets.push(n);
  }
  return [octets[0], octets[1], octets[2], octets[3]];
}

function isBlockedIpv4Octets(octets: [number, number, number, number]): boolean {
  const [a, b, c] = octets;

  // 0.0.0.0/8 — Unspecified / "this network"
  if (a === 0) return true;
  // 10.0.0.0/8 — RFC 1918 private
  if (a === 10) return true;
  // 100.64.0.0/10 — CGNAT (RFC 6598)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 — Loopback
  if (a === 127) return true;
  // 169.254.0.0/16 — Link-local & AWS/GCP/Azure IMDS metadata (169.254.169.254)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 — RFC 1918 private (172.16.0.0 - 172.31.255.255)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24 — IETF protocol assignments
  if (a === 192 && b === 0 && c === 0) return true;
  // 192.0.2.0/24 — TEST-NET-1
  if (a === 192 && b === 0 && c === 2) return true;
  // 192.168.0.0/16 — RFC 1918 private
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 — Benchmarking
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 198.51.100.0/24 — TEST-NET-2
  if (a === 198 && b === 51 && c === 100) return true;
  // 203.0.113.0/24 — TEST-NET-3
  if (a === 203 && b === 0 && c === 113) return true;
  // 224.0.0.0/4 — Multicast; 240.0.0.0/4 — Reserved & Broadcast (255.255.255.255)
  if (a >= 224) return true;

  return false;
}

/**
 * Expands an IPv6 string (including compressed :: and embedded IPv4 dotted-quad
 * tails such as ::ffff:127.0.0.1) into 8 16-bit unsigned integer groups.
 */
function parseIpv6Groups(raw: string): number[] | null {
  let addr = raw.trim().toLowerCase();

  // Strip surrounding brackets if present
  if (addr.startsWith('[') && addr.endsWith(']')) {
    addr = addr.slice(1, -1);
  }
  // Strip IPv6 zone identifier (e.g., fe80::1%en0)
  const zoneIdx = addr.indexOf('%');
  if (zoneIdx !== -1) {
    addr = addr.slice(0, zoneIdx);
  }

  if (addr.length === 0) {
    return null;
  }

  // Handle embedded IPv4 suffix (e.g. ::ffff:127.0.0.1 or 64:ff9b::169.254.169.254)
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const ipv4Part = addr.slice(lastColon + 1);
    const octets = parseIpv4Octets(ipv4Part);
    if (!octets) {
      return null;
    }
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    addr = `${addr.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = addr.split('::');
  if (doubleColonParts.length > 2) {
    return null;
  }

  const parseSegment = (segment: string): number[] | null => {
    if (segment === '') return [];
    const tokens = segment.split(':');
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/.test(token)) {
        return null;
      }
      out.push(Number.parseInt(token, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 2) {
    const left = parseSegment(doubleColonParts[0]);
    const right = parseSegment(doubleColonParts[1]);
    if (!left || !right) {
      return null;
    }
    const missing = 8 - (left.length + right.length);
    if (missing < 1) {
      return null;
    }
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const groups = parseSegment(addr);
  if (!groups || groups.length !== 8) {
    return null;
  }
  return groups;
}

function isBlockedIpv6Groups(g: number[]): boolean {
  const [g0, g1, g2, g3, g4, g5, g6, g7] = g;

  // ::/128 — Unspecified
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 0
  ) {
    return true;
  }

  // ::1/128 — Loopback
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0 &&
    g6 === 0 &&
    g7 === 1
  ) {
    return true;
  }

  // ::ffff:0:0/96 — IPv4-mapped IPv6 (always block to prevent IPv4 bypasses)
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0xffff
  ) {
    return true;
  }

  // ::/96 — Deprecated IPv4-compatible IPv6
  if (
    g0 === 0 &&
    g1 === 0 &&
    g2 === 0 &&
    g3 === 0 &&
    g4 === 0 &&
    g5 === 0
  ) {
    return true;
  }

  // 64:ff9b::/96 & 64:ff9b:1::/48 — NAT64 embedded IPv4
  if (g0 === 0x0064 && g1 === 0xff9b) {
    const embeddedOctets: [number, number, number, number] = [
      (g6 >> 8) & 0xff,
      g6 & 0xff,
      (g7 >> 8) & 0xff,
      g7 & 0xff,
    ];
    if (isBlockedIpv4Octets(embeddedOctets)) {
      return true;
    }
  }

  // 100::/64 — Discard-only prefix
  if (g0 === 0x0100 && g1 === 0 && g2 === 0 && g3 === 0) {
    return true;
  }

  // fc00::/7 — Unique Local Addresses (includes fd00:ec2::254 AWS IPv6 IMDS)
  if ((g0 & 0xfe00) === 0xfc00) {
    return true;
  }

  // fe80::/10 — Link-local unicast
  if ((g0 & 0xffc0) === 0xfe80) {
    return true;
  }

  // fec0::/10 — Deprecated site-local
  if ((g0 & 0xffc0) === 0xfec0) {
    return true;
  }

  // ff00::/8 — Multicast
  if ((g0 & 0xff00) === 0xff00) {
    return true;
  }

  // 2001:db8::/32 — Documentation
  if (g0 === 0x2001 && g1 === 0x0db8) {
    return true;
  }

  // 2002::/16 — 6to4 (embeds IPv4 in g1/g2; always block to prevent IPv4 bypasses)
  if (g0 === 0x2002) {
    return true;
  }

  // 2001:0000::/32 — Teredo tunneling (embeds obfuscated IPv4; always block)
  if (g0 === 0x2001 && g1 === 0x0000) {
    return true;
  }

  return false;
}

/**
 * Returns true if an IPv4 or IPv6 address belongs to a private, loopback,
 * link-local, metadata, CGNAT, unique-local, unspecified, IPv4-mapped IPv6,
 * multicast, or otherwise unroutable/invalid range. Fails closed on malformed input.
 */
export function isBlockedIp(ip: string): boolean {
  if (typeof ip !== 'string') {
    return true;
  }
  const trimmed = ip.trim();
  if (trimmed.length === 0) {
    return true;
  }

  const ipv4 = parseIpv4Octets(trimmed);
  if (ipv4) {
    return isBlockedIpv4Octets(ipv4);
  }

  const ipv6 = parseIpv6Groups(trimmed);
  if (ipv6) {
    return isBlockedIpv6Groups(ipv6);
  }

  // Unparseable IP string -> fail closed
  return true;
}

// ----------------------------------------------------------------------------
// 2. External URL Validation (Protocol, Port, Hostname, DNS Rebinding Guard)
// ----------------------------------------------------------------------------

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
]);

const BLOCKED_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.localdomain',
  '.internal',
  '.home.arpa',
  '.intranet',
];

function isNumericOrEncodedIpHostname(hostname: string): boolean {
  const unbracketed =
    hostname.startsWith('[') && hostname.endsWith(']')
      ? hostname.slice(1, -1)
      : hostname;

  if (net.isIP(unbracketed) !== 0) {
    return true;
  }

  // Reject single decimal/hex/octal integer hostnames (e.g. http://2130706433 or http://0x7f000001)
  if (/^(0x[0-9a-f]+|0[0-7]+|[0-9]+)$/i.test(unbracketed)) {
    return true;
  }

  // Reject dotted numeric/hex/octal IPv4 shorthand (e.g. 0177.0.0.1, 127.1, 0x7f.0.0.1)
  const labels = unbracketed.split('.');
  if (
    labels.length >= 2 &&
    labels.length <= 4 &&
    labels.every((label) => /^(0x[0-9a-f]+|[0-9]+)$/i.test(label))
  ) {
    return true;
  }

  return false;
}

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => ({ address: r.address, family: r.family }));
};

/**
 * Validates that an external URL uses http/https on port 80/443, has no embedded
 * credentials or raw IP literals, is not an internal hostname, and resolves via
 * DNS strictly to public non-blocked IP addresses.
 */
export async function validateExternalUrl(
  rawUrl: string,
  options?: { lookup?: DnsLookupFn },
): Promise<ValidatedExternalUrl> {
  if (typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    throw new SsrfError('INVALID_URL', 'URL must be a non-empty string.');
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new SsrfError('INVALID_URL', `Malformed URL: ${rawUrl}`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SsrfError(
      'DISALLOWED_PROTOCOL',
      `Disallowed protocol "${parsed.protocol}". Only http: and https: are permitted.`,
    );
  }

  if (parsed.username !== '' || parsed.password !== '') {
    throw new SsrfError(
      'CREDENTIALS_FORBIDDEN',
      'Embedded URL credentials (username/password) are forbidden.',
    );
  }

  if (parsed.port !== '' && parsed.port !== '80' && parsed.port !== '443') {
    throw new SsrfError(
      'DISALLOWED_PORT',
      `Disallowed port "${parsed.port}". Only ports 80 and 443 are permitted.`,
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
  if (!hostname) {
    throw new SsrfError('INVALID_URL', 'URL must contain a valid hostname.');
  }

  if (isNumericOrEncodedIpHostname(hostname)) {
    throw new SsrfError(
      'RAW_IP_FORBIDDEN',
      `Raw IP literals are forbidden for external scans: "${hostname}".`,
    );
  }

  if (
    BLOCKED_HOSTNAMES.has(hostname) ||
    BLOCKED_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))
  ) {
    throw new SsrfError(
      'BLOCKED_HOSTNAME',
      `Internal or reserved hostname is blocked: "${hostname}".`,
    );
  }

  // Require at least a domain + TLD for external URLs
  if (!hostname.includes('.')) {
    throw new SsrfError(
      'BLOCKED_HOSTNAME',
      `Single-label hostname is not allowed for external scans: "${hostname}".`,
    );
  }

  const lookupFn = options?.lookup ?? defaultDnsLookup;
  let records: DnsLookupRecord[];
  try {
    records = await lookupFn(hostname);
  } catch (err) {
    throw new SsrfError(
      'DNS_RESOLUTION_FAILED',
      `DNS lookup failed for "${hostname}": ${err instanceof Error ? err.message : 'unknown error'}`,
    );
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new SsrfError(
      'DNS_RESOLUTION_FAILED',
      `DNS lookup returned zero addresses for "${hostname}".`,
    );
  }

  for (const record of records) {
    if (isBlockedIp(record.address)) {
      throw new SsrfError(
        'BLOCKED_IP',
        `Hostname "${hostname}" resolved to blocked IP address "${record.address}".`,
      );
    }
  }

  return {
    url: parsed,
    hostname,
    resolvedAddresses: records,
  };
}

// ----------------------------------------------------------------------------
// 3. Hardened External Fetch (Manual Redirects <= 3, 8s Timeout, 512 KB Cap)
// ----------------------------------------------------------------------------

function extractMimeType(contentTypeHeader: string | null): string {
  if (!contentTypeHeader) {
    return '';
  }
  return contentTypeHeader.split(';')[0]?.trim().toLowerCase() ?? '';
}

async function readStreamWithLimit(
  res: Response,
  maxBytes: number,
): Promise<Buffer> {
  const contentLengthHeader = res.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      await res.body?.cancel().catch(() => {});
      throw new SsrfError(
        'RESPONSE_TOO_LARGE',
        `Upstream Content-Length (${declaredLength} bytes) exceeds hard ${maxBytes}-byte limit.`,
      );
    }
  }

  if (!res.body) {
    const arr = new Uint8Array(await res.arrayBuffer());
    if (arr.byteLength > maxBytes) {
      throw new SsrfError(
        'RESPONSE_TOO_LARGE',
        `Response body (${arr.byteLength} bytes) exceeds hard ${maxBytes}-byte limit.`,
      );
    }
    return Buffer.from(arr);
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (!value) {
        continue;
      }
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel('Response exceeded maximum allowed byte size').catch(() => {});
        throw new SsrfError(
          'RESPONSE_TOO_LARGE',
          `Streamed response exceeded hard ${maxBytes}-byte limit.`,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks);
}

interface PinnedHttpOutcome {
  status: number;
  location: string | null;
  contentType: string | null;
  body: Buffer;
}

/**
 * Executes a single HTTP/HTTPS GET pinned strictly to the validated IP address
 * (eliminating DNS-rebinding TOCTOU between validateExternalUrl and socket dial)
 * while preserving TLS SNI + certificate verification against the original host.
 */
function pinnedHttpGet(
  validated: ValidatedExternalUrl,
  options: { timeoutMs: number; maxBytes: number },
): Promise<PinnedHttpOutcome> {
  return new Promise<PinnedHttpOutcome>((resolve, reject) => {
    const pinned = validated.resolvedAddresses[0];
    if (!pinned || isBlockedIp(pinned.address)) {
      reject(
        new SsrfError(
          'BLOCKED_IP',
          `No safe public IP address available for "${validated.hostname}".`,
        ),
      );
      return;
    }

    const isHttps = validated.url.protocol === 'https:';
    const port = validated.url.port
      ? Number.parseInt(validated.url.port, 10)
      : isHttps
        ? 443
        : 80;
    const reqPath = `${validated.url.pathname || '/'}${validated.url.search || ''}`;

    let settled = false;
    const fail = (err: SsrfError) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(err);
    };
    const succeed = (outcome: PinnedHttpOutcome) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };

    const pinnedLookup = (
      _hostname: string,
      lookupOpts: unknown,
      callback: (...args: unknown[]) => void,
    ) => {
      if (
        typeof lookupOpts === 'object' &&
        lookupOpts !== null &&
        'all' in lookupOpts &&
        (lookupOpts as { all?: boolean }).all
      ) {
        callback(null, [
          {
            address: pinned.address,
            family: pinned.family === 6 ? 6 : 4,
          },
        ]);
        return;
      }
      callback(null, pinned.address, pinned.family === 6 ? 6 : 4);
    };

    const requestOptions: https.RequestOptions = {
      protocol: validated.url.protocol,
      hostname: validated.hostname,
      port,
      path: reqPath,
      method: 'GET',
      agent: false,
      lookup: pinnedLookup as unknown as http.RequestOptions['lookup'],
      headers: {
        Host: validated.url.host,
        'User-Agent':
          'ClearPathReviewBot/1.0 (+https://clearpath.financial/compliance)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        'Accept-Encoding': 'identity',
      },
      ...(isHttps
        ? {
            servername: validated.hostname,
            rejectUnauthorized: true,
          }
        : {}),
    };

    // Disable Node's happy-eyeballs multi-family probe so lookup stays single-shot pinned
    (requestOptions as Record<string, unknown>).autoSelectFamily = false;

    const transport = isHttps ? https : http;
    const req = transport.request(requestOptions, (res) => {
      const status = res.statusCode ?? 0;
      const locationHeader = Array.isArray(res.headers.location)
        ? res.headers.location[0]
        : res.headers.location ?? null;
      const contentTypeHeader = Array.isArray(res.headers['content-type'])
        ? res.headers['content-type'][0]
        : res.headers['content-type'] ?? null;

      // Short-circuit 3xx redirects before buffering body
      if (status >= 300 && status < 400) {
        res.destroy();
        succeed({
          status,
          location: locationHeader,
          contentType: contentTypeHeader,
          body: Buffer.alloc(0),
        });
        return;
      }

      if (status < 200 || status >= 300) {
        res.destroy();
        fail(
          new SsrfError(
            'UPSTREAM_ERROR',
            `Upstream server returned HTTP ${status} for "${validated.url.toString()}".`,
          ),
        );
        return;
      }

      const mimeType = extractMimeType(contentTypeHeader);
      if (
        !(ALLOWED_FETCH_CONTENT_TYPES as readonly string[]).includes(mimeType)
      ) {
        res.destroy();
        fail(
          new SsrfError(
            'UNSUPPORTED_CONTENT_TYPE',
            `Unsupported Content-Type "${mimeType || 'missing'}". Allowed: ${ALLOWED_FETCH_CONTENT_TYPES.join(', ')}.`,
          ),
        );
        return;
      }

      const contentLengthRaw = Array.isArray(res.headers['content-length'])
        ? res.headers['content-length'][0]
        : res.headers['content-length'];
      if (contentLengthRaw) {
        const declared = Number.parseInt(contentLengthRaw, 10);
        if (Number.isFinite(declared) && declared > options.maxBytes) {
          res.destroy();
          fail(
            new SsrfError(
              'RESPONSE_TOO_LARGE',
              `Upstream Content-Length (${declared} bytes) exceeds hard ${options.maxBytes}-byte limit.`,
            ),
          );
          return;
        }
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;

      res.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.byteLength;
        if (totalBytes > options.maxBytes) {
          res.destroy();
          fail(
            new SsrfError(
              'RESPONSE_TOO_LARGE',
              `Streamed response exceeded hard ${options.maxBytes}-byte limit.`,
            ),
          );
          return;
        }
        chunks.push(buf);
      });

      res.on('end', () => {
        succeed({
          status,
          location: locationHeader,
          contentType: contentTypeHeader,
          body: Buffer.concat(chunks),
        });
      });

      res.on('error', (err) => {
        fail(
          new SsrfError(
            'UPSTREAM_ERROR',
            `Response stream failed for "${validated.url.toString()}": ${err.message}`,
          ),
        );
      });
    });

    const timer = setTimeout(() => {
      req.destroy();
      fail(
        new SsrfError(
          'TIMEOUT',
          `External fetch timed out after ${options.timeoutMs}ms for "${validated.url.toString()}".`,
        ),
      );
    }, options.timeoutMs);

    req.on('error', (err) => {
      fail(
        new SsrfError(
          'UPSTREAM_ERROR',
          `Network fetch failed for "${validated.url.toString()}": ${err.message}`,
        ),
      );
    });

    req.end();
  });
}

/**
 * Fetches an external web page safely with per-hop SSRF validation (max 3
 * redirects), IP-pinned socket transport (eliminating DNS-rebinding TOCTOU),
 * 8s timeout, strict HTML/text Content-Type check, and a hard 512 KB cap.
 */
export async function safeFetchUrl(
  rawUrl: string,
  options?: {
    maxRedirects?: number;
    timeoutMs?: number;
    maxBytes?: number;
    fetchImpl?: typeof fetch;
    lookup?: DnsLookupFn;
  },
): Promise<SafeFetchResult> {
  const maxRedirects = options?.maxRedirects ?? SSRF_MAX_REDIRECTS;
  const timeoutMs = options?.timeoutMs ?? SSRF_FETCH_TIMEOUT_MS;
  const maxBytes = options?.maxBytes ?? SSRF_MAX_BODY_BYTES;
  const customFetchFn = options?.fetchImpl;

  let currentUrl = rawUrl;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const validated = await validateExternalUrl(currentUrl, {
      lookup: options?.lookup,
    });

    // Production default: IP-pinned node:http/https transport (zero 2nd DNS lookup)
    if (!customFetchFn) {
      const outcome = await pinnedHttpGet(validated, { timeoutMs, maxBytes });

      if (outcome.status >= 300 && outcome.status < 400) {
        if (!outcome.location) {
          throw new SsrfError(
            'INVALID_REDIRECT',
            `Received HTTP ${outcome.status} without a Location header.`,
          );
        }
        if (hop >= maxRedirects) {
          throw new SsrfError(
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum redirect hops (${maxRedirects}).`,
          );
        }
        try {
          currentUrl = new URL(outcome.location, validated.url).toString();
        } catch {
          throw new SsrfError(
            'INVALID_REDIRECT',
            `Malformed redirect Location header: "${outcome.location}".`,
          );
        }
        continue;
      }

      const mimeType = extractMimeType(outcome.contentType);
      const body = outcome.body.toString('utf8');
      const contentSha256 = sha256Hex(outcome.body);

      return {
        finalUrl: validated.url.toString(),
        contentType: mimeType,
        body,
        contentSha256,
        bytesRead: outcome.body.byteLength,
        status: outcome.status,
      };
    }

    // Injectable fetchImpl path preserved for unit tests
    let res: Response;
    try {
      res = await customFetchFn(validated.url.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'User-Agent':
            'ClearPathReviewBot/1.0 (+https://clearpath.financial/compliance)',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        },
      });
    } catch (err) {
      if (err instanceof SsrfError) {
        throw err;
      }
      if (
        err instanceof Error &&
        (err.name === 'TimeoutError' || err.name === 'AbortError')
      ) {
        throw new SsrfError(
          'TIMEOUT',
          `External fetch timed out after ${timeoutMs}ms for "${validated.url.toString()}".`,
        );
      }
      throw new SsrfError(
        'UPSTREAM_ERROR',
        `Network fetch failed for "${validated.url.toString()}": ${err instanceof Error ? err.message : 'unknown error'}`,
      );
    }

    // Handle 3xx redirects manually so every Location target is re-validated
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => {});

      if (!location) {
        throw new SsrfError(
          'INVALID_REDIRECT',
          `Received HTTP ${res.status} without a Location header.`,
        );
      }

      if (hop >= maxRedirects) {
        throw new SsrfError(
          'TOO_MANY_REDIRECTS',
          `Exceeded maximum redirect hops (${maxRedirects}).`,
        );
      }

      try {
        currentUrl = new URL(location, validated.url).toString();
      } catch {
        throw new SsrfError(
          'INVALID_REDIRECT',
          `Malformed redirect Location header: "${location}".`,
        );
      }
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new SsrfError(
        'UPSTREAM_ERROR',
        `Upstream server returned HTTP ${res.status} for "${validated.url.toString()}".`,
      );
    }

    const mimeType = extractMimeType(res.headers.get('content-type'));
    if (
      !(ALLOWED_FETCH_CONTENT_TYPES as readonly string[]).includes(mimeType)
    ) {
      await res.body?.cancel().catch(() => {});
      throw new SsrfError(
        'UNSUPPORTED_CONTENT_TYPE',
        `Unsupported Content-Type "${mimeType || 'missing'}". Allowed: ${ALLOWED_FETCH_CONTENT_TYPES.join(', ')}.`,
      );
    }

    const buffer = await readStreamWithLimit(res, maxBytes);
    const body = buffer.toString('utf8');
    const contentSha256 = sha256Hex(buffer);

    return {
      finalUrl: validated.url.toString(),
      contentType: mimeType,
      body,
      contentSha256,
      bytesRead: buffer.byteLength,
      status: res.status,
    };
  }

  throw new SsrfError(
    'TOO_MANY_REDIRECTS',
    `Exceeded maximum redirect hops (${maxRedirects}).`,
  );
}

// ----------------------------------------------------------------------------
// 4. First-Party /mock-affiliates/[slug] Short-Circuit Helper
// ----------------------------------------------------------------------------

const MOCK_AFFILIATE_PATH_RE = /^\/mock-affiliates\/([a-z0-9][a-z0-9-]{0,63})\/?$/i;

function isTrustedFirstPartyOrigin(
  candidateOrigin: string,
  trustedOrigin?: string,
): boolean {
  const normalizedCandidate = candidateOrigin.toLowerCase();

  if (trustedOrigin) {
    try {
      if (new URL(trustedOrigin).origin.toLowerCase() === normalizedCandidate) {
        return true;
      }
    } catch {
      // Ignore invalid trustedOrigin
    }
  }

  const envAppOrigin = process.env.APP_ORIGIN?.trim();
  if (envAppOrigin) {
    try {
      if (new URL(envAppOrigin).origin.toLowerCase() === normalizedCandidate) {
        return true;
      }
    } catch {
      // Ignore invalid env APP_ORIGIN
    }
  }

  const envVercelUrl = process.env.VERCEL_URL?.trim();
  if (envVercelUrl) {
    const withProto = envVercelUrl.startsWith('http')
      ? envVercelUrl
      : `https://${envVercelUrl}`;
    try {
      if (new URL(withProto).origin.toLowerCase() === normalizedCandidate) {
        return true;
      }
    } catch {
      // Ignore invalid VERCEL_URL
    }
  }

  // Allow local dev loopback origins for self-hosted mock pages ONLY when matched
  // against the strict /mock-affiliates/[slug] path regex.
  try {
    const parsed = new URL(normalizedCandidate);
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Safely detects first-party `/mock-affiliates/[slug]` URLs (relative or matching
 * trusted first-party origin) so live rescan short-circuits in-process without
 * making a loopback/self-referential network hop. Returns null for external or
 * malformed/traversal URLs.
 */
export function extractFirstPartyMockSlug(
  rawUrl: string,
  trustedOrigin?: string,
): string | null {
  if (typeof rawUrl !== 'string') {
    return null;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || /[\\\r\n\0]/.test(trimmed)) {
    return null;
  }

  // Reject protocol-relative URLs like //evil.com/mock-affiliates/foo
  if (trimmed.startsWith('//')) {
    return null;
  }

  // Case 1: Relative first-party path (e.g. "/mock-affiliates/fastloans-review")
  if (trimmed.startsWith('/')) {
    // Reject raw traversal tokens before URL normalization
    if (trimmed.includes('..') || trimmed.includes('%2e') || trimmed.includes('%2E')) {
      return null;
    }
    try {
      const parsed = new URL(trimmed, 'http://clearpath.local');
      const match = MOCK_AFFILIATE_PATH_RE.exec(parsed.pathname);
      return match ? match[1].toLowerCase() : null;
    } catch {
      return null;
    }
  }

  // Case 2: Absolute URL on trusted first-party origin only
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (parsed.username !== '' || parsed.password !== '') {
      return null;
    }
    if (trimmed.includes('..') || trimmed.includes('%2e') || trimmed.includes('%2E')) {
      return null;
    }
    if (!isTrustedFirstPartyOrigin(parsed.origin, trustedOrigin)) {
      return null;
    }
    const match = MOCK_AFFILIATE_PATH_RE.exec(parsed.pathname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}
