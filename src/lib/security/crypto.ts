import crypto from 'node:crypto';

// ============================================================================
// ClearPath Review — Cryptographic & Deterministic Hashing Primitives
// ============================================================================

const DEV_FALLBACK_COOKIE_SECRET =
  'clearpath-review-dev-only-cookie-secret-v1-do-not-use-in-prod';

const SEALED_COOKIE_VERSION = 'v1';
const AES_GCM_IV_BYTES = 12;
const AES_GCM_TAG_BYTES = 16;

/**
 * Computes lowercase hexadecimal SHA-256 digest.
 */
export function sha256Hex(input: string | Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

/**
 * Computes URL-safe base64 SHA-256 digest (used for OAuth PKCE S256).
 */
export function sha256Base64Url(input: string | Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(input).digest('base64url');
}

/**
 * Generates cryptographically strong random base64url bytes.
 */
export function randomBase64Url(byteLength = 32): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Recursively normalizes a JSON-compatible value with deterministically sorted object keys.
 */
function normalizeForCanonicalJson(value: unknown): unknown {
  if (value === null || typeof value !== 'object') {
    return value;
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  if (Array.isArray(value)) {
    return value.map((item) =>
      item === undefined ? null : normalizeForCanonicalJson(item),
    );
  }

  const record = value as Record<string, unknown>;
  const sortedKeys = Object.keys(record).sort();
  const out: Record<string, unknown> = {};
  for (const key of sortedKeys) {
    const entry = record[key];
    if (entry !== undefined) {
      out[key] = normalizeForCanonicalJson(entry);
    }
  }
  return out;
}

/**
 * Deterministic sorted-key JSON serialization suitable for SHA-256 hash chaining.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(normalizeForCanonicalJson(value));
}

/**
 * Constant-time string equality comparison resistant to timing side-channels.
 */
export function timingSafeEqualStr(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  const hashA = crypto.createHash('sha256').update(bufA).digest();
  const hashB = crypto.createHash('sha256').update(bufB).digest();
  const hashesMatch = crypto.timingSafeEqual(hashA, hashB);
  return hashesMatch && bufA.length === bufB.length;
}

const globalForCookieKey = globalThis as unknown as {
  __clearpathEphemeralCookieKey?: Buffer;
};

/**
 * Resolves the 32-byte AES-256-GCM key from COOKIE_SECRET:
 * - Explicit COOKIE_SECRET (preferred in all production deployments)
 * - Hosted production (Vercel) without COOKIE_SECRET -> fail closed (throw)
 * - Local single-process `next start` without COOKIE_SECRET -> ephemeral CSPRNG key cached on globalThis (warns once)
 * - Development / test -> deterministic dev-only fallback
 */
function resolveCookieKey(secretOverride?: string): Buffer {
  const raw = (secretOverride ?? process.env.COOKIE_SECRET ?? '').trim();

  if (raw.length > 0) {
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }

  if (process.env.NODE_ENV === 'production') {
    const isHostedProduction =
      Boolean(process.env.VERCEL) || process.env.VERCEL_ENV === 'production';

    if (isHostedProduction) {
      throw new Error(
        'COOKIE_SECRET environment variable must be configured in hosted production.',
      );
    }

    if (!globalForCookieKey.__clearpathEphemeralCookieKey) {
      globalForCookieKey.__clearpathEphemeralCookieKey = crypto.randomBytes(32);
      console.warn(
        '[ClearPath Review] COOKIE_SECRET is unset; using an ephemeral in-memory key for this local production process. Set COOKIE_SECRET in production deployments.',
      );
    }
    return globalForCookieKey.__clearpathEphemeralCookieKey;
  }

  return crypto
    .createHash('sha256')
    .update(DEV_FALLBACK_COOKIE_SECRET, 'utf8')
    .digest();
}

/**
 * Encrypts and authenticates a JSON payload using AES-256-GCM for HttpOnly cookie storage.
 */
export function sealCookie<T>(payload: T, secretOverride?: string): string {
  const key = resolveCookieKey(secretOverride);
  const iv = crypto.randomBytes(AES_GCM_IV_BYTES);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');

  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    SEALED_COOKIE_VERSION,
    iv.toString('base64url'),
    authTag.toString('base64url'),
    encrypted.toString('base64url'),
  ].join('.');
}

/**
 * Decrypts and verifies an AES-256-GCM sealed cookie payload. Returns null on any tampering/error.
 */
export function unsealCookie<T>(
  token: string | null | undefined,
  secretOverride?: string,
): T | null {
  if (!token || typeof token !== 'string') {
    return null;
  }

  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== SEALED_COOKIE_VERSION) {
    return null;
  }

  try {
    const key = resolveCookieKey(secretOverride);
    const iv = Buffer.from(parts[1], 'base64url');
    const authTag = Buffer.from(parts[2], 'base64url');
    const ciphertext = Buffer.from(parts[3], 'base64url');

    if (iv.length !== AES_GCM_IV_BYTES || authTag.length !== AES_GCM_TAG_BYTES) {
      return null;
    }

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);

    return JSON.parse(decrypted.toString('utf8')) as T;
  } catch {
    return null;
  }
}

/**
 * Deterministic unsigned 32-bit FNV-1a hash (used for reproducible 5% Tier-0 QA audit sampling).
 */
export function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Deterministic 5% QA sampling helper for Tier-0 Fast-Track assets.
 */
export function isTier0QaSample(seedKey: string, sampleRatePct = 5): boolean {
  return fnv1a32(seedKey) % 100 < sampleRatePct;
}
