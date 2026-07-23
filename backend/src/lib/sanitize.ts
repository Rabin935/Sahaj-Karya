import DOMPurify from "isomorphic-dompurify";

/** Strips all markup — review comments / task notes are stored and rendered as plain text. */
export function sanitizePlainText(input: string): string {
  return DOMPurify.sanitize(input, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}

/** Mongo-style operators / path keys — never legitimate request field names. */
const INJECTION_KEY_PATTERN = /^\$|\./;

/** Prototype-pollution / mass-assignment gadget keys. */
const DANGEROUS_KEYS = new Set(["__proto__", "prototype", "constructor"]);

export function isDangerousKey(key: string): boolean {
  return DANGEROUS_KEYS.has(key) || INJECTION_KEY_PATTERN.test(key);
}

/**
 * JSON.parse reviver: drop dangerous keys at parse time so they never enter
 * the object graph (defense in depth ahead of Zod .strict()).
 */
export function safeJsonReviver(key: string, value: unknown): unknown {
  if (key && isDangerousKey(key)) {
    return undefined;
  }
  return value;
}

/**
 * Recursively strips injection / PP keys from parsed JSON (req.body/req.query).
 * Builds a null-prototype object so assignment cannot touch Object.prototype.
 *
 * Defense-in-depth alongside per-route Zod `.strict()` schemas.
 */
export function stripInjectionKeys<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripInjectionKeys(item)) as unknown as T;
  }

  if (value !== null && typeof value === "object" && !(value instanceof Date)) {
    const clean: Record<string, unknown> = Object.create(null);
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (isDangerousKey(key)) continue;
      clean[key] = stripInjectionKeys(val);
    }
    return clean as T;
  }

  return value;
}
